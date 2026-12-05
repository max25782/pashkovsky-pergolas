'use client'

import { useEffect, useState } from 'react'
import { useLocale } from 'next-intl'
import { authFetch } from '@/lib/api/auth-fetch'
import type { CardState } from '@/lib/integrations/catalog'

interface Text {
  he: string
  ru: string
  en: string
  sr?: string
}

interface Card {
  key: string
  category: 'leads' | 'messaging' | 'calendar' | 'money'
  title: Text
  description: Text
  connectMethod: string
  availability: string
  metaAppApproval: boolean
  state: CardState
  status: string | null
  errorMessage: string | null
  lastEventAt: string | null
  webhookUrl: string | null
  requiredPlan: string | null
  warnings?: Array<{ kind: string; tone: 'info' | 'warning' }>
  paymentDetails?: Record<string, string> | null
}

const CATEGORIES: Array<{ id: Card['category']; title: Text }> = [
  { id: 'leads', title: { he: 'לידים ופרסום', ru: 'Лиды и реклама', en: 'Leads and ads' } },
  { id: 'messaging', title: { he: 'תקשורת', ru: 'Общение', en: 'Messaging' } },
  { id: 'calendar', title: { he: 'יומן ומוניטין', ru: 'Календарь и репутация', en: 'Calendar and reputation' } },
  { id: 'money', title: { he: 'כסף', ru: 'Деньги', en: 'Money' } },
]

const LABELS = {
  title: { he: 'אינטגרציות', ru: 'Интеграции', en: 'Integrations' },
  connect: { he: 'חיבור', ru: 'Подключить', en: 'Connect' },
  disconnect: { he: 'ניתוק', ru: 'Отключить', en: 'Disconnect' },
  test: { he: 'בדיקה', ru: 'Проверить', en: 'Test' },
  rotate: { he: 'הנפקת סוד חדש', ru: 'Перевыпустить секрет', en: 'Reissue secret' },
  request: { he: 'בקשת חיבור', ru: 'Запросить подключение', en: 'Request connection' },
  soon: { he: 'בקרוב', ru: 'Скоро', en: 'Coming soon' },
  connected: { he: 'מחובר', ru: 'Подключено', en: 'Connected' },
  disconnected: { he: 'לא מחובר', ru: 'Не подключено', en: 'Not connected' },
  error: { he: 'שגיאה', ru: 'Ошибка', en: 'Error' },
  needsPlan: { he: 'נדרש מסלול אחר', ru: 'Нужен другой тариф', en: 'Another plan is required' },
  lastEvent: { he: 'אירוע אחרון', ru: 'Последнее событие', en: 'Last event' },
  secretOnce: { he: 'הסוד מוצג פעם אחת. שמרו אותו עכשיו.', ru: 'Секрет показывается один раз. Сохраните его сейчас.', en: 'This secret is shown once. Save it now.', sr: 'Tajna se prikazuje samo jednom. Sačuvajte je sada.' },
  rotateWarning: { he: 'האתר יפסיק לשלוח פניות עד שתעדכנו את הסוד באתר.', ru: 'Сайт перестанет отправлять заявки, пока вы не обновите секрет на сайте.', en: 'The site will stop sending leads until you update the secret on the site.', sr: 'Sajt će prestati da šalje zahteve dok ne ažurirate tajnu na sajtu.' },
  platformReview: { he: 'נדרש אישור האפליקציה אצל הפלטפורמה. יהיה זמין אחרי הבדיקה.', ru: 'Нужно одобрение приложения у платформы. Будет доступно после проверки.', en: 'The platform must approve the app. Available after review.', sr: 'Potrebno je odobrenje aplikacije na platformi. Dostupno nakon provere.' },
  invalidSignature: { he: 'הסוד שנשלח אינו תואם. עדכנו את הסוד באתר ובדקו שוב.', ru: 'Секрет не совпадает. Обновите секрет на сайте и проверьте снова.', en: 'The secret does not match. Update it on the site and test again.', sr: 'Tajna se ne poklapa. Ažurirajte je na sajtu i proverite ponovo.' },
  noEvents: { he: 'אין אירועים זמן רב. ודאו שהטופס באתר עדיין שולח לכתובת הנכונה.', ru: 'Давно нет событий. Проверьте, что форма на сайте всё ещё шлёт на этот адрес.', en: 'No events for a while. Check that the site form still posts to this address.', sr: 'Nema događaja duže vreme. Proverite da forma i dalje šalje na ovu adresu.' },
  tokenExpired: { he: 'הטוקן פג או עומד לפוג. חברו את החשבון מחדש.', ru: 'Токен истёк или скоро истечёт. Подключите аккаунт снова.', en: 'The token expired or is about to expire. Connect the account again.', sr: 'Token je istekao ili uskoro ističe. Povežite nalog ponovo.' },
  planNeeded: { he: 'נדרש מסלול', ru: 'Нужен тариф', en: 'Plan required', sr: 'Potreban plan' },
  close: { he: 'סגור', ru: 'Закрыть', en: 'Close', sr: 'Zatvori' },
  paypal: { he: 'קישור PayPal.Me או אימייל', ru: 'Ссылка PayPal.Me или почта', en: 'PayPal.Me link or email', sr: 'PayPal.Me link ili email' },
  bankName: { he: 'שם הבנק', ru: 'Банк', en: 'Bank name', sr: 'Naziv banke' },
  accountHolder: { he: 'שם בעל החשבון', ru: 'Получатель', en: 'Account holder', sr: 'Vlasnik računa' },
  accountNumber: { he: 'מספר חשבון או IBAN', ru: 'Счёт или IBAN', en: 'Account number or IBAN', sr: 'Broj računa ili IBAN' },
  saveDetails: { he: 'שמירת פרטים', ru: 'Сохранить реквизиты', en: 'Save details', sr: 'Sačuvaj podatke' },
}

function pick(text: Text, locale: string): string {
  if (locale.startsWith('ru')) return text.ru
  if (locale.startsWith('sr')) return text.sr ?? text.en
  if (locale.startsWith('en')) return text.en
  return text.he
}

export function IntegrationCatalog() {
  const locale = useLocale()
  const [cards, setCards] = useState<Card[]>([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState<string | null>(null)
  const [secretOnce, setSecretOnce] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    try {
      const response = await authFetch('/api/integrations/catalog')
      const data = await response.json()
      setCards(Array.isArray(data.cards) ? data.cards : [])
      if (!response.ok) setMessage(data.error ?? 'Failed to load')
    } catch {
      setMessage('Failed to load')
    } finally {
      setLoading(false)
    }
  }

  async function run(key: string, action: string, details?: Record<string, string>) {
    if (action === 'rotate' && !window.confirm(pick(LABELS.rotateWarning, locale))) return
    setBusyKey(key)
    setMessage(null)
    try {
      const response = await authFetch('/api/integrations/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, action, ...details }),
      })
      const data = await response.json()
      if (!response.ok) {
        setMessage(typeof data.error === 'string' ? data.error : 'Request failed')
        return
      }
      if (data.oauth === true && typeof data.start === 'string') {
        window.location.href = data.start
        return
      }
      if (typeof data.secretOnce === 'string' && data.secretOnce) setSecretOnce(data.secretOnce)
      if (data.alreadyRequested) setMessage(pick({ he: 'הבקשה כבר נשמרה', ru: 'Запрос уже сохранён', en: 'Request already saved' }, locale))
      await load()
    } catch {
      setMessage('Request failed')
    } finally {
      setBusyKey(null)
    }
  }

  if (loading) return <p className="text-neutral-500 dark:text-white/60">…</p>

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold">{pick(LABELS.title, locale)}</h1>
      </div>
      {message && <p className="text-sm text-amber-700 dark:text-amber-300">{message}</p>}
      {secretOnce && (
        <div className="rounded-xl border border-amber-400 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
          <p className="mb-2 text-sm">{pick(LABELS.secretOnce, locale)}</p>
          <p className="break-all font-mono text-sm">{secretOnce}</p>
          <button type="button" className="mt-3 text-sm underline" onClick={() => setSecretOnce(null)}>
            {pick(LABELS.close, locale)}
          </button>
        </div>
      )}
      {CATEGORIES.map((category) => (
        <section key={category.id} className="space-y-3">
          <h2 className="text-xl font-semibold">{pick(category.title, locale)}</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {cards.filter((card) => card.category === category.id).map((card) => (
              <article key={card.key} className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-white/10 dark:bg-white/5">
                <div className="mb-2 flex items-start justify-between gap-3">
                  <h3 className="font-semibold">{pick(card.title, locale)}</h3>
                  <span className="text-xs text-neutral-500">{stateLabel(card.state, locale)}</span>
                </div>
                <p className="mb-3 text-sm text-neutral-600 dark:text-white/70">{pick(card.description, locale)}</p>
                {(card.warnings ?? []).map((warning) => (
                  <p key={warning.kind} className={warning.tone === 'warning' ? 'mb-2 rounded bg-amber-50 px-2 py-1 text-sm text-amber-900' : 'mb-2 text-xs text-amber-700 dark:text-amber-300'}>
                    {pick(warningText(warning.kind), locale)}
                    {warning.kind === 'needs_plan' && card.requiredPlan ? `: ${card.requiredPlan}` : ''}
                  </p>
                ))}
                {card.connectMethod === 'webhook' && card.state === 'connected' && (
                  <p className="mb-2 text-xs text-neutral-500">{pick(LABELS.secretOnce, locale)}</p>
                )}
                {card.state === 'connected' && card.connectMethod === 'webhook' && (
                  <p className="mb-2 text-xs text-neutral-500">
                    {pick(LABELS.lastEvent, locale)}: {card.lastEventAt ? new Date(card.lastEventAt).toLocaleString() : '—'}
                  </p>
                )}
                {card.webhookUrl && <p className="mb-2 break-all font-mono text-xs">{card.webhookUrl}</p>}
                {(card.key === 'paypal' || card.key === 'bank_transfer') && card.state !== 'coming_soon' && card.state !== 'needs_plan' && (
                  <PaymentFields
                    key={`${card.key}-${card.state}-${card.paymentDetails?.paypal ?? ''}-${card.paymentDetails?.account_number ?? ''}`}
                    card={card}
                    locale={locale}
                    busy={busyKey === card.key}
                    onSave={(details) => run(card.key, 'connect', details)}
                  />
                )}
                <div className="flex flex-wrap gap-2">
                  {card.state === 'disconnected' && card.connectMethod !== 'manual' && (
                    <button type="button" disabled={busyKey === card.key} onClick={() => run(card.key, 'connect')} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50">
                      {pick(LABELS.connect, locale)}
                    </button>
                  )}
                  {card.state === 'connected' && (
                    <>
                      {card.connectMethod === 'webhook' && (
                        <button type="button" disabled={busyKey === card.key} onClick={() => run(card.key, 'test')} className="rounded bg-emerald-600 px-3 py-1.5 text-sm text-white disabled:opacity-50">
                          {pick(LABELS.test, locale)}
                        </button>
                      )}
                      <button type="button" disabled={busyKey === card.key} onClick={() => run(card.key, 'disconnect')} className="rounded bg-neutral-700 px-3 py-1.5 text-sm text-white disabled:opacity-50">
                        {pick(LABELS.disconnect, locale)}
                      </button>
                      {card.connectMethod === 'webhook' && (
                        <button type="button" disabled={busyKey === card.key} onClick={() => run(card.key, 'rotate')} className="rounded border px-3 py-1.5 text-sm disabled:opacity-50" title={pick(LABELS.rotateWarning, locale)}>
                          {pick(LABELS.rotate, locale)}
                        </button>
                      )}
                    </>
                  )}
                  {card.state === 'coming_soon' && (
                    <button type="button" disabled={busyKey === card.key} onClick={() => run(card.key, 'request')} className="rounded border px-3 py-1.5 text-sm disabled:opacity-50">
                      {pick(LABELS.request, locale)}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function PaymentFields({
  card,
  locale,
  busy,
  onSave,
}: {
  card: Card
  locale: string
  busy: boolean
  onSave: (details: Record<string, string>) => void
}) {
  const saved = card.paymentDetails ?? {}
  const [paypal, setPaypal] = useState(saved.paypal ?? '')
  const [bankName, setBankName] = useState(saved.bank_name ?? '')
  const [holder, setHolder] = useState(saved.account_holder ?? '')
  const [account, setAccount] = useState(saved.account_number ?? '')
  const field = 'mb-2 w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-left text-sm text-neutral-900'
  const label = pick(card.state === 'connected' ? LABELS.saveDetails : LABELS.connect, locale)
  if (card.key === 'paypal') {
    return (
      <form className="mb-3" onSubmit={(event) => { event.preventDefault(); onSave({ paypal }) }}>
        <input className={field} dir="ltr" value={paypal} onChange={(event) => setPaypal(event.target.value)} placeholder={pick(LABELS.paypal, locale)} autoComplete="off" />
        <button type="submit" disabled={busy} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50">{label}</button>
      </form>
    )
  }
  return (
    <form
      className="mb-3"
      onSubmit={(event) => {
        event.preventDefault()
        onSave({ bank_name: bankName, account_holder: holder, account_number: account })
      }}
    >
      <input className={field} value={bankName} onChange={(event) => setBankName(event.target.value)} placeholder={pick(LABELS.bankName, locale)} autoComplete="off" />
      <input className={field} value={holder} onChange={(event) => setHolder(event.target.value)} placeholder={pick(LABELS.accountHolder, locale)} autoComplete="off" />
      <input className={field} dir="ltr" value={account} onChange={(event) => setAccount(event.target.value)} placeholder={pick(LABELS.accountNumber, locale)} autoComplete="off" />
      <button type="submit" disabled={busy} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50">{label}</button>
    </form>
  )
}

function warningText(kind: string): Text {
  if (kind === 'platform_review') return LABELS.platformReview
  if (kind === 'invalid_signature') return LABELS.invalidSignature
  if (kind === 'no_events') return LABELS.noEvents
  if (kind === 'token_expired') return LABELS.tokenExpired
  if (kind === 'needs_plan') return LABELS.planNeeded
  return LABELS.error
}

function stateLabel(state: CardState, locale: string): string {
  if (state === 'connected') return pick(LABELS.connected, locale)
  if (state === 'error') return pick(LABELS.error, locale)
  if (state === 'coming_soon') return pick(LABELS.soon, locale)
  if (state === 'needs_plan') return pick(LABELS.needsPlan, locale)
  return pick(LABELS.disconnected, locale)
}
