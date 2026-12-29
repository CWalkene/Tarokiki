-- Tarokiki DB 初始化 2/2：排行榜提交与改名 RPC（依赖 01，可幂等重跑）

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

  -- 仅作纵深防御（不改表结构以保持备份兼容）；繁转简/同形字/词表侧去分隔符的权威校验在边缘 API 提交前执行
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

  -- 仅作纵深防御（不改表结构以保持备份兼容）；繁转简/同形字/词表侧去分隔符的权威校验在边缘 API 提交前执行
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
    BEGIN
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
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'NAME_CONFLICT';
    END;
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
    BEGIN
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
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'NAME_CONFLICT';
    END;
  END IF;

  RETURN QUERY
  SELECT v_new.difficulty, v_new.name_norm, v_new.display_name, v_new.elapsed_seconds, v_new.is_hidden, v_new.updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_rename_sweeper_player(TEXT, TEXT, TEXT, TEXT, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_rename_sweeper_player(TEXT, TEXT, TEXT, TEXT, INTEGER, BOOLEAN) TO service_role;
