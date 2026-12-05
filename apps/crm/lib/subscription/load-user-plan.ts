import { createClient } from '@supabase/supabase-js'
import { isSuperAdmin } from '@/lib/auth/isSuperAdmin'
import { getCompanyPlan, readLegacyUserPlanWarning } from '@/lib/subscription/get-company-plan'
import type { SubscriptionPlan } from '@/lib/subscription/plan-types'

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

const supabase =
  SUPABASE_URL && SERVICE_KEY
    ? createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: 'public' } })
    : undefined

/**
 * Resolve the caller's primary company id (most recent membership).
 */
export async function getUserPrimaryCompanyId(userId: string): Promise<string | null> {
  if (!supabase || !userId) return null
  const { data } = await supabase
    .from('company_members')
    .select('company_id')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return data?.company_id ?? null
}

/**
 * SaaS plan for gating: from the user's current company via getCompanyPlan.
 * Platform super-admins always get enterprise.
 */
export async function getUserSubscriptionPlan(userId: string): Promise<SubscriptionPlan> {
  if (!userId) return 'trial'
  if (await isSuperAdmin(userId)) return 'enterprise'
  if (!supabase) return 'trial'

  const companyId = await getUserPrimaryCompanyId(userId)
  if (companyId) {
    const companyPlan = await getCompanyPlan(companyId, supabase)
    if (companyPlan) return companyPlan.planKey
  }

  const legacy = await readLegacyUserPlanWarning(userId, supabase)
  return legacy ?? 'trial'
}

/** Role in the user's primary company. */
export async function getUserCompanyRole(userId: string): Promise<string | null> {
  if (!supabase || !userId) return null

  const { data: membership } = await supabase
    .from('company_members')
    .select('role')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  return membership?.role ?? null
}
