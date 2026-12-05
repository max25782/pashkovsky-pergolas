/** Catalog plan keys in subscription_plans.plan_key (source of truth). */
export type CatalogPlanKey =
  | 'trial'
  | 'quick_offer'
  | 'starter'
  | 'professional'
  | 'enterprise'

/** @deprecated Legacy users.plan values — read-only compatibility. */
export type LegacySubscriptionPlan = 'offer' | 'pro' | 'business' | 'growth'

/** Primary plan type used by hasAccess / UI after Delivery A. */
export type SubscriptionPlan = CatalogPlanKey

/** Named product capabilities — map to minimum catalog plan in plan-access. */
export type SaasFeature =
  | 'quick_offer'
  | 'crm_home'
  | 'leads'
  | 'deals'
  | 'clients'
  | 'save_offer_to_crm'
  | 'gallery'
  | 'articles'
  | 'ai_media'
  | 'statistics'
  | 'reports_finance'
  | 'workers'
  | 'inventory'
  | 'material_orders'
  | 'profiles_catalog'
  | 'ai_director'
  | 'ai_chat'
  | 'ai_analytics'
  | 'integrations'

export interface UserPlanContext {
  plan: SubscriptionPlan
}

/** Required keys in subscription_plans.limits. Missing key = config error. -1 = unlimited. */
export type PlanLimitKey =
  | 'users'
  | 'deals_per_month'
  | 'leads_total'
  | 'storage_mb'
  | 'ai_requests_per_day'
  | 'ai_budget_usd_per_month'

export type PlanLimits = Record<PlanLimitKey, number>

export interface CompanyPlan {
  companyId: string
  planId: string
  planKey: CatalogPlanKey
  displayName: { en?: string; he?: string; ru?: string; sr?: string }
  limits: PlanLimits
  status: string
  features: string[]
}
