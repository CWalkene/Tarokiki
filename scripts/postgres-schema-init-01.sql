-- Tarokiki DB 初始化 1/2：5 张核心表 + 状态/心跳/峰值 RPC（无前置，可幂等重跑）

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
