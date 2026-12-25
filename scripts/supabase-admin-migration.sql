-- [已废弃 / DEPRECATED] 请勿在新环境或生产库继续执行本脚本！
-- 原因：本历史迁移脚本中的 RPC 仍使用 SECURITY DEFINER，且缺少 ny_presence 表、扫雷表及新版心跳/峰值 RPC。
-- 请改用最新的 2 分片幂等初始化脚本（索引见 scripts/postgres-schema-init.sql）：
--   1. scripts/postgres-schema-init-01.sql
--   2. scripts/postgres-schema-init-02.sql
-- 保留本文件仅用于避免历史引用链接断裂。
--
-- Tarokiki 管理面板数据库迁移脚本（纯标准 PostgreSQL，兼容 Supabase 与腾讯云 EdgeOne Makers PostgreSQL）
-- 在 Supabase SQL Editor 中执行即可；本脚本可重复执行（幂等），不含任何密钥或明文敏感词。
--
-- 部署前还需在 EdgeOne Makers / Cloudflare Workers 环境变量中配置：
--   ADMIN_TOKEN=<强随机口令，建议 24 位以上>

-- 1. 全站动态配置表（公告条、节日装饰覆盖、排行榜状态、工具显隐与维护提示）
CREATE TABLE IF NOT EXISTS public.site_config (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.site_config ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.site_config FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.site_config TO service_role;

-- 2. 合成芋圆子排行榜原子改名事务 RPC（可避免并发下的残余双份记录）
-- 服务端管理接口会通过此 RPC 原子执行改名；未创建时改名接口将返回 503。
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
SECURITY DEFINER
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

-- 3. 管理后台状态聚合 RPC（单次出网返回全部表就绪状态与统计，避免边缘运行时多次并发请求及 Content-Range 兼容问题）
CREATE OR REPLACE FUNCTION public.admin_get_status(
  p_config_key TEXT DEFAULT 'global'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_lb_ready BOOLEAN := FALSE;
  v_lb_total INTEGER := 0;
  v_lb_hidden INTEGER := 0;
  v_lb_top_score INTEGER := 0;
  v_bw_ready BOOLEAN := FALSE;
  v_bw_total INTEGER := 0;
  v_sc_ready BOOLEAN := FALSE;
  v_sc_updated_at TIMESTAMPTZ := NULL;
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

  RETURN jsonb_build_object(
    'leaderboard', jsonb_build_object(
      'ready', v_lb_ready,
      'total', v_lb_total,
      'visible', GREATEST(0, v_lb_total - v_lb_hidden),
      'hidden', v_lb_hidden,
      'topScore', v_lb_top_score
    ),
    'bannedWords', jsonb_build_object(
      'ready', v_bw_ready,
      'total', v_bw_total
    ),
    'siteConfig', jsonb_build_object(
      'ready', v_sc_ready,
      'updatedAt', v_sc_updated_at
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_status(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_status(TEXT) TO service_role;
