-- Read-only report: companies whose CURRENT usage already exceeds catalog limits
-- after mapping to the unified plan. Run BEFORE/AFTER applying 078.
-- Grandfathering: these firms keep existing data; new actions are blocked when over limit.
--
-- Does not modify data.

WITH owner_plan AS (
  SELECT DISTINCT ON (cm.company_id)
    cm.company_id,
    u.plan AS user_plan
  FROM public.company_members cm
  JOIN public.users u ON u.id = cm.user_id
  WHERE cm.role = 'owner'
  ORDER BY cm.company_id, cm.created_at ASC
),
resolved AS (
  SELECT
    c.id AS company_id,
    c.name AS company_name,
    public.map_legacy_plan_key(
      COALESCE(
        CASE
          WHEN op.user_plan IN (
            'offer','pro','business','growth','trial',
            'quick_offer','starter','professional','enterprise'
          ) THEN op.user_plan
          ELSE NULL
        END,
        c.plan,
        'trial'
      )
    ) AS plan_key
  FROM public.companies c
  LEFT JOIN owner_plan op ON op.company_id = c.id
),
plans AS (
  SELECT r.*, sp.id AS plan_id, public.subscription_plans_ensure_limit_keys(sp.limits) AS limits
  FROM resolved r
  JOIN public.subscription_plans sp ON sp.plan_key = r.plan_key
),
usage AS (
  SELECT
    p.company_id,
    p.company_name,
    p.plan_key,
    (SELECT COUNT(*) FROM public.company_members m WHERE m.company_id = p.company_id) AS users_used,
    (SELECT COUNT(*) FROM public.leads l WHERE l.company_id = p.company_id) AS leads_used,
    COALESCE((
      SELECT u.deals_created
      FROM public.company_usage u
      WHERE u.company_id = p.company_id
        AND u.period_start = date_trunc('month', now())
      ORDER BY u.created_at DESC
      LIMIT 1
    ), 0) AS deals_used,
    COALESCE((
      SELECT u.storage_used_mb
      FROM public.company_usage u
      WHERE u.company_id = p.company_id
        AND u.period_start = date_trunc('month', now())
      ORDER BY u.created_at DESC
      LIMIT 1
    ), 0) AS storage_used,
    (p.limits->>'users')::numeric AS users_limit,
    (p.limits->>'deals_per_month')::numeric AS deals_limit,
    (p.limits->>'leads_total')::numeric AS leads_limit,
    (p.limits->>'storage_mb')::numeric AS storage_limit
  FROM plans p
)
SELECT
  company_id,
  company_name,
  plan_key,
  users_used,
  users_limit,
  deals_used,
  deals_limit,
  leads_used,
  leads_limit,
  storage_used,
  storage_limit,
  CASE
    WHEN users_limit >= 0 AND users_used > users_limit THEN true ELSE false
  END AS over_users,
  CASE
    WHEN deals_limit >= 0 AND deals_used > deals_limit THEN true ELSE false
  END AS over_deals,
  CASE
    WHEN leads_limit >= 0 AND leads_used > leads_limit THEN true ELSE false
  END AS over_leads,
  CASE
    WHEN storage_limit >= 0 AND storage_used > storage_limit THEN true ELSE false
  END AS over_storage
FROM usage
WHERE
  (users_limit >= 0 AND users_used > users_limit)
  OR (deals_limit >= 0 AND deals_used > deals_limit)
  OR (leads_limit >= 0 AND leads_used > leads_limit)
  OR (storage_limit >= 0 AND storage_used > storage_limit)
ORDER BY company_name;
