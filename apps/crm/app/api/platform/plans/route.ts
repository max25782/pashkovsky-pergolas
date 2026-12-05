/**
 * GET /api/platform/plans — active subscription_plans for SuperAdmin selects.
 */
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { checkSuperAdminAuth } from '@/lib/middleware/superadmin-auth'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const session = await checkSuperAdminAuth(request)
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  )

  const { data, error } = await supabase
    .from('subscription_plans')
    .select('id, plan_key, display_name, price_monthly, limits, is_active, is_registration_default, sort_order')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })

  if (error) {
    console.error('[platform/plans]', error.message)
    return NextResponse.json({ error: 'Failed to load plans' }, { status: 500 })
  }

  return NextResponse.json({ plans: data ?? [] })
}
