import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { normalizePlan } from '@/lib/subscription/plan-access'
import type {
  CatalogPlanKey,
  CompanyPlan,
  PlanLimitKey,
  PlanLimits,
} from '@/lib/subscription/plan-types'

const REQUIRED_LIMIT_KEYS: PlanLimitKey[] = [
  'users',
  'deals_per_month',
  'leads_total',
  'storage_mb',
  'ai_requests_per_day',
  'ai_budget_usd_per_month',
]

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

function serviceClient(): SupabaseClient | null {
  if (!SUPABASE_URL || !SERVICE_KEY) return null
  return createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: 'public' } })
}

export class PlanConfigError extends Error {
  constructor(
    message: string,
    public readonly code: string,
  ) {
    super(message)
    this.name = 'PlanConfigError'
  }
}

export function parsePlanLimits(raw: unknown): PlanLimits {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new PlanConfigError('Plan limits missing', 'LIMITS_MISSING')
  }
  const obj = raw as Record<string, unknown>
  const limits = {} as PlanLimits
  for (const key of REQUIRED_LIMIT_KEYS) {
    if (!(key in obj)) {
      throw new PlanConfigError(`Plan limit key missing: ${key}`, 'LIMIT_KEY_MISSING')
    }
    const n = Number(obj[key])
    if (!Number.isFinite(n)) {
      throw new PlanConfigError(`Plan limit invalid: ${key}`, 'LIMIT_KEY_INVALID')
    }
    limits[key] = n
  }
  return limits
}

/**
 * Source of truth for company tariff + limits.
 * Reads company_subscriptions → subscription_plans only.
 */
export async function getCompanyPlan(
  companyId: string,
  client?: SupabaseClient,
): Promise<CompanyPlan | null> {
  if (!companyId) return null
  const supabase = client ?? serviceClient()
  if (!supabase) return null

  const { data, error } = await supabase
    .from('company_subscriptions')
    .select(
      `
      status,
      plan_id,
      subscription_plans (
        id,
        plan_key,
        display_name,
        features,
        limits,
        is_active
      )
    `,
    )
    .eq('company_id', companyId)
    .in('status', ['active', 'trialing'])
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error || !data) {
    if (error) console.error('[getCompanyPlan]', error.message)
    return null
  }

  const planRow = Array.isArray(data.subscription_plans)
    ? data.subscription_plans[0]
    : data.subscription_plans

  if (!planRow || typeof planRow !== 'object') return null

  const row = planRow as {
    id: string
    plan_key: string
    display_name: Record<string, string>
    features: unknown
    limits: unknown
  }

  const planKey = normalizePlan(row.plan_key) as CatalogPlanKey
  const limits = parsePlanLimits(row.limits)
  const features = Array.isArray(row.features)
    ? row.features.filter((f): f is string => typeof f === 'string')
    : []

  return {
    companyId,
    planId: row.id,
    planKey,
    displayName: row.display_name ?? {},
    limits,
    status: data.status,
    features,
  }
}

/**
 * @deprecated Prefer getCompanyPlan(companyId). Reads users.plan only as last-resort
 * fallback and logs a warning — column kept for compatibility, not a source of truth.
 */
export async function readLegacyUserPlanWarning(
  userId: string,
  client?: SupabaseClient,
): Promise<CatalogPlanKey | null> {
  const supabase = client ?? serviceClient()
  if (!supabase || !userId) return null
  const { data } = await supabase.from('users').select('plan').eq('id', userId).maybeSingle()
  if (!data?.plan) return null
  console.warn(
    '[subscription] users.plan is deprecated as source of truth; use getCompanyPlan(companyId)',
  )
  return normalizePlan(data.plan)
}
