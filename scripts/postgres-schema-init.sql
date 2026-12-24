-- Tarokiki 全站数据库完整初始化脚本（纯标准 PostgreSQL）
-- 兼容腾讯云 EdgeOne Makers PostgreSQL 与 Supabase；可重复执行（幂等），不含任何密钥或明文敏感词。
--
-- EdgeOne Makers PostgreSQL 绑定项目时推荐变量前缀：TAROKIKI_PG
-- 平台会自动注入：TAROKIKI_PG_URL、TAROKIKI_PG_PUBLISHABLE_KEY、TAROKIKI_PG_SECRET_KEY
-- 另需在项目环境变量中配置管理口令：ADMIN_TOKEN=<强随机口令，建议 24 位以上>

-- 1. 合成芋圆子排行榜
CREATE TABLE IF NOT EXISTS public.merge_leaderboard (
  name_norm TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 999999),
  is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_merge_leaderboard_rank
  ON public.merge_leaderboard (score DESC, updated_at ASC)
  WHERE NOT is_hidden;

ALTER TABLE public.merge_leaderboard ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.merge_leaderboard FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.merge_leaderboard TO service_role;

-- 2. 扫雷排行榜（easy / medium / hard）
CREATE TABLE IF NOT EXISTS public.sweeper_leaderboard (
  difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
  name_norm TEXT NOT NULL,
  display_name TEXT NOT NULL,
  elapsed_seconds INTEGER NOT NULL CHECK (elapsed_seconds >= 0 AND elapsed_seconds <= 999),
  is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (difficulty, name_norm)
);

CREATE INDEX IF NOT EXISTS sweeper_leaderboard_rank_idx
  ON public.sweeper_leaderboard (difficulty, elapsed_seconds ASC, updated_at ASC)
  WHERE NOT is_hidden;

ALTER TABLE public.sweeper_leaderboard ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sweeper_leaderboard FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.sweeper_leaderboard TO service_role;

-- 3. 昵称违禁词库（明文词表不提交至公开仓库，需在数据库控制台导入）
CREATE TABLE IF NOT EXISTS public.merge_banned_words (
  word TEXT PRIMARY KEY,
  category TEXT NOT NULL DEFAULT 'custom',
  exact_only BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.merge_banned_words ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.merge_banned_words FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.merge_banned_words TO service_role;

-- 4. 全站动态配置表
CREATE TABLE IF NOT EXISTS public.site_config (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.site_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.site_config FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.site_config TO service_role;

-- 5. RPC：合成芋圆子成绩原子提交（仅允许更高分覆盖，并执行违禁词校验）
CREATE OR REPLACE FUNCTION public.submit_merge_score(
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
  v_row     public.merge_leaderboard%ROWTYPE;
  v_rank    BIGINT;
  v_compact TEXT;
BEGIN
  v_compact := COALESCE(NULLIF(p_compact_name, ''), p_name_norm);

  IF EXISTS (
    SELECT 1 FROM public.merge_banned_words bw
    WHERE (bw.exact_only AND v_compact = bw.word)
       OR (NOT bw.exact_only AND strpos(v_compact, bw.word) > 0)
  ) THEN
    RAISE EXCEPTION 'BANNED_WORD' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.merge_leaderboard AS ml (name_norm, display_name, score)
  VALUES (p_name_norm, p_display_name, p_score)
  ON CONFLICT (name_norm) DO UPDATE
    SET score        = EXCLUDED.score,
        display_name = EXCLUDED.display_name,
        updated_at   = NOW()
    WHERE EXCLUDED.score > ml.score AND NOT ml.is_hidden
  RETURNING * INTO v_row;

  IF FOUND THEN
    v_updated := TRUE;
  ELSE
    SELECT * INTO v_row FROM public.merge_leaderboard WHERE name_norm = p_name_norm;
  END IF;

  IF v_row.is_hidden THEN
    v_rank := NULL;
  ELSE
    SELECT COUNT(*) + 1 INTO v_rank
    FROM public.merge_leaderboard ml
    WHERE NOT ml.is_hidden
      AND (ml.score > v_row.score OR (ml.score = v_row.score AND ml.updated_at < v_row.updated_at));
  END IF;

  RETURN QUERY SELECT v_updated, v_row.display_name, v_row.score, v_row.updated_at, v_rank;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_merge_score(TEXT, TEXT, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_merge_score(TEXT, TEXT, INTEGER, TEXT) TO service_role;

-- 6. RPC：扫雷成绩原子提交（仅允许更短耗时覆盖，并执行违禁词校验）
CREATE OR REPLACE FUNCTION public.submit_sweeper_time(
  p_difficulty TEXT,
  p_name_norm TEXT,
  p_display_name TEXT,
  p_elapsed_seconds INTEGER,
  p_compact_name TEXT DEFAULT NULL
)
RETURNS TABLE (
  updated BOOLEAN,
  display_name TEXT,
  elapsed_seconds INTEGER,
  updated_at TIMESTAMPTZ,
  rank BIGINT
)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_updated BOOLEAN := FALSE;
  v_row     public.sweeper_leaderboard%ROWTYPE;
  v_rank    BIGINT;
  v_compact TEXT;
BEGIN
  IF p_difficulty NOT IN ('easy', 'medium', 'hard') THEN
    RAISE EXCEPTION 'INVALID_DIFFICULTY' USING ERRCODE = '22023';
  END IF;

  IF p_elapsed_seconds IS NULL OR p_elapsed_seconds < 0 OR p_elapsed_seconds > 999 THEN
    RAISE EXCEPTION 'INVALID_TIME' USING ERRCODE = '22023';
  END IF;

  v_compact := COALESCE(NULLIF(p_compact_name, ''), p_name_norm);

  IF EXISTS (
    SELECT 1 FROM public.merge_banned_words bw
    WHERE (bw.exact_only AND v_compact = bw.word)
       OR (NOT bw.exact_only AND strpos(v_compact, bw.word) > 0)
  ) THEN
    RAISE EXCEPTION 'BANNED_WORD' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.sweeper_leaderboard AS sl (difficulty, name_norm, display_name, elapsed_seconds)
  VALUES (p_difficulty, p_name_norm, p_display_name, p_elapsed_seconds)
  ON CONFLICT (difficulty, name_norm) DO UPDATE
    SET elapsed_seconds = EXCLUDED.elapsed_seconds,
        display_name    = EXCLUDED.display_name,
        updated_at      = NOW()
    WHERE EXCLUDED.elapsed_seconds < sl.elapsed_seconds AND NOT sl.is_hidden
  RETURNING * INTO v_row;

  IF FOUND THEN
    v_updated := TRUE;
  ELSE
    SELECT * INTO v_row
    FROM public.sweeper_leaderboard
    WHERE difficulty = p_difficulty AND name_norm = p_name_norm;
  END IF;

  IF v_row.is_hidden THEN
    v_rank := NULL;
  ELSE
    SELECT COUNT(*) + 1 INTO v_rank
    FROM public.sweeper_leaderboard sl
    WHERE sl.difficulty = p_difficulty
      AND NOT sl.is_hidden
      AND (
        sl.elapsed_seconds < v_row.elapsed_seconds
        OR (sl.elapsed_seconds = v_row.elapsed_seconds AND sl.updated_at < v_row.updated_at)
      );
  END IF;

  RETURN QUERY SELECT v_updated, v_row.display_name, v_row.elapsed_seconds, v_row.updated_at, v_rank;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_sweeper_time(TEXT, TEXT, TEXT, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_sweeper_time(TEXT, TEXT, TEXT, INTEGER, TEXT) TO service_role;

-- 7. RPC：管理后台合成芋圆子原子改名
CREATE OR REPLACE FUNCTION public.admin_rename_merge_player(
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
  v_old public.merge_leaderboard%ROWTYPE;
  v_new public.merge_leaderboard%ROWTYPE;
BEGIN
  IF p_old_norm IS NULL OR BTRIM(p_old_norm) = '' OR p_new_norm IS NULL OR BTRIM(p_new_norm) = '' THEN
    RAISE EXCEPTION 'INVALID_NAME';
  END IF;

  SELECT * INTO v_old
  FROM public.merge_leaderboard AS ml
  WHERE ml.name_norm = p_old_norm
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  IF p_new_norm <> p_old_norm THEN
    IF EXISTS (
      SELECT 1 FROM public.merge_leaderboard AS ml WHERE ml.name_norm = p_new_norm
    ) THEN
      RAISE EXCEPTION 'NAME_CONFLICT';
    END IF;
  END IF;

  IF p_new_norm = p_old_norm THEN
    UPDATE public.merge_leaderboard AS ml
    SET
      display_name = p_new_display_name,
      score = COALESCE(p_score, ml.score),
      is_hidden = COALESCE(p_is_hidden, ml.is_hidden)
    WHERE ml.name_norm = p_old_norm
    RETURNING * INTO v_new;
  ELSE
    DELETE FROM public.merge_leaderboard AS ml
    WHERE ml.name_norm = p_old_norm;

    INSERT INTO public.merge_leaderboard (name_norm, display_name, score, is_hidden, updated_at)
    VALUES (
      p_new_norm,
      p_new_display_name,
      COALESCE(p_score, v_old.score),
      COALESCE(p_is_hidden, v_old.is_hidden),
      v_old.updated_at
    )
    RETURNING * INTO v_new;
  END IF;

  RETURN QUERY SELECT v_new.name_norm, v_new.display_name, v_new.score, v_new.is_hidden, v_new.updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_rename_merge_player(TEXT, TEXT, TEXT, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_rename_merge_player(TEXT, TEXT, TEXT, INTEGER, BOOLEAN) TO service_role;

-- 8. RPC：管理后台扫雷原子改名
CREATE OR REPLACE FUNCTION public.admin_rename_sweeper_player(
  p_difficulty TEXT,
  p_old_norm TEXT,
  p_new_norm TEXT,
  p_new_display_name TEXT,
  p_elapsed_seconds INTEGER DEFAULT NULL,
  p_is_hidden BOOLEAN DEFAULT NULL
)
RETURNS TABLE (
  difficulty TEXT,
  name_norm TEXT,
  display_name TEXT,
  elapsed_seconds INTEGER,
  is_hidden BOOLEAN,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_old public.sweeper_leaderboard%ROWTYPE;
  v_new public.sweeper_leaderboard%ROWTYPE;
BEGIN
  IF p_difficulty NOT IN ('easy', 'medium', 'hard') THEN
    RAISE EXCEPTION 'INVALID_DIFFICULTY';
  END IF;

  IF p_old_norm IS NULL OR BTRIM(p_old_norm) = '' OR p_new_norm IS NULL OR BTRIM(p_new_norm) = '' THEN
    RAISE EXCEPTION 'INVALID_NAME';
  END IF;

  IF p_elapsed_seconds IS NOT NULL AND (p_elapsed_seconds < 0 OR p_elapsed_seconds > 999) THEN
    RAISE EXCEPTION 'INVALID_TIME';
  END IF;

  SELECT * INTO v_old
  FROM public.sweeper_leaderboard AS sl
  WHERE sl.difficulty = p_difficulty AND sl.name_norm = p_old_norm
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  IF p_new_norm <> p_old_norm THEN
    IF EXISTS (
      SELECT 1 FROM public.sweeper_leaderboard AS sl
      WHERE sl.difficulty = p_difficulty AND sl.name_norm = p_new_norm
    ) THEN
      RAISE EXCEPTION 'NAME_CONFLICT';
    END IF;
  END IF;

  IF p_new_norm = p_old_norm THEN
    UPDATE public.sweeper_leaderboard AS sl
    SET
      display_name    = p_new_display_name,
      elapsed_seconds = COALESCE(p_elapsed_seconds, sl.elapsed_seconds),
      is_hidden       = COALESCE(p_is_hidden, sl.is_hidden)
    WHERE sl.difficulty = p_difficulty AND sl.name_norm = p_old_norm
    RETURNING * INTO v_new;
  ELSE
    DELETE FROM public.sweeper_leaderboard AS sl
    WHERE sl.difficulty = p_difficulty AND sl.name_norm = p_old_norm;

    INSERT INTO public.sweeper_leaderboard (difficulty, name_norm, display_name, elapsed_seconds, is_hidden, updated_at)
    VALUES (
      p_difficulty,
      p_new_norm,
      p_new_display_name,
      COALESCE(p_elapsed_seconds, v_old.elapsed_seconds),
      COALESCE(p_is_hidden, v_old.is_hidden),
      v_old.updated_at
    )
    RETURNING * INTO v_new;
  END IF;

  RETURN QUERY
  SELECT v_new.difficulty, v_new.name_norm, v_new.display_name, v_new.elapsed_seconds, v_new.is_hidden, v_new.updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_rename_sweeper_player(TEXT, TEXT, TEXT, TEXT, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_rename_sweeper_player(TEXT, TEXT, TEXT, TEXT, INTEGER, BOOLEAN) TO service_role;

-- 9. RPC：管理后台状态聚合统计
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

-- 10. 跨年页在线同频心跳表（仅记录匿名随机 client_id 与最近心跳时间）
CREATE TABLE IF NOT EXISTS public.ny_presence (
  client_id TEXT PRIMARY KEY CHECK (char_length(client_id) BETWEEN 8 AND 64),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ny_presence_last_seen
  ON public.ny_presence (last_seen_at);

ALTER TABLE public.ny_presence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ny_presence FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ny_presence TO service_role;

-- 11. RPC：跨年页在线心跳上报（支持按需跳过 COUNT，消除高并发全范围统计与清理锁争用）
DROP FUNCTION IF EXISTS public.heartbeat_ny_presence(TEXT, INTEGER);

CREATE OR REPLACE FUNCTION public.heartbeat_ny_presence(
  p_client_id TEXT,
  p_ttl_seconds INTEGER DEFAULT 100,
  p_include_count BOOLEAN DEFAULT TRUE
)
RETURNS TABLE (
  online_count BIGINT
)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_client_id TEXT;
  v_ttl INTEGER;
  v_cutoff TIMESTAMPTZ;
  v_count BIGINT := NULL;
BEGIN
  v_client_id := BTRIM(COALESCE(p_client_id, ''));
  IF char_length(v_client_id) < 8 OR char_length(v_client_id) > 64 THEN
    RAISE EXCEPTION 'INVALID_CLIENT_ID' USING ERRCODE = '22023';
  END IF;

  v_ttl := LEAST(GREATEST(COALESCE(p_ttl_seconds, 100), 30), 300);
  v_cutoff := NOW() - make_interval(secs => v_ttl);

  -- 10 秒内重复上报跳过更新，减少无意义的 WAL 与死元组写入
  INSERT INTO public.ny_presence (client_id, last_seen_at)
  VALUES (v_client_id, NOW())
  ON CONFLICT (client_id) DO UPDATE
    SET last_seen_at = NOW()
    WHERE public.ny_presence.last_seen_at < NOW() - INTERVAL '10 seconds';

  -- 低频小批量非阻塞清理陈旧记录，避免高并发时争抢行锁
  IF random() < 0.005 THEN
    DELETE FROM public.ny_presence
    WHERE ctid IN (
      SELECT ctid
      FROM public.ny_presence
      WHERE last_seen_at < NOW() - INTERVAL '5 minutes'
      LIMIT 200
      FOR UPDATE SKIP LOCKED
    );
  END IF;

  IF COALESCE(p_include_count, TRUE) THEN
    SELECT GREATEST(COUNT(*), 1)::BIGINT
    INTO v_count
    FROM public.ny_presence
    WHERE last_seen_at >= v_cutoff;
  END IF;

  RETURN QUERY SELECT v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.heartbeat_ny_presence(TEXT, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.heartbeat_ny_presence(TEXT, INTEGER, BOOLEAN) TO service_role;

-- 12. RPC：原子更新当前场次在线观看峰值人数（仅在 runId 匹配且新人数更大时递增，不覆写其他配置字段）
CREATE OR REPLACE FUNCTION public.update_ny_show_peak_presence(
  p_config_key TEXT,
  p_run_id BIGINT,
  p_count INTEGER
)
RETURNS TABLE (
  peak_presence INTEGER
)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_cur_run BIGINT;
  v_cur_peak INTEGER;
  v_next_peak INTEGER;
BEGIN
  IF p_run_id IS NULL OR p_run_id <= 0 OR p_count IS NULL OR p_count < 2 OR p_count > 999999 THEN
    RETURN QUERY SELECT NULL::INTEGER;
    RETURN;
  END IF;

  SELECT
    CASE
      WHEN COALESCE(sc.value->'newYearShow'->>'runId', '') ~ '^\d+$'
        THEN (sc.value->'newYearShow'->>'runId')::BIGINT
      ELSE 0
    END,
    CASE
      WHEN COALESCE(sc.value->'newYearShow'->>'peakPresence', '') ~ '^\d+$'
        THEN (sc.value->'newYearShow'->>'peakPresence')::INTEGER
      ELSE 0
    END
  INTO v_cur_run, v_cur_peak
  FROM public.site_config sc
  WHERE sc.key = p_config_key
  FOR UPDATE;

  IF NOT FOUND OR v_cur_run <> p_run_id THEN
    RETURN QUERY SELECT NULL::INTEGER;
    RETURN;
  END IF;

  IF p_count > v_cur_peak THEN
    v_next_peak := p_count;
    UPDATE public.site_config sc
    SET
      value = jsonb_set(
        sc.value,
        '{newYearShow,peakPresence}',
        to_jsonb(v_next_peak),
        TRUE
      ),
      updated_at = NOW()
    WHERE sc.key = p_config_key;
    RETURN QUERY SELECT v_next_peak;
  ELSE
    RETURN QUERY SELECT v_cur_peak;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.update_ny_show_peak_presence(TEXT, BIGINT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_ny_show_peak_presence(TEXT, BIGINT, INTEGER) TO service_role;
