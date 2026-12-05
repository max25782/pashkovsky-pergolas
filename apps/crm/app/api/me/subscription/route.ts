import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  getUserCompanyRole,
  getUserPrimaryCompanyId,
  getUserSubscriptionPlan,
} from '@/lib/subscription/load-user-plan'
import { getCompanyPlan } from '@/lib/subscription/get-company-plan'
import { createClient as createServiceClient } from '@supabase/supabase-js'

export const dynamic = 'force-dynamic'

async function loadUsage(companyId: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null

  const supabase = createServiceClient(url, key, { db: { schema: 'public' } })
  const periodStart = new Date()
  periodStart.setUTCDate(1)
  periodStart.setUTCHours(0, 0, 0, 0)
  const today = new Date().toISOString().slice(0, 10)

  const [members, leads, usage, daily] = await Promise.all([
    supabase
      .from('company_members')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId),
    supabase
      .from('leads')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId),
    supabase
      .from('company_usage')
      .select('deals_created, storage_used_mb')
      .eq('company_id', companyId)
      .eq('period_start', periodStart.toISOString())
      .maybeSingle(),
    supabase
      .from('company_daily_usage')
      .select('ai_requests')
      .eq('company_id', companyId)
      .eq('usage_date', today)
      .maybeSingle(),
  ])

  return {
    users: members.count ?? 0,
    leads_total: leads.count ?? 0,
    deals_per_month: usage.data?.deals_created ?? 0,
    storage_mb: Number(usage.data?.storage_used_mb ?? 0),
    ai_requests_per_day: daily.data?.ai_requests ?? 0,
  }
}

export async function GET() {
  try {
    const supabase = createClient()
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser()

    if (userError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const [plan, role, companyId] = await Promise.all([
      getUserSubscriptionPlan(user.id),
      getUserCompanyRole(user.id),
      getUserPrimaryCompanyId(user.id),
    ])

    let limits = null
    let usage = null
    let planKey = plan
    let displayName = null

    if (companyId) {
      const companyPlan = await getCompanyPlan(companyId)
      if (companyPlan) {
        planKey = companyPlan.planKey
        limits = companyPlan.limits
        displayName = companyPlan.displayName
        usage = await loadUsage(companyId)
      }
    }

    return NextResponse.json({
      plan: planKey,
      role,
      company_id: companyId,
      limits,
      usage,
      display_name: displayName,
    })
  } catch (e) {
    console.error('[me/subscription]', e)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
