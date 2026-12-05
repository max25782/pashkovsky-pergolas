-- Not applied. Run in the Supabase SQL editor after 073.
--
-- Active Starter, Professional and Enterprise plans have no storage key in
-- limits, so try_consume_storage_mb treated them as unlimited. This function
-- reads storage_mb first, then storage_gb * 1024. A plan with neither key
-- stays unlimited. This file does not invent gigabyte caps for those plans.
--
-- gallery_categories gains name_sr and description_sr. Hebrew, Russian and
-- English creates keep working if this file has not been applied yet, because
-- the app sends the Serbian columns only when they are filled.

ALTER TABLE public.gallery_categories
  ADD COLUMN IF NOT EXISTS name_sr text,
  ADD COLUMN IF NOT EXISTS description_sr text;

CREATE OR REPLACE FUNCTION public.try_consume_storage_mb(
  p_company_id uuid,
  p_delta_mb numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit numeric;
  v_used numeric;
  v_prev numeric;
  v_id uuid;
  v_next numeric;
  v_start timestamptz;
  v_end timestamptz;
BEGIN
  IF p_company_id IS NULL OR p_delta_mb IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_arguments');
  END IF;

  SELECT COALESCE(
      NULLIF(sp.limits->>'storage_mb', '')::numeric,
      NULLIF(sp.limits->>'storage_gb', '')::numeric * 1024
    )
    INTO v_limit
  FROM public.company_subscriptions cs
  JOIN public.subscription_plans sp ON sp.id = cs.plan_id
  WHERE cs.company_id = p_company_id
  ORDER BY cs.created_at DESC NULLS LAST
  LIMIT 1;

  v_start := date_trunc('month', timezone('utc', now()));
  v_end := v_start + interval '1 month';

  INSERT INTO public.company_usage (company_id, period_start, period_end, storage_used_mb)
  VALUES (p_company_id, v_start, v_end, 0)
  ON CONFLICT (company_id, period_start) DO NOTHING;

  SELECT id, COALESCE(storage_used_mb, 0)
    INTO v_id, v_used
  FROM public.company_usage
  WHERE company_id = p_company_id
    AND period_start = v_start
  FOR UPDATE;

  IF v_used = 0 AND p_delta_mb > 0 THEN
    SELECT COALESCE(storage_used_mb, 0)
      INTO v_prev
    FROM public.company_usage
    WHERE company_id = p_company_id
      AND period_start < v_start
    ORDER BY period_start DESC
    LIMIT 1;
    v_used := COALESCE(v_prev, 0);
  END IF;

  v_next := GREATEST(v_used + p_delta_mb, 0);

  IF v_limit IS NOT NULL AND p_delta_mb > 0 AND v_next > v_limit THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'storage_quota_exceeded',
      'used_mb', v_used,
      'limit_mb', v_limit
    );
  END IF;

  UPDATE public.company_usage
  SET storage_used_mb = v_next,
      updated_at = now()
  WHERE id = v_id;

  RETURN jsonb_build_object('ok', true, 'used_mb', v_next, 'limit_mb', v_limit);
END;
$$;

REVOKE ALL ON FUNCTION public.try_consume_storage_mb(uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.try_consume_storage_mb(uuid, numeric) TO service_role;
