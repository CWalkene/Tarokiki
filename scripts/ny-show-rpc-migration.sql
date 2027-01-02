-- 新年特别时刻状态单次原子更新 RPC（幂等，存量库可直接单独粘贴执行）
-- 将后台「预备 / 取消预备 / 下一分钟触发 / 完全重置」由 2~6 次串行读写压缩为 1 次数据库往返，消除乐观锁重试。

CREATE OR REPLACE FUNCTION public.admin_update_new_year_show(
  p_config_key TEXT,
  p_mode TEXT,
  p_trigger_at_ms BIGINT DEFAULT NULL,
  p_standby_ready BOOLEAN DEFAULT FALSE,
  p_server_now_ms BIGINT DEFAULT NULL,
  p_default_config JSONB DEFAULT '{}'::JSONB
)
RETURNS TABLE (
  value JSONB,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_cur_value JSONB;
  v_cur_show JSONB;
  v_has_trigger BOOLEAN;
  v_cur_run_id BIGINT;
  v_now_ms BIGINT;
  v_next_run_id BIGINT;
  v_next_trigger BIGINT;
  v_next_ready BOOLEAN;
  v_next_show JSONB;
  v_next_value JSONB;
  v_updated_at TIMESTAMPTZ;
BEGIN
  IF p_mode NOT IN ('setStandbyReady', 'triggerNextMinute', 'reset') THEN
    RAISE EXCEPTION 'INVALID_MODE';
  END IF;

  INSERT INTO public.site_config (key, value, updated_at)
  VALUES (p_config_key, COALESCE(p_default_config, '{}'::JSONB), NOW())
  ON CONFLICT (key) DO NOTHING;

  SELECT sc.value
  INTO v_cur_value
  FROM public.site_config sc
  WHERE sc.key = p_config_key
  FOR UPDATE;

  v_cur_show := COALESCE(v_cur_value->'newYearShow', '{}'::JSONB);
  v_has_trigger := (
    v_cur_show ? 'triggerAtMs'
    AND jsonb_typeof(v_cur_show->'triggerAtMs') = 'number'
  );

  IF p_mode = 'setStandbyReady' AND v_has_trigger THEN
    RAISE EXCEPTION 'SHOW_ALREADY_ACTIVE';
  END IF;

  v_cur_run_id := CASE
    WHEN COALESCE(v_cur_show->>'runId', '') ~ '^\d{1,18}$'
      THEN (v_cur_show->>'runId')::BIGINT
    ELSE 0
  END;

  v_now_ms := COALESCE(
    p_server_now_ms,
    FLOOR(EXTRACT(EPOCH FROM CLOCK_TIMESTAMP()) * 1000)::BIGINT
  );
  v_next_run_id := GREATEST(v_cur_run_id + 1, v_now_ms);

  v_next_trigger := CASE
    WHEN p_mode = 'triggerNextMinute' THEN p_trigger_at_ms
    ELSE NULL
  END;

  v_next_ready := CASE
    WHEN p_mode = 'setStandbyReady' THEN COALESCE(p_standby_ready, FALSE)
    ELSE FALSE
  END;

  v_next_show := jsonb_build_object(
    'triggerAtMs', v_next_trigger,
    'runId', v_next_run_id,
    'peakPresence', NULL::INTEGER,
    'standbyReady', v_next_ready
  );

  v_next_value := jsonb_set(
    COALESCE(v_cur_value, '{}'::JSONB),
    '{newYearShow}',
    v_next_show,
    TRUE
  );

  UPDATE public.site_config sc
  SET
    value = v_next_value,
    updated_at = NOW()
  WHERE sc.key = p_config_key
  RETURNING sc.value, sc.updated_at
  INTO v_next_value, v_updated_at;

  RETURN QUERY SELECT v_next_value, v_updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_new_year_show(TEXT, TEXT, BIGINT, BOOLEAN, BIGINT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_new_year_show(TEXT, TEXT, BIGINT, BOOLEAN, BIGINT, JSONB) TO service_role;
