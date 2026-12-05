import { NextResponse } from 'next/server'
import {
  getUserCompanyRole,
  getUserPrimaryCompanyId,
  getUserSubscriptionPlan,
} from '@/lib/subscription/load-user-plan'
import { getCompanyPlan } from '@/lib/subscription/get-company-plan'
import { hasAccess, minPlanForFeature } from '@/lib/subscription/plan-access'
import type { SaasFeature } from '@/lib/subscription/plan-types'

export function planRequiredResponse(feature: SaasFeature): NextResponse {
  const requiredPlan = minPlanForFeature(feature)
  return NextResponse.json(
    {
      error: 'This feature is not available on your current plan.',
      code: 'PLAN_REQUIRED',
      feature,
      required_plan: requiredPlan,
    },
    { status: 403 },
  )
}

/**
 * Feature gate from the user's current company plan (getCompanyPlan).
 * Platform super-admins resolve to enterprise via getUserSubscriptionPlan.
 */
export async function assertUserHasFeature(
  userId: string,
  feature: SaasFeature,
): Promise<NextResponse | null> {
  const role = await getUserCompanyRole(userId)
  const companyId = await getUserPrimaryCompanyId(userId)

  if (companyId) {
    const companyPlan = await getCompanyPlan(companyId)
    if (companyPlan) {
      if (!hasAccess({ plan: companyPlan.planKey }, feature, role)) {
        return planRequiredResponse(feature)
      }
      return null
    }
  }

  const plan = await getUserSubscriptionPlan(userId)
  if (!hasAccess({ plan }, feature, role)) return planRequiredResponse(feature)
  return null
}
