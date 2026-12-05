-- 078_unified_company_plan_limits.sql
-- Delivery A: catalog plans + company_subscriptions backfill + atomic limit RPCs.
-- Apply manually. Does not change access for firms that already exceed limits
-- (grandfathering: existing rows stay; new actions are checked).
--
-- Required limits keys (missing key = configuration error in app/RPC):
--   users, deals_per_month, leads_total, storage_mb,
--   ai_requests_per_day, ai_budget_usd_per_month
-- Unlimited sentinel: -1

-- ---------------------------------------------------------------------------
-- Ensure required limit keys exist on every plan (do not overwrite existing values)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.subscription_plans_ensure_limit_keys(p_limits jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  result jsonb := COALESCE(p_limits, '{}'::jsonb);
  keys text[] := ARRAY[
    'users',
    'deals_per_month',
    'leads_total',
    'storage_mb',
    'ai_requests_per_day',
    'ai_budget_usd_per_month'
  ];
  k text;
BEGIN
  FOREACH k IN ARRAY keys LOOP
    IF NOT (result ? k) THEN
      -- Prefer legacy aliases when present
      IF k = 'deals_per_month' AND result ? 'deals' THEN
        result := result || jsonb_build_object(k, result->'deals');
      ELSIF k = 'storage_mb' AND result ? 'storage_gb' THEN
        result := result || jsonb_build_object(
          k,
          CASE
            WHEN (result->>'storage_gb')::numeric < 0 THEN -1
            ELSE ((result->>'storage_gb')::numeric * 1024)
          END
        );
      ELSIF k = 'ai_requests_per_day' AND result ? 'ai_requests_per_month' THEN
        result := result || jsonb_build_object(
          k,
          CASE
            WHEN (result->>'ai_requests_per_month')::numeric < 0 THEN -1
            ELSE GREATEST(1, CEIL((result->>'ai_requests_per_month')::numeric / 30.0))
          END
        );
      ELSE
        result := result || jsonb_build_object(k, -1);
      END IF;
    END IF;
  END LOOP;
  RETURN result;
END;
$$;

-- Seed / upsert catalog plans (initial numbers only for NEW rows)
INSERT INTO public.subscription_plans (
  plan_key, display_name, price_monthly, price_yearly, features, limits, is_active, sort_order, currency
) VALUES
  (
    'trial',
    '{"en":"Trial","he":"ניסיון","ru":"Пробный"}'::jsonb,
    0, 0,
    '["crm_home","deals","quick_offer"]'::jsonb,
    '{"users":1,"deals_per_month":50,"leads_total":100,"storage_mb":512,"ai_requests_per_day":20,"ai_budget_usd_per_month":-1}'::jsonb,
    true, 0, 'USD'
  ),
  (
    'quick_offer',
    '{"en":"Quick Offer","he":"הצעה מהירה","ru":"Быстрое КП"}'::jsonb,
    0, 0,
    '["quick_offer"]'::jsonb,
    -- deals_per_month=-1: /api/quick-offer always inserts a hidden deal (source=quick_offer).
    -- leads_total=0: offer tier has no leads feature / no lead creation path.
    '{"users":1,"deals_per_month":-1,"leads_total":0,"storage_mb":100,"ai_requests_per_day":0,"ai_budget_usd_per_month":-1}'::jsonb,
    true, 1, 'USD'
  ),
  (
    'starter',
    '{"en":"Starter","he":"סטארטר","ru":"Starter"}'::jsonb,
    89, 890,
    '["quick_offer","crm_home","deals","clients","gallery","articles","save_offer_to_crm"]'::jsonb,
    '{"users":1,"deals_per_month":200,"leads_total":200,"storage_mb":1024,"ai_requests_per_day":10,"ai_budget_usd_per_month":-1}'::jsonb,
    true, 2, 'USD'
  ),
  (
    'professional',
    '{"en":"Professional","he":"מקצועי","ru":"Professional"}'::jsonb,
    229, 2290,
    '["quick_offer","crm_home","deals","clients","gallery","articles","save_offer_to_crm","leads","statistics","reports_finance","workers","inventory","material_orders","profiles_catalog","ai_chat","ai_analytics"]'::jsonb,
    '{"users":5,"deals_per_month":-1,"leads_total":-1,"storage_mb":5120,"ai_requests_per_day":100,"ai_budget_usd_per_month":-1}'::jsonb,
    true, 3, 'USD'
  ),
  (
    'enterprise',
    '{"en":"Enterprise","he":"ארגוני","ru":"Enterprise"}'::jsonb,
    349, 3490,
    '["quick_offer","crm_home","deals","clients","gallery","articles","save_offer_to_crm","leads","statistics","reports_finance","workers","inventory","material_orders","profiles_catalog","ai_chat","ai_analytics","ai_media","ai_director","integrations"]'::jsonb,
    '{"users":-1,"deals_per_month":-1,"leads_total":-1,"storage_mb":-1,"ai_requests_per_day":-1,"ai_budget_usd_per_month":-1}'::jsonb,
    true, 4, 'USD'
  )
ON CONFLICT (plan_key) DO UPDATE
SET
  display_name = EXCLUDED.display_name,
  -- Activate trial for registration; leave other plans' is_active as SuperAdmin set it
  is_active = CASE
    WHEN EXCLUDED.plan_key = 'trial' THEN true
    ELSE public.subscription_plans.is_active
  END,
  sort_order = COALESCE(public.subscription_plans.sort_order, EXCLUDED.sort_order),
  -- Idempotent: seed fills only keys absent on the row; existing/SuperAdmin values win
  -- (jsonb || : right-hand keys overwrite left)
  limits = public.subscription_plans_ensure_limit_keys(
    EXCLUDED.limits || COALESCE(public.subscription_plans.limits, '{}'::jsonb)
  );

-- Normalize limits on ALL plans (fill missing keys only; convert storage_gb / ai_requests_per_month)
UPDATE public.subscription_plans
SET limits = public.subscription_plans_ensure_limit_keys(limits);

-- Drop legacy alias keys after conversion (canonical names only; values already copied when missing)
UPDATE public.subscription_plans
SET limits = (limits - 'storage_gb' - 'ai_requests_per_month' - 'deals');

-- Registration-default flag (separate from is_active so inactive paid plans stay inactive)
ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS is_registration_default boolean NOT NULL DEFAULT false;

UPDATE public.subscription_plans SET is_registration_default = false;
UPDATE public.subscription_plans
SET is_registration_default = true, is_active = true
WHERE plan_key = 'trial';

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscription_plans_one_registration_default
  ON public.subscription_plans (is_registration_default)
  WHERE is_registration_default = true;

-- Rename legacy catalog key basic→starter only (NEVER rename billing catalog "pro":
-- billing plan_key "pro" ≠ SaaS users.plan "pro"; they must not be mixed)
UPDATE public.subscription_plans
SET plan_key = 'starter',
    limits = public.subscription_plans_ensure_limit_keys(limits) - 'storage_gb' - 'ai_requests_per_month' - 'deals'
WHERE plan_key = 'basic'
  AND NOT EXISTS (SELECT 1 FROM public.subscription_plans sp WHERE sp.plan_key = 'starter' AND sp.id <> subscription_plans.id);

-- ---------------------------------------------------------------------------
-- Daily AI usage counter (for ai_requests_per_day)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_daily_usage (
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  usage_date date NOT NULL,
  ai_requests integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_company_daily_usage_date
  ON public.company_daily_usage (usage_date);

ALTER TABLE public.company_usage
  ADD COLUMN IF NOT EXISTS leads_created integer NOT NULL DEFAULT 0;

ALTER TABLE public.company_usage
  ADD COLUMN IF NOT EXISTS ai_requests integer NOT NULL DEFAULT 0;

-- Dedupe monthly usage rows before unique index
DELETE FROM public.company_usage a
USING public.company_usage b
WHERE a.company_id = b.company_id
  AND a.period_start = b.period_start
  AND a.ctid < b.ctid;

-- Required for atomic monthly upserts in assert_within_limit
CREATE UNIQUE INDEX IF NOT EXISTS idx_company_usage_company_period
  ON public.company_usage (company_id, period_start);

-- ---------------------------------------------------------------------------
-- Backfill company_subscriptions from companies.plan / owner users.plan
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.map_legacy_plan_key(p_raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE lower(trim(COALESCE(p_raw, '')))
    WHEN 'offer' THEN 'quick_offer'
    WHEN 'pro' THEN 'starter'
    WHEN 'business' THEN 'professional'
    WHEN 'growth' THEN 'enterprise'
    WHEN 'trial' THEN 'trial'
    WHEN 'basic' THEN 'starter'
    WHEN 'quick_offer' THEN 'quick_offer'
    WHEN 'starter' THEN 'starter'
    WHEN 'professional' THEN 'professional'
    WHEN 'enterprise' THEN 'enterprise'
    ELSE 'trial'
  END;
$$;

-- Resolve SaaS entitlement from users.plan / companies.plan ONLY.
-- Do NOT use company_subscriptions → subscription_plans.plan_key here:
-- billing catalog keys (e.g. inactive "pro") are a different vocabulary from
-- SaaS users.plan "pro" (→ starter).
--
-- status = 'trial' (incl. early_bird_position): ALWAYS use companies.plan.
-- Early-bird owners often have users.plan=growth while still on trial —
-- that must NOT promote them to enterprise during backfill.
-- Active firms: take the higher of mapped users.plan vs companies.plan.
--
-- Single statement (writable CTEs) — no TEMP TABLE. Supabase SQL Editor
-- often loses TEMP tables across statement boundaries / connection pooling.
WITH owner_plan AS (
  SELECT DISTINCT ON (cm.company_id)
    cm.company_id,
    u.plan AS user_plan
  FROM public.company_members cm
  JOIN public.users u ON u.id = cm.user_id
  WHERE cm.role = 'owner'
  ORDER BY cm.company_id, cm.created_at ASC
),
ranked AS (
  SELECT
    c.id AS company_id,
    c.status AS company_status,
    public.map_legacy_plan_key(NULLIF(trim(op.user_plan), '')) AS from_user,
    public.map_legacy_plan_key(NULLIF(trim(c.plan), '')) AS from_company,
    CASE public.map_legacy_plan_key(NULLIF(trim(op.user_plan), ''))
      WHEN 'trial' THEN 0
      WHEN 'quick_offer' THEN 1
      WHEN 'starter' THEN 2
      WHEN 'professional' THEN 3
      WHEN 'enterprise' THEN 4
      ELSE -1
    END AS user_rank,
    CASE public.map_legacy_plan_key(NULLIF(trim(c.plan), ''))
      WHEN 'trial' THEN 0
      WHEN 'quick_offer' THEN 1
      WHEN 'starter' THEN 2
      WHEN 'professional' THEN 3
      WHEN 'enterprise' THEN 4
      ELSE -1
    END AS company_rank
  FROM public.companies c
  LEFT JOIN owner_plan op ON op.company_id = c.id
),
resolved AS (
  SELECT
    company_id,
    CASE
      WHEN lower(trim(COALESCE(company_status, ''))) = 'trial' THEN
        CASE WHEN company_rank >= 0 THEN from_company ELSE 'trial' END
      WHEN user_rank >= company_rank AND user_rank >= 0 THEN from_user
      WHEN company_rank >= 0 THEN from_company
      ELSE 'trial'
    END AS plan_key
  FROM ranked
),
plan_ids AS (
  SELECT r.company_id, r.plan_key, sp.id AS plan_id
  FROM resolved r
  JOIN public.subscription_plans sp ON sp.plan_key = r.plan_key
),
ins AS (
  INSERT INTO public.company_subscriptions (
    company_id, plan_id, status, payment_provider, auto_renew, created_at, updated_at
  )
  SELECT
    p.company_id,
    p.plan_id,
    CASE WHEN p.plan_key = 'trial' THEN 'trialing' ELSE 'active' END,
    'manual',
    true,
    now(),
    now()
  FROM plan_ids p
  WHERE NOT EXISTS (
    SELECT 1 FROM public.company_subscriptions cs WHERE cs.company_id = p.company_id
  )
  RETURNING company_id
),
upd AS (
  UPDATE public.company_subscriptions cs
  SET
    plan_id = p.plan_id,
    status = CASE
      WHEN cs.status IN ('canceled', 'expired', 'incomplete', 'past_due') THEN cs.status
      WHEN p.plan_key = 'trial' THEN 'trialing'
      ELSE 'active'
    END,
    updated_at = now()
  FROM plan_ids p
  WHERE cs.company_id = p.company_id
    AND cs.plan_id IS DISTINCT FROM p.plan_id
  RETURNING cs.company_id
)
UPDATE public.companies c
SET plan = p.plan_key
FROM plan_ids p
WHERE c.id = p.company_id
  AND c.plan IS DISTINCT FROM p.plan_key;

-- ---------------------------------------------------------------------------
-- Default subscription trigger: use platform_settings.default_plan when set
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_default_subscription()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_plan_key text;
  v_plan_id uuid;
  v_trial_days int := 14;
BEGIN
  SELECT COALESCE(NULLIF(trim(default_plan), ''), 'trial'),
         COALESCE(trial_days, 14)
    INTO v_plan_key, v_trial_days
  FROM public.platform_settings
  WHERE id = '00000000-0000-0000-0000-000000000001';

  v_plan_key := public.map_legacy_plan_key(v_plan_key);

  SELECT id INTO v_plan_id
  FROM public.subscription_plans
  WHERE plan_key = v_plan_key AND is_active = true
  LIMIT 1;

  -- Prefer explicit registration-default flag (usually trial) over hard-coded key
  IF v_plan_id IS NULL THEN
    SELECT id INTO v_plan_id
    FROM public.subscription_plans
    WHERE is_registration_default = true AND is_active = true
    LIMIT 1;
  END IF;

  IF v_plan_id IS NULL THEN
    SELECT id INTO v_plan_id
    FROM public.subscription_plans
    WHERE plan_key = 'trial' AND is_active = true
    LIMIT 1;
  END IF;

  IF v_plan_id IS NOT NULL THEN
    INSERT INTO public.company_subscriptions (
      company_id, plan_id, status, payment_provider, trial_ends_at, current_period_end
    )
    VALUES (
      NEW.id,
      v_plan_id,
      'trialing',
      'manual',
      now() + make_interval(days => GREATEST(v_trial_days, 0)),
      now() + make_interval(days => GREATEST(v_trial_days, 0))
    )
    ON CONFLICT (company_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

-- Upsert helper for app registration (atomic vs silent continue)
CREATE OR REPLACE FUNCTION public.ensure_company_subscription(
  p_company_id uuid,
  p_plan_key text,
  p_trial_ends_at timestamptz DEFAULT NULL,
  p_status text DEFAULT 'active'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan_id uuid;
  v_key text := public.map_legacy_plan_key(p_plan_key);
  v_sub_id uuid;
BEGIN
  SELECT id INTO v_plan_id
  FROM public.subscription_plans
  WHERE plan_key = v_key AND is_active = true
  LIMIT 1;

  -- Registration path: fall back to is_registration_default (trial) if key missing/inactive
  IF v_plan_id IS NULL AND (v_key = 'trial' OR COALESCE(p_plan_key, '') = '') THEN
    SELECT id INTO v_plan_id
    FROM public.subscription_plans
    WHERE is_registration_default = true AND is_active = true
    LIMIT 1;
  END IF;

  IF v_plan_id IS NULL THEN
    RAISE EXCEPTION 'plan_not_found:%', v_key USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.company_subscriptions (
    company_id, plan_id, status, payment_provider, trial_ends_at, current_period_end, auto_renew
  )
  VALUES (
    p_company_id,
    v_plan_id,
    COALESCE(NULLIF(p_status, ''), 'active'),
    'manual',
    p_trial_ends_at,
    p_trial_ends_at,
    true
  )
  ON CONFLICT (company_id) DO UPDATE
  SET
    plan_id = EXCLUDED.plan_id,
    status = EXCLUDED.status,
    trial_ends_at = COALESCE(EXCLUDED.trial_ends_at, public.company_subscriptions.trial_ends_at),
    current_period_end = COALESCE(EXCLUDED.current_period_end, public.company_subscriptions.current_period_end),
    updated_at = now()
  RETURNING id INTO v_sub_id;

  UPDATE public.companies SET plan = v_key WHERE id = p_company_id;

  RETURN v_sub_id;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_company_subscription(uuid, text, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_company_subscription(uuid, text, timestamptz, text) TO service_role;

-- ---------------------------------------------------------------------------
-- Atomic limit check + consume
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assert_within_limit(
  p_company_id uuid,
  p_kind text,
  p_delta numeric DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limits jsonb;
  v_limit numeric;
  v_current numeric := 0;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_usage_id uuid;
  v_day date := (now() AT TIME ZONE 'utc')::date;
  v_key text;
BEGIN
  IF p_company_id IS NULL OR p_kind IS NULL OR p_kind = '' THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'INVALID_ARGS', 'kind', p_kind);
  END IF;

  SELECT public.subscription_plans_ensure_limit_keys(sp.limits)
    INTO v_limits
  FROM public.company_subscriptions cs
  JOIN public.subscription_plans sp ON sp.id = cs.plan_id
  WHERE cs.company_id = p_company_id
    AND cs.status IN ('active', 'trialing')
  ORDER BY cs.updated_at DESC NULLS LAST
  LIMIT 1;

  IF v_limits IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'PLAN_NOT_CONFIGURED', 'kind', p_kind);
  END IF;

  v_key := CASE p_kind
    WHEN 'users' THEN 'users'
    WHEN 'deals' THEN 'deals_per_month'
    WHEN 'leads' THEN 'leads_total'
    WHEN 'storage_mb' THEN 'storage_mb'
    WHEN 'ai_requests' THEN 'ai_requests_per_day'
    ELSE NULL
  END;

  IF v_key IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'UNKNOWN_KIND', 'kind', p_kind);
  END IF;

  IF NOT (v_limits ? v_key) THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'LIMIT_KEY_MISSING', 'kind', p_kind, 'limit_key', v_key);
  END IF;

  v_limit := (v_limits ->> v_key)::numeric;

  -- Unlimited
  IF v_limit = -1 THEN
    RETURN jsonb_build_object(
      'allowed', true,
      'code', 'OK',
      'kind', p_kind,
      'current', 0,
      'limit', -1,
      'is_unlimited', true
    );
  END IF;

  IF p_kind = 'users' THEN
    SELECT COUNT(*)::numeric INTO v_current
    FROM public.company_members
    WHERE company_id = p_company_id;

    IF v_current + COALESCE(p_delta, 1) > v_limit THEN
      RETURN jsonb_build_object(
        'allowed', false, 'code', 'LIMIT_USERS', 'kind', p_kind,
        'current', v_current, 'limit', v_limit, 'is_unlimited', false
      );
    END IF;

    RETURN jsonb_build_object(
      'allowed', true, 'code', 'OK', 'kind', p_kind,
      'current', v_current, 'limit', v_limit, 'is_unlimited', false
    );
  END IF;

  IF p_kind = 'leads' THEN
    SELECT COUNT(*)::numeric INTO v_current
    FROM public.leads
    WHERE company_id = p_company_id;

    IF v_current + COALESCE(p_delta, 1) > v_limit THEN
      RETURN jsonb_build_object(
        'allowed', false, 'code', 'LIMIT_LEADS', 'kind', p_kind,
        'current', v_current, 'limit', v_limit, 'is_unlimited', false
      );
    END IF;

    RETURN jsonb_build_object(
      'allowed', true, 'code', 'OK', 'kind', p_kind,
      'current', v_current, 'limit', v_limit, 'is_unlimited', false
    );
  END IF;

  IF p_kind = 'ai_requests' THEN
    INSERT INTO public.company_daily_usage (company_id, usage_date, ai_requests)
    VALUES (p_company_id, v_day, 0)
    ON CONFLICT (company_id, usage_date) DO NOTHING;

    SELECT ai_requests INTO v_current
    FROM public.company_daily_usage
    WHERE company_id = p_company_id AND usage_date = v_day
    FOR UPDATE;

    IF v_current + COALESCE(p_delta, 1) > v_limit THEN
      RETURN jsonb_build_object(
        'allowed', false, 'code', 'LIMIT_AI_DAILY', 'kind', p_kind,
        'current', v_current, 'limit', v_limit, 'is_unlimited', false
      );
    END IF;

    UPDATE public.company_daily_usage
    SET ai_requests = ai_requests + COALESCE(p_delta, 1)::int,
        updated_at = now()
    WHERE company_id = p_company_id AND usage_date = v_day;

    RETURN jsonb_build_object(
      'allowed', true, 'code', 'OK', 'kind', p_kind,
      'current', v_current + COALESCE(p_delta, 1), 'limit', v_limit, 'is_unlimited', false
    );
  END IF;

  -- Monthly usage row for deals / storage accounting
  v_period_start := date_trunc('month', now());
  v_period_end := v_period_start + interval '1 month';

  INSERT INTO public.company_usage (
    company_id, period_start, period_end, deals_created, leads_created, storage_used_mb, ai_requests
  )
  VALUES (p_company_id, v_period_start, v_period_end, 0, 0, 0, 0)
  ON CONFLICT (company_id, period_start) DO NOTHING;

  SELECT id
    INTO v_usage_id
  FROM public.company_usage
  WHERE company_id = p_company_id
    AND period_start = v_period_start
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF v_usage_id IS NULL THEN
    INSERT INTO public.company_usage (
      company_id, period_start, period_end, deals_created, leads_created, storage_used_mb
    )
    VALUES (p_company_id, v_period_start, v_period_end, 0, 0, 0)
    RETURNING id INTO v_usage_id;
  END IF;

  IF p_kind = 'deals' THEN
    SELECT deals_created INTO v_current
    FROM public.company_usage WHERE id = v_usage_id FOR UPDATE;

    IF v_current + COALESCE(p_delta, 1) > v_limit THEN
      RETURN jsonb_build_object(
        'allowed', false, 'code', 'LIMIT_DEALS', 'kind', p_kind,
        'current', v_current, 'limit', v_limit, 'is_unlimited', false
      );
    END IF;

    UPDATE public.company_usage
    SET deals_created = deals_created + COALESCE(p_delta, 1)::int,
        updated_at = now()
    WHERE id = v_usage_id;

    RETURN jsonb_build_object(
      'allowed', true, 'code', 'OK', 'kind', p_kind,
      'current', v_current + COALESCE(p_delta, 1), 'limit', v_limit, 'is_unlimited', false
    );
  END IF;

  IF p_kind = 'storage_mb' THEN
    SELECT storage_used_mb INTO v_current
    FROM public.company_usage WHERE id = v_usage_id FOR UPDATE;

    IF v_current + COALESCE(p_delta, 0) > v_limit THEN
      RETURN jsonb_build_object(
        'allowed', false, 'code', 'LIMIT_STORAGE', 'kind', p_kind,
        'current', v_current, 'limit', v_limit, 'is_unlimited', false
      );
    END IF;

    UPDATE public.company_usage
    SET storage_used_mb = storage_used_mb + COALESCE(p_delta, 0),
        updated_at = now()
    WHERE id = v_usage_id;

    RETURN jsonb_build_object(
      'allowed', true, 'code', 'OK', 'kind', p_kind,
      'current', v_current + COALESCE(p_delta, 0), 'limit', v_limit, 'is_unlimited', false
    );
  END IF;

  RETURN jsonb_build_object('allowed', false, 'code', 'UNKNOWN_KIND', 'kind', p_kind);
END;
$$;

-- Release consumed quota (e.g. S3 upload failed after storage consume)
CREATE OR REPLACE FUNCTION public.release_limit_usage(
  p_company_id uuid,
  p_kind text,
  p_delta numeric DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_period_start timestamptz := date_trunc('month', now());
  v_day date := (now() AT TIME ZONE 'utc')::date;
BEGIN
  IF p_kind = 'deals' THEN
    UPDATE public.company_usage
    SET deals_created = GREATEST(deals_created - COALESCE(p_delta, 1)::int, 0),
        updated_at = now()
    WHERE company_id = p_company_id AND period_start = v_period_start;
  ELSIF p_kind = 'storage_mb' THEN
    UPDATE public.company_usage
    SET storage_used_mb = GREATEST(storage_used_mb - COALESCE(p_delta, 0), 0),
        updated_at = now()
    WHERE company_id = p_company_id AND period_start = v_period_start;
  ELSIF p_kind = 'ai_requests' THEN
    UPDATE public.company_daily_usage
    SET ai_requests = GREATEST(ai_requests - COALESCE(p_delta, 1)::int, 0),
        updated_at = now()
    WHERE company_id = p_company_id AND usage_date = v_day;
  END IF;

  RETURN jsonb_build_object('ok', true, 'kind', p_kind);
END;
$$;

-- Replace legacy check_plan_limit to use jsonb limits
CREATE OR REPLACE FUNCTION public.check_plan_limit(
  p_company_id uuid,
  p_limit_type text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.assert_within_limit(
    p_company_id,
    CASE p_limit_type
      WHEN 'storage' THEN 'storage_mb'
      ELSE p_limit_type
    END,
    0
  );
END;
$$;

REVOKE ALL ON FUNCTION public.assert_within_limit(uuid, text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_within_limit(uuid, text, numeric) TO service_role;

REVOKE ALL ON FUNCTION public.release_limit_usage(uuid, text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_limit_usage(uuid, text, numeric) TO service_role;

REVOKE ALL ON FUNCTION public.check_plan_limit(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_plan_limit(uuid, text) TO authenticated, service_role;

-- platform default_plan should be a catalog key; empty/invalid → trial (registration default)
UPDATE public.platform_settings
SET default_plan = COALESCE(
  (
    SELECT sp.plan_key
    FROM public.subscription_plans sp
    WHERE sp.plan_key = public.map_legacy_plan_key(platform_settings.default_plan)
      AND sp.is_active = true
    LIMIT 1
  ),
  (
    SELECT sp.plan_key
    FROM public.subscription_plans sp
    WHERE sp.is_registration_default = true AND sp.is_active = true
    LIMIT 1
  ),
  'trial'
)
WHERE id = '00000000-0000-0000-0000-000000000001';
