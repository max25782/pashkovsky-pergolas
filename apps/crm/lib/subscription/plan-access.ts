import type {
  CatalogPlanKey,
  LegacySubscriptionPlan,
  SaasFeature,
  SubscriptionPlan,
  UserPlanContext,
} from '@/lib/subscription/plan-types'

export const PLAN_ORDER: Record<CatalogPlanKey, number> = {
  trial: 0,
  quick_offer: 1,
  starter: 2,
  professional: 3,
  enterprise: 4,
}

/**
 * Minimum catalog plan for each feature.
 * Compatibility: enterprise ≡ growth, professional ≡ business, starter ≡ pro, quick_offer ≡ offer.
 */
const FEATURE_MIN_PLAN: Record<SaasFeature, CatalogPlanKey> = {
  quick_offer: 'quick_offer',
  crm_home: 'starter',
  deals: 'starter',
  clients: 'starter',
  save_offer_to_crm: 'starter',
  gallery: 'starter',
  articles: 'starter',
  leads: 'professional',
  statistics: 'professional',
  reports_finance: 'professional',
  workers: 'professional',
  inventory: 'professional',
  material_orders: 'professional',
  profiles_catalog: 'professional',
  ai_chat: 'professional',
  ai_analytics: 'professional',
  ai_media: 'enterprise',
  ai_director: 'enterprise',
  integrations: 'enterprise',
}

const LEGACY_TO_CATALOG: Record<LegacySubscriptionPlan, CatalogPlanKey> = {
  offer: 'quick_offer',
  pro: 'starter',
  business: 'professional',
  growth: 'enterprise',
}

const CATALOG_TO_LEGACY: Partial<Record<CatalogPlanKey, LegacySubscriptionPlan>> = {
  quick_offer: 'offer',
  starter: 'pro',
  professional: 'business',
  enterprise: 'growth',
}

export function legacyToCatalogPlan(value: unknown): CatalogPlanKey {
  if (value === 'offer' || value === 'pro' || value === 'business' || value === 'growth') {
    return LEGACY_TO_CATALOG[value]
  }
  return normalizePlan(value)
}

export function catalogToLegacyPlan(value: CatalogPlanKey): LegacySubscriptionPlan | null {
  return CATALOG_TO_LEGACY[value] ?? null
}

export function normalizePlan(value: unknown): SubscriptionPlan {
  if (
    value === 'trial' ||
    value === 'quick_offer' ||
    value === 'starter' ||
    value === 'professional' ||
    value === 'enterprise'
  ) {
    return value
  }
  if (value === 'offer' || value === 'pro' || value === 'business' || value === 'growth') {
    return LEGACY_TO_CATALOG[value]
  }
  if (value === 'basic') return 'starter'
  return 'trial'
}

export function hasAccess(
  user: UserPlanContext,
  feature: SaasFeature,
  memberRole?: string | null,
): boolean {
  if (memberRole === 'salesperson') {
    return SALESPERSON_PLAN_FEATURES.includes(feature)
  }
  const need = FEATURE_MIN_PLAN[feature]
  return PLAN_ORDER[user.plan] >= PLAN_ORDER[need]
}

/** Features unlocked for salesperson by role — same company data, no Professional plan. */
export const SALESPERSON_PLAN_FEATURES: readonly SaasFeature[] = [
  'crm_home',
  'leads',
  'quick_offer',
]

export function minPlanForFeature(feature: SaasFeature): SubscriptionPlan {
  return FEATURE_MIN_PLAN[feature]
}

/** Next plan tier name for upgrade copy (single step). */
export function upgradePlanForFeature(feature: SaasFeature): SubscriptionPlan {
  return minPlanForFeature(feature)
}
