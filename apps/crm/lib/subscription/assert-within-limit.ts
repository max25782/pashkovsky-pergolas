import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

export type LimitKind = 'users' | 'deals' | 'leads' | 'storage_mb' | 'ai_requests'

export interface LimitCheckResult {
  allowed: boolean
  code: string
  kind: string
  current?: number
  limit?: number
  is_unlimited?: boolean
}

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

function serviceClient(): SupabaseClient | null {
  if (!SUPABASE_URL || !SERVICE_KEY) return null
  return createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: 'public' } })
}

function asResult(data: unknown): LimitCheckResult {
  if (!data || typeof data !== 'object') {
    return { allowed: false, code: 'LIMIT_CHECK_FAILED', kind: 'unknown' }
  }
  const row = data as Record<string, unknown>
  return {
    allowed: row.allowed === true,
    code: typeof row.code === 'string' ? row.code : 'LIMIT_CHECK_FAILED',
    kind: typeof row.kind === 'string' ? row.kind : 'unknown',
    current: typeof row.current === 'number' ? row.current : undefined,
    limit: typeof row.limit === 'number' ? row.limit : undefined,
    is_unlimited: row.is_unlimited === true,
  }
}

/**
 * Atomic plan-limit check (and consume for deals / storage / ai_requests).
 * users / leads are count-checks only.
 */
export async function assertWithinLimit(
  companyId: string,
  kind: LimitKind,
  delta: number = 1,
  client?: SupabaseClient,
): Promise<LimitCheckResult> {
  const supabase = client ?? serviceClient()
  if (!supabase) {
    return { allowed: false, code: 'SERVER_NOT_CONFIGURED', kind }
  }

  const { data, error } = await supabase.rpc('assert_within_limit', {
    p_company_id: companyId,
    p_kind: kind,
    p_delta: delta,
  })

  if (error) {
    console.error('[assertWithinLimit]', error.message)
    return { allowed: false, code: 'LIMIT_CHECK_FAILED', kind }
  }

  return asResult(data)
}

export async function releaseLimitUsage(
  companyId: string,
  kind: LimitKind,
  delta: number = 1,
  client?: SupabaseClient,
): Promise<void> {
  const supabase = client ?? serviceClient()
  if (!supabase) return
  const { error } = await supabase.rpc('release_limit_usage', {
    p_company_id: companyId,
    p_kind: kind,
    p_delta: delta,
  })
  if (error) console.error('[releaseLimitUsage]', error.message)
}

const LIMIT_MESSAGES: Record<string, Record<string, string>> = {
  LIMIT_USERS: {
    en: 'User limit reached for your plan.',
    he: 'הגעת למגבלת המשתמשים בתוכנית שלך.',
    ru: 'Достигнут лимит пользователей по тарифу.',
    sr: 'Dostigli ste limit korisnika za vaš paket.',
  },
  LIMIT_DEALS: {
    en: 'Monthly deals limit reached for your plan.',
    he: 'הגעת למגבלת העסקאות החודשית בתוכנית שלך.',
    ru: 'Достигнут месячный лимит сделок по тарифу.',
    sr: 'Dostigli ste mesečni limit poslova za vaš paket.',
  },
  LIMIT_LEADS: {
    en: 'Leads limit reached for your plan.',
    he: 'הגעת למגבלת הלידים בתוכנית שלך.',
    ru: 'Достигнут лимит лидов по тарифу.',
    sr: 'Dostigli ste limit leadova za vaš paket.',
  },
  LIMIT_STORAGE: {
    en: 'Storage limit reached for your plan.',
    he: 'הגעת למגבלת האחסון בתוכנית שלך.',
    ru: 'Достигнут лимит хранилища по тарифу.',
    sr: 'Dostigli ste limit skladišta za vaš paket.',
  },
  LIMIT_AI_DAILY: {
    en: 'Daily AI request limit reached for your plan.',
    he: 'הגעת למגבלת בקשות ה-AI היומית בתוכנית שלך.',
    ru: 'Достигнут дневной лимит AI-запросов по тарифу.',
    sr: 'Dostigli ste dnevni limit AI zahteva za vaš paket.',
  },
  PLAN_NOT_CONFIGURED: {
    en: 'Company plan is not configured.',
    he: 'תוכנית החברה אינה מוגדרת.',
    ru: 'Тариф компании не настроен.',
    sr: 'Paket kompanije nije konfigurisan.',
  },
  LIMIT_KEY_MISSING: {
    en: 'Plan limits are misconfigured.',
    he: 'מגבלות התוכנית אינן מוגדרות כראוי.',
    ru: 'Лимиты тарифа настроены неверно.',
    sr: 'Limit paketa nije ispravno konfigurisan.',
  },
}

export function limitExceededResponse(
  result: LimitCheckResult,
  locale: string = 'he',
): NextResponse {
  const lang = ['he', 'ru', 'en', 'sr'].includes(locale) ? locale : 'he'
  const messages = LIMIT_MESSAGES[result.code] ?? LIMIT_MESSAGES.PLAN_NOT_CONFIGURED
  return NextResponse.json(
    {
      error: messages[lang] || messages.en,
      code: result.code,
      kind: result.kind,
      current: result.current,
      limit: result.limit,
    },
    { status: 402 },
  )
}
