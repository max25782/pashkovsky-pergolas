import type { CardState, CatalogCard } from '@/lib/integrations/catalog'

export const DEFAULT_STALE_EVENT_DAYS = 7
export const SIGNATURE_FAILURE_THRESHOLD = 3
export const TOKEN_WARNING_DAYS = 7
export const ALERT_COOLDOWN_MS = 24 * 60 * 60 * 1000

export type WarningKind = 'platform_review' | 'invalid_signature' | 'no_events' | 'token_expired' | 'needs_plan'
export type AlertKind = 'invalid_signature' | 'no_events' | 'token_expiring'

export interface CardWarning {
  kind: WarningKind
  tone: 'info' | 'warning'
}

export interface WarningCopy {
  he: string
  ru: string
  en: string
  sr: string
}

export const WARNING_TEXT: Record<WarningKind | 'secret_once' | 'rotate_warning', WarningCopy> = {
  platform_review: {
    he: 'נדרש אישור האפליקציה אצל הפלטפורמה. יהיה זמין אחרי הבדיקה.',
    ru: 'Нужно одобрение приложения у платформы. Будет доступно после проверки.',
    en: 'The platform must approve the app. Available after review.',
    sr: 'Potrebno je odobrenje aplikacije na platformi. Dostupno nakon provere.',
  },
  invalid_signature: {
    he: 'הסוד שנשלח אינו תואם. עדכנו את הסוד באתר ובדקו שוב.',
    ru: 'Секрет не совпадает. Обновите секрет на сайте и проверьте снова.',
    en: 'The secret does not match. Update it on the site and test again.',
    sr: 'Tajna se ne poklapa. Ažurirajte je na sajtu i proverite ponovo.',
  },
  no_events: {
    he: 'אין אירועים זמן רב. ודאו שהטופס באתר עדיין שולח לכתובת הנכונה.',
    ru: 'Давно нет событий. Проверьте, что форма на сайте всё ещё шлёт на этот адрес.',
    en: 'No events for a while. Check that the site form still posts to this address.',
    sr: 'Nema događaja duže vreme. Proverite da forma na sajtu i dalje šalje na ovu adresu.',
  },
  token_expired: {
    he: 'הטוקן פג או עומד לפוג. חברו את החשבון מחדש.',
    ru: 'Токен истёк или скоро истечёт. Подключите аккаунт снова.',
    en: 'The token expired or is about to expire. Connect the account again.',
    sr: 'Token je istekao ili uskoro ističe. Povežite nalog ponovo.',
  },
  needs_plan: {
    he: 'הכרטיס אינו כלול במסלול הנוכחי.',
    ru: 'Карточка недоступна на текущем тарифе.',
    en: 'This card is not included in the current plan.',
    sr: 'Ova kartica nije uključena u trenutni plan.',
  },
  secret_once: {
    he: 'הסוד מוצג פעם אחת.',
    ru: 'Секрет показывается один раз.',
    en: 'The secret is shown once.',
    sr: 'Tajna se prikazuje samo jednom.',
  },
  rotate_warning: {
    he: 'האתר יפסיק לשלוח פניות עד שתעדכנו את הסוד באתר.',
    ru: 'Сайт перестанет отправлять заявки, пока вы не обновите секрет на сайте.',
    en: 'The site will stop sending leads until you update the secret on the site.',
    sr: 'Sajt će prestati da šalje zahteve dok ne ažurirate tajnu na sajtu.',
  },
}

export function cardWarnings(input: {
  card: CatalogCard
  state: CardState
  lastEventAt: string | null
  connectedAt: string | null
  failureCount: number
  errorMessage: string | null
  tokenExpiresAt: string | null
  now: Date
  staleDays: number
}): CardWarning[] {
  const warnings: CardWarning[] = []
  if (input.state === 'coming_soon' && input.card.platformApproval) {
    warnings.push({ kind: 'platform_review', tone: 'info' })
  }
  if (input.state === 'needs_plan') warnings.push({ kind: 'needs_plan', tone: 'warning' })
  if (input.state === 'error' || input.failureCount >= SIGNATURE_FAILURE_THRESHOLD || input.errorMessage === 'invalid_signature') {
    warnings.push({ kind: 'invalid_signature', tone: 'warning' })
  }
  if (input.errorMessage === 'token_expired' || tokenIsExpiring(input.tokenExpiresAt, input.now)) {
    warnings.push({ kind: 'token_expired', tone: 'warning' })
  }
  if (
    input.card.connectMethod === 'webhook' &&
    input.state === 'connected' &&
    isStale(input.lastEventAt, input.connectedAt, input.now, input.staleDays)
  ) {
    warnings.push({ kind: 'no_events', tone: 'warning' })
  }
  return warnings
}

export function canSendAlert(lastSentAt: string | null, now: Date): boolean {
  if (!lastSentAt) return true
  const sent = new Date(lastSentAt).getTime()
  if (Number.isNaN(sent)) return true
  return now.getTime() - sent >= ALERT_COOLDOWN_MS
}

export function alertKindForWarning(kind: WarningKind): AlertKind | null {
  if (kind === 'invalid_signature') return 'invalid_signature'
  if (kind === 'no_events') return 'no_events'
  if (kind === 'token_expired') return 'token_expiring'
  return null
}

function tokenIsExpiring(expiresAt: string | null, now: Date): boolean {
  if (!expiresAt) return false
  const expires = new Date(expiresAt).getTime()
  if (Number.isNaN(expires)) return false
  return expires - now.getTime() <= TOKEN_WARNING_DAYS * 24 * 60 * 60 * 1000
}

function isStale(lastEventAt: string | null, connectedAt: string | null, now: Date, staleDays: number): boolean {
  const marker = lastEventAt ?? connectedAt
  if (!marker) return false
  const at = new Date(marker).getTime()
  if (Number.isNaN(at)) return false
  return now.getTime() - at >= staleDays * 24 * 60 * 60 * 1000
}
