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
-- 未执行此 RPC 时，服务端管理接口会自动回退至带冲突检测与回滚的安全 REST 替换流程。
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
