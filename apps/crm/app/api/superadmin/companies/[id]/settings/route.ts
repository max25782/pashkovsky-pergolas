import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/lib/middleware/superadmin-auth'
import { createClient } from '@supabase/supabase-js'

export const dynamic = 'force-dynamic'

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!

const supabaseAdmin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
})

interface UpdateCompanyRequest {
  name?: string
  primary_email?: string
  status?: 'trial' | 'active' | 'suspended' | 'cancelled'
  plan?: string
}

/**
 * GET /api/superadmin/companies/[id]/settings
 * Get company settings
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireSuperAdmin(request)
    const params = await context.params
    const companyId = params.id

    const { data: company, error } = await supabaseAdmin
      .from('companies')
      .select('*')
      .eq('id', companyId)
      .single()

    if (error || !company) {
      return NextResponse.json(
        { error: 'Company not found' },
        { status: 404 }
      )
    }

    return NextResponse.json(company)
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error)
    if (msg?.includes('Unauthorized')) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }
    return NextResponse.json(
      { error: msg || 'Internal server error' },
      { status: 500 }
    )
  }
}

/**
 * PATCH /api/superadmin/companies/[id]/settings
 * Update company settings
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const adminSession = await requireSuperAdmin(request)
    const params = await context.params
    const companyId = params.id

    const body: UpdateCompanyRequest = await request.json()

    // Validate status if provided
    if (body.status && !['trial', 'active', 'suspended', 'cancelled'].includes(body.status)) {
      return NextResponse.json(
        { error: 'Invalid status. Must be: trial, active, suspended, or cancelled' },
        { status: 400 }
      )
    }

    // Validate email format if provided
    if (body.primary_email) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (!emailRegex.test(body.primary_email)) {
        return NextResponse.json(
          { error: 'Invalid email format' },
          { status: 400 }
        )
      }
    }

    // Update company
    const updateData: any = {}
    if (body.name !== undefined) updateData.name = body.name
    if (body.primary_email !== undefined) updateData.primary_email = body.primary_email
    if (body.status !== undefined) updateData.status = body.status
    if (body.plan !== undefined) updateData.plan = body.plan

    const { data: company, error } = await supabaseAdmin
      .from('companies')
      .update(updateData)
      .eq('id', companyId)
      .select()
      .single()

    if (error) {
      console.error('[Update Company Settings] Error:', error)
      return NextResponse.json(
        { error: error.message || 'Failed to update company' },
        { status: 500 }
      )
    }

    // Plan change: company_subscriptions is source of truth; users.plan mirrored for legacy read-only.
    if (body.plan) {
      const { normalizePlan, catalogToLegacyPlan } = await import('@/lib/subscription/plan-access')
      const catalogKey = normalizePlan(body.plan)
      const { error: subError } = await supabaseAdmin.rpc('ensure_company_subscription', {
        p_company_id: companyId,
        p_plan_key: catalogKey,
        p_trial_ends_at: null,
        p_status: 'active',
      })
      if (subError) {
        console.error('[Update Company Settings] Subscription sync failed:', subError.message)
        return NextResponse.json(
          { error: 'Failed to update company subscription', code: 'SUBSCRIPTION_UPDATE_FAILED' },
          { status: 500 },
        )
      }

      const legacy = catalogToLegacyPlan(catalogKey)
      if (legacy) {
        const { data: members } = await supabaseAdmin
          .from('company_members')
          .select('user_id')
          .eq('company_id', companyId)

        if (members && members.length > 0) {
          const userIds = members.map((m: { user_id: string }) => m.user_id)
          await supabaseAdmin.from('users').update({ plan: legacy }).in('id', userIds)
        }
      }

      await supabaseAdmin.from('companies').update({ plan: catalogKey }).eq('id', companyId)
    }


    return NextResponse.json({
      success: true,
      company,
    })
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error)
    if (msg?.includes('Unauthorized')) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }
    console.error('[Update Company Settings] Error:', error)
    return NextResponse.json(
      { error: msg || 'Internal server error' },
      { status: 500 }
    )
  }
}




