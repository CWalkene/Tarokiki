-- 菲比弹球排行榜增量迁移脚本（可幂等重跑）
-- 适用对象：已执行过 postgres-schema-init-01.sql / 02.sql 的存量生产库

-- 1. 弹球排行榜表
CREATE TABLE IF NOT EXISTS public.pinball_leaderboard (
  name_norm TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 999999),
  is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pinball_leaderboard_rank
  ON public.pinball_leaderboard (score DESC, updated_at ASC)
  WHERE NOT is_hidden;

ALTER TABLE public.pinball_leaderboard ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pinball_leaderboard FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.pinball_leaderboard TO service_role;

-- 2. RPC：菲比弹球成绩原子提交（仅允许更高分覆盖，并执行违禁词校验）
CREATE OR REPLACE FUNCTION public.submit_pinball_score(
  p_name_norm TEXT,
  p_display_name TEXT,
  p_score INTEGER,
  p_compact_name TEXT DEFAULT NULL
)
RETURNS TABLE (
  updated BOOLEAN,
  display_name TEXT,
  score INTEGER,
  updated_at TIMESTAMPTZ,
  rank BIGINT
)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_updated BOOLEAN := FALSE;
  v_row     public.pinball_leaderboard%ROWTYPE;
  v_rank    BIGINT;
  v_compact TEXT;
BEGIN
  v_compact := COALESCE(NULLIF(p_compact_name, ''), p_name_norm);

  -- 仅作纵深防御；繁转简/同形字/词表侧去分隔符的权威校验在边缘 API 提交前执行
  IF EXISTS (
    SELECT 1 FROM public.merge_banned_words bw
    WHERE (bw.exact_only AND v_compact = bw.word)
       OR (NOT bw.exact_only AND strpos(v_compact, bw.word) > 0)
  ) THEN
    RAISE EXCEPTION 'BANNED_WORD' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.pinball_leaderboard AS pl (name_norm, display_name, score)
  VALUES (p_name_norm, p_display_name, p_score)
  ON CONFLICT (name_norm) DO UPDATE
    SET score        = EXCLUDED.score,
        display_name = EXCLUDED.display_name,
        updated_at   = NOW()
    WHERE EXCLUDED.score > pl.score AND NOT pl.is_hidden
  RETURNING * INTO v_row;

  IF FOUND THEN
    v_updated := TRUE;
  ELSE
    SELECT * INTO v_row FROM public.pinball_leaderboard WHERE name_norm = p_name_norm;
  END IF;

  IF v_row.is_hidden THEN
    v_rank := NULL;
  ELSE
    SELECT COUNT(*) + 1 INTO v_rank
    FROM public.pinball_leaderboard pl
    WHERE NOT pl.is_hidden
      AND (pl.score > v_row.score OR (pl.score = v_row.score AND pl.updated_at < v_row.updated_at));
  END IF;

  RETURN QUERY SELECT v_updated, v_row.display_name, v_row.score, v_row.updated_at, v_rank;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_pinball_score(TEXT, TEXT, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_pinball_score(TEXT, TEXT, INTEGER, TEXT) TO service_role;

-- 3. RPC：管理后台菲比弹球原子改名
CREATE OR REPLACE FUNCTION public.admin_rename_pinball_player(
  p_old_norm TEXT,
  p_new_norm TEXT,
  p_new_display_name TEXT,
  p_score INTEGER DEFAULT NULL,
  p_is_hidden BOOLEAN DEFAULT NULL
)
RETURNS TABLE (
  name_norm TEXT,
  display_name TEXT,
  score INTEGER,
  is_hidden BOOLEAN,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_old public.pinball_leaderboard%ROWTYPE;
  v_new public.pinball_leaderboard%ROWTYPE;
BEGIN
  IF p_old_norm IS NULL OR BTRIM(p_old_norm) = '' OR p_new_norm IS NULL OR BTRIM(p_new_norm) = '' THEN
    RAISE EXCEPTION 'INVALID_NAME';
  END IF;

  SELECT * INTO v_old
  FROM public.pinball_leaderboard AS pl
  WHERE pl.name_norm = p_old_norm
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  IF p_new_norm <> p_old_norm THEN
    IF EXISTS (
      SELECT 1 FROM public.pinball_leaderboard AS pl WHERE pl.name_norm = p_new_norm
    ) THEN
      RAISE EXCEPTION 'NAME_CONFLICT';
    END IF;
  END IF;

  IF p_new_norm = p_old_norm THEN
    UPDATE public.pinball_leaderboard AS pl
    SET
      display_name = p_new_display_name,
      score = COALESCE(p_score, pl.score),
      is_hidden = COALESCE(p_is_hidden, pl.is_hidden)
    WHERE pl.name_norm = p_old_norm
    RETURNING * INTO v_new;
  ELSE
    BEGIN
      DELETE FROM public.pinball_leaderboard AS pl
      WHERE pl.name_norm = p_old_norm;

      INSERT INTO public.pinball_leaderboard (name_norm, display_name, score, is_hidden, updated_at)
      VALUES (
        p_new_norm,
        p_new_display_name,
        COALESCE(p_score, v_old.score),
        COALESCE(p_is_hidden, v_old.is_hidden),
        v_old.updated_at
      )
      RETURNING * INTO v_new;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'NAME_CONFLICT';
    END;
  END IF;

  RETURN QUERY SELECT v_new.name_norm, v_new.display_name, v_new.score, v_new.is_hidden, v_new.updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_rename_pinball_player(TEXT, TEXT, TEXT, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_rename_pinball_player(TEXT, TEXT, TEXT, INTEGER, BOOLEAN) TO service_role;

-- 4. 更新管理后台状态聚合 RPC，补充 pinballLeaderboard 统计
CREATE OR REPLACE FUNCTION public.admin_get_status(
  p_config_key TEXT DEFAULT 'global'
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_lb_ready BOOLEAN := FALSE;
  v_lb_total INTEGER := 0;
  v_lb_hidden INTEGER := 0;
  v_lb_top_score INTEGER := 0;
  v_slb_ready BOOLEAN := FALSE;
  v_slb_total INTEGER := 0;
  v_slb_hidden INTEGER := 0;
  v_plb_ready BOOLEAN := FALSE;
  v_plb_total INTEGER := 0;
  v_plb_hidden INTEGER := 0;
  v_plb_top_score INTEGER := 0;
  v_bw_ready BOOLEAN := FALSE;
  v_bw_total INTEGER := 0;
  v_sc_ready BOOLEAN := FALSE;
  v_sc_updated_at TIMESTAMPTZ := NULL;
  v_np_ready BOOLEAN := FALSE;
  v_np_total INTEGER := 0;
  v_np_active INTEGER := 0;
BEGIN
  IF to_regclass('public.merge_leaderboard') IS NOT NULL THEN
    v_lb_ready := TRUE;
    SELECT
      COUNT(*)::INTEGER,
      COUNT(*) FILTER (WHERE is_hidden)::INTEGER,
      COALESCE(MAX(score) FILTER (WHERE NOT is_hidden), 0)::INTEGER
    INTO v_lb_total, v_lb_hidden, v_lb_top_score
    FROM public.merge_leaderboard;
  END IF;

  IF to_regclass('public.sweeper_leaderboard') IS NOT NULL THEN
    v_slb_ready := TRUE;
    SELECT
      COUNT(*)::INTEGER,
      COUNT(*) FILTER (WHERE is_hidden)::INTEGER
    INTO v_slb_total, v_slb_hidden
    FROM public.sweeper_leaderboard;
  END IF;

  IF to_regclass('public.pinball_leaderboard') IS NOT NULL THEN
    v_plb_ready := TRUE;
    SELECT
      COUNT(*)::INTEGER,
      COUNT(*) FILTER (WHERE is_hidden)::INTEGER,
      COALESCE(MAX(score) FILTER (WHERE NOT is_hidden), 0)::INTEGER
    INTO v_plb_total, v_plb_hidden, v_plb_top_score
    FROM public.pinball_leaderboard;
  END IF;

  IF to_regclass('public.merge_banned_words') IS NOT NULL THEN
    v_bw_ready := TRUE;
    SELECT COUNT(*)::INTEGER
    INTO v_bw_total
    FROM public.merge_banned_words;
  END IF;

  IF to_regclass('public.site_config') IS NOT NULL THEN
    v_sc_ready := TRUE;
    SELECT sc.updated_at
    INTO v_sc_updated_at
    FROM public.site_config AS sc
    WHERE sc.key = COALESCE(NULLIF(BTRIM(p_config_key), ''), 'global')
    LIMIT 1;
  END IF;

  IF to_regclass('public.ny_presence') IS NOT NULL THEN
    v_np_ready := TRUE;
    SELECT
      COUNT(*)::INTEGER,
      COUNT(*) FILTER (WHERE last_seen_at >= NOW() - INTERVAL '100 seconds')::INTEGER
    INTO v_np_total, v_np_active
    FROM public.ny_presence;
  END IF;

  RETURN jsonb_build_object(
    'leaderboard', jsonb_build_object(
      'ready', v_lb_ready,
      'total', v_lb_total,
      'visible', GREATEST(0, v_lb_total - v_lb_hidden),
      'hidden', v_lb_hidden,
      'topScore', v_lb_top_score
    ),
    'sweeperLeaderboard', jsonb_build_object(
      'ready', v_slb_ready,
      'total', v_slb_total,
      'visible', GREATEST(0, v_slb_total - v_slb_hidden),
      'hidden', v_slb_hidden
    ),
    'pinballLeaderboard', jsonb_build_object(
      'ready', v_plb_ready,
      'total', v_plb_total,
      'visible', GREATEST(0, v_plb_total - v_plb_hidden),
      'hidden', v_plb_hidden,
      'topScore', v_plb_top_score
    ),
    'bannedWords', jsonb_build_object(
      'ready', v_bw_ready,
      'total', v_bw_total
    ),
    'siteConfig', jsonb_build_object(
      'ready', v_sc_ready,
      'updatedAt', v_sc_updated_at
    ),
    'nyPresence', jsonb_build_object(
      'ready', v_np_ready,
      'total', v_np_total,
      'active', v_np_active
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_status(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_status(TEXT) TO service_role;
