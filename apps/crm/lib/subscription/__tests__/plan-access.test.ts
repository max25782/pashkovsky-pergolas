/**
 * @jest-environment node
 */
import {
  catalogToLegacyPlan,
  hasAccess,
  legacyToCatalogPlan,
  normalizePlan,
  PLAN_ORDER,
} from '../plan-access'

describe('plan-access catalog mapping', () => {
  it('maps legacy → catalog', () => {
    expect(legacyToCatalogPlan('offer')).toBe('quick_offer')
    expect(legacyToCatalogPlan('pro')).toBe('starter')
    expect(legacyToCatalogPlan('business')).toBe('professional')
    expect(legacyToCatalogPlan('growth')).toBe('enterprise')
  })

  it('normalizePlan accepts catalog and legacy', () => {
    expect(normalizePlan('enterprise')).toBe('enterprise')
    expect(normalizePlan('growth')).toBe('enterprise')
    expect(normalizePlan('weird')).toBe('trial')
  })

  it('enterprise ≡ former growth for AI features', () => {
    expect(hasAccess({ plan: 'enterprise' }, 'ai_director')).toBe(true)
    expect(hasAccess({ plan: 'enterprise' }, 'ai_media')).toBe(true)
    expect(hasAccess({ plan: 'professional' }, 'ai_director')).toBe(false)
    expect(hasAccess({ plan: 'professional' }, 'leads')).toBe(true)
    expect(hasAccess({ plan: 'starter' }, 'deals')).toBe(true)
    expect(hasAccess({ plan: 'quick_offer' }, 'deals')).toBe(false)
  })

  it('PLAN_ORDER ranks enterprise highest', () => {
    expect(PLAN_ORDER.enterprise).toBeGreaterThan(PLAN_ORDER.professional)
    expect(catalogToLegacyPlan('enterprise')).toBe('growth')
  })
})
