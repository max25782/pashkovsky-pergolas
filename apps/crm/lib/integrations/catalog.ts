/**
 * Integration catalog. One source for the CRM cards and the SuperAdmin overview.
 * Live connectors: website webhook, universal webhook, PayPal, and bank transfer.
 * PayPal and bank transfer store payment instructions. They do not mint a webhook secret.
 * Meta and WhatsApp stay coming_soon until the Meta app is approved.
 */

export type IntegrationCategory = 'leads' | 'messaging' | 'calendar' | 'money'
export type ConnectMethod = 'webhook' | 'oauth' | 'api_key' | 'manual'
export type Availability = 'live' | 'beta' | 'coming_soon'
export type CardState = 'disconnected' | 'connected' | 'error' | 'coming_soon' | 'needs_plan'

export interface LocalizedText {
  he: string
  ru: string
  en: string
}

export interface CatalogCard {
  key: string
  title: LocalizedText
  description: LocalizedText
  category: IntegrationCategory
  icon: string
  connectMethod: ConnectMethod
  availability: Availability
  /** Set only when a card is actually limited to one plan. */
  requiredPlan?: string
  /** Shown on cards that cannot ship before a Meta app review. */
  metaAppApproval?: boolean
  /** The platform must approve the app before the connector can be connected. */
  platformApproval?: boolean
  /** Lead source written by the inbound webhook. */
  leadSource?: string
}

export const INTEGRATION_CATALOG: CatalogCard[] = [
  {
    key: 'website',
    category: 'leads',
    icon: 'globe',
    connectMethod: 'webhook',
    availability: 'live',
    leadSource: 'website',
    title: { he: 'אתר (וובהוק)', ru: 'Сайт (вебхук)', en: 'Website (webhook)' },
    description: {
      he: 'קבלת לידים מטופס האתר עם חתימת HMAC.',
      ru: 'Лиды с формы сайта. Подпись HMAC, тот же адрес приёма, что уже работает.',
      en: 'Leads from the site form, HMAC signature, existing receive URL.',
    },
  },
  {
    key: 'meta',
    category: 'leads',
    icon: 'meta',
    connectMethod: 'oauth',
    availability: 'coming_soon',
    metaAppApproval: true,
    platformApproval: true,
    title: { he: 'Meta (Facebook + Instagram)', ru: 'Meta (Facebook и Instagram)', en: 'Meta (Facebook + Instagram)' },
    description: {
      he: 'לידים והחזרת המרות (CAPI). דורש אישור אפליקציית Meta.',
      ru: 'Лиды и обратная передача конверсий (CAPI). Нужно одобрение приложения Meta.',
      en: 'Leads and conversion upload (CAPI). Requires Meta app approval.',
    },
  },
  {
    key: 'google_ads',
    category: 'leads',
    icon: 'google',
    connectMethod: 'oauth',
    availability: 'coming_soon',
    platformApproval: true,
    title: { he: 'Google Ads', ru: 'Google Ads', en: 'Google Ads' },
    description: {
      he: 'ייבוא לידים והמרות מגוגל.',
      ru: 'Лиды и офлайн-конверсии Google Ads.',
      en: 'Google Ads leads and offline conversions.',
    },
  },
  {
    key: 'tiktok_leads',
    category: 'leads',
    icon: 'tiktok',
    connectMethod: 'oauth',
    availability: 'coming_soon',
    title: { he: 'TikTok Lead Gen', ru: 'TikTok Lead Gen', en: 'TikTok Lead Gen' },
    description: {
      he: 'לידים מטפסי TikTok.',
      ru: 'Лиды из форм TikTok.',
      en: 'Leads from TikTok instant forms.',
    },
  },
  {
    key: 'site_forms',
    category: 'leads',
    icon: 'forms',
    connectMethod: 'webhook',
    availability: 'coming_soon',
    title: { he: 'Wix / WordPress / Elementor', ru: 'Wix / WordPress / Elementor', en: 'Wix / WordPress / Elementor' },
    description: {
      he: 'טפסים מוכנים מהאתר.',
      ru: 'Готовые формы сайта.',
      en: 'Ready-made site forms.',
    },
  },
  {
    key: 'universal_webhook',
    category: 'leads',
    icon: 'webhook',
    connectMethod: 'webhook',
    availability: 'live',
    leadSource: 'zapier',
    title: { he: 'וובהוק אוניברסלי (Zapier / Make)', ru: 'Универсальный вебхук (Zapier / Make)', en: 'Universal webhook (Zapier / Make)' },
    description: {
      he: 'כל מערכת ששולחת JSON עם סוד.',
      ru: 'Любая система, которая шлёт JSON и секрет.',
      en: 'Any system that posts JSON with a secret.',
    },
  },
  {
    key: 'whatsapp',
    category: 'messaging',
    icon: 'whatsapp',
    connectMethod: 'api_key',
    availability: 'coming_soon',
    metaAppApproval: true,
    platformApproval: true,
    title: { he: 'WhatsApp (Cloud API)', ru: 'WhatsApp (Cloud API)', en: 'WhatsApp (Cloud API)' },
    description: {
      he: 'הודעות דרך Cloud API. דורש אישור אפליקציית Meta.',
      ru: 'Сообщения через Cloud API. Нужно одобрение приложения Meta.',
      en: 'Messages via Cloud API. Requires Meta app approval.',
    },
  },
  {
    key: 'voicenter',
    category: 'messaging',
    icon: 'phone',
    connectMethod: 'api_key',
    availability: 'coming_soon',
    title: { he: 'טלפוניה (Voicenter)', ru: 'Телефония (Voicenter)', en: 'Phone (Voicenter)' },
    description: {
      he: 'שיחות נכנסות ויוצאות.',
      ru: 'Входящие и исходящие звонки.',
      en: 'Inbound and outbound calls.',
    },
  },
  {
    key: 'email_inbox',
    category: 'messaging',
    icon: 'mail',
    connectMethod: 'oauth',
    availability: 'coming_soon',
    title: { he: 'Gmail / Outlook', ru: 'Gmail / Outlook', en: 'Gmail / Outlook' },
    description: {
      he: 'תיבת דואר של העסק.',
      ru: 'Почтовый ящик компании.',
      en: 'Company mailbox.',
    },
  },
  {
    key: 'telegram_bot',
    category: 'messaging',
    icon: 'telegram',
    connectMethod: 'api_key',
    availability: 'coming_soon',
    title: { he: 'בוט טלגרם לבעלים', ru: 'Telegram-бот владельца', en: 'Owner Telegram bot' },
    description: {
      he: 'התראות לבעלים בטלגרם.',
      ru: 'Уведомления владельцу в Telegram.',
      en: 'Owner notifications in Telegram.',
    },
  },
  {
    key: 'google_calendar',
    category: 'calendar',
    icon: 'calendar',
    connectMethod: 'oauth',
    availability: 'coming_soon',
    platformApproval: true,
    title: { he: 'Google Calendar', ru: 'Google Календарь', en: 'Google Calendar' },
    description: {
      he: 'פגישות ביומן גוגל.',
      ru: 'Встречи в календаре Google.',
      en: 'Meetings on Google Calendar.',
    },
  },
  {
    key: 'google_business',
    category: 'calendar',
    icon: 'reviews',
    connectMethod: 'oauth',
    availability: 'coming_soon',
    platformApproval: true,
    title: { he: 'Google Business Profile', ru: 'Google Business Profile', en: 'Google Business Profile' },
    description: {
      he: 'ביקורות מפרופיל העסק.',
      ru: 'Отзывы из профиля компании.',
      en: 'Reviews from the business profile.',
    },
  },
  {
    key: 'morning',
    category: 'money',
    icon: 'invoice',
    connectMethod: 'api_key',
    availability: 'coming_soon',
    title: { he: 'חשבונית ירוקה (Morning)', ru: 'Хешбонит ярока (Morning)', en: 'Green Invoice (Morning)' },
    description: {
      he: 'הפקת חשבוניות.',
      ru: 'Выставление счетов.',
      en: 'Issue invoices.',
    },
  },
  {
    key: 'icount',
    category: 'money',
    icon: 'invoice',
    connectMethod: 'api_key',
    availability: 'coming_soon',
    title: { he: 'iCount', ru: 'iCount', en: 'iCount' },
    description: {
      he: 'הנהלת חשבונות iCount.',
      ru: 'Бухгалтерия iCount.',
      en: 'iCount accounting.',
    },
  },
  {
    key: 'rivhit',
    category: 'money',
    icon: 'invoice',
    connectMethod: 'api_key',
    availability: 'coming_soon',
    title: { he: 'Rivhit', ru: 'Rivhit', en: 'Rivhit' },
    description: {
      he: 'הנהלת חשבונות Rivhit.',
      ru: 'Бухгалтерия Rivhit.',
      en: 'Rivhit accounting.',
    },
  },
  {
    key: 'bit',
    category: 'money',
    icon: 'payment',
    connectMethod: 'manual',
    availability: 'coming_soon',
    title: { he: 'Bit', ru: 'Bit', en: 'Bit' },
    description: {
      he: 'תשלום ב-Bit.',
      ru: 'Оплата через Bit.',
      en: 'Bit payments.',
    },
  },
  {
    key: 'paybox',
    category: 'money',
    icon: 'payment',
    connectMethod: 'manual',
    availability: 'coming_soon',
    title: { he: 'PayBox', ru: 'PayBox', en: 'PayBox' },
    description: {
      he: 'תשלום ב-PayBox.',
      ru: 'Оплата через PayBox.',
      en: 'PayBox payments.',
    },
  },
  {
    key: 'paypal',
    category: 'money',
    icon: 'payment',
    connectMethod: 'manual',
    availability: 'live',
    title: { he: 'PayPal', ru: 'PayPal', en: 'PayPal' },
    description: {
      he: 'קישור PayPal.Me או כתובת המייל של החשבון.',
      ru: 'Ссылка PayPal.Me или почта счёта.',
      en: 'A PayPal.Me link or the account email.',
    },
  },
  {
    key: 'bank_transfer',
    category: 'money',
    icon: 'payment',
    connectMethod: 'manual',
    availability: 'live',
    title: { he: 'העברה בנקאית', ru: 'Банковский перевод', en: 'Bank transfer' },
    description: {
      he: 'שם הבנק, שם בעל החשבון ומספר חשבון או IBAN.',
      ru: 'Банк, получатель и номер счёта или IBAN.',
      en: 'Bank name, account holder, and account number or IBAN.',
    },
  },
  {
    key: 'payplus',
    category: 'money',
    icon: 'payment',
    connectMethod: 'api_key',
    availability: 'coming_soon',
    title: { he: 'PayPlus', ru: 'PayPlus', en: 'PayPlus' },
    description: {
      he: 'סליקה דרך PayPlus.',
      ru: 'Оплата через PayPlus.',
      en: 'PayPlus checkout.',
    },
  },
  {
    key: 'cardcom',
    category: 'money',
    icon: 'payment',
    connectMethod: 'api_key',
    availability: 'coming_soon',
    title: { he: 'Cardcom', ru: 'Cardcom', en: 'Cardcom' },
    description: {
      he: 'סליקה דרך Cardcom.',
      ru: 'Оплата через Cardcom.',
      en: 'Cardcom checkout.',
    },
  },
  {
    key: 'tranzila',
    category: 'money',
    icon: 'payment',
    connectMethod: 'api_key',
    availability: 'coming_soon',
    title: { he: 'Tranzila', ru: 'Tranzila', en: 'Tranzila' },
    description: {
      he: 'סליקה דרך Tranzila.',
      ru: 'Оплата через Tranzila.',
      en: 'Tranzila checkout.',
    },
  },
  {
    key: 'google_sheets',
    category: 'money',
    icon: 'sheet',
    connectMethod: 'oauth',
    availability: 'coming_soon',
    title: { he: 'Google Sheets', ru: 'Google Sheets', en: 'Google Sheets' },
    description: {
      he: 'ייצוא נתונים לגיליון.',
      ru: 'Выгрузка в таблицу.',
      en: 'Export into a spreadsheet.',
    },
  },
]

const byKey = new Map(INTEGRATION_CATALOG.map((card) => [card.key, card]))

export function catalogCard(key: string): CatalogCard | null {
  return byKey.get(key) ?? null
}

export function cardEnabled(card: CatalogCard, flags: Record<string, boolean>): boolean {
  if (card.availability === 'live') return true
  return flags[card.key] === true
}

export function resolveCardState(input: {
  card: CatalogCard
  planKey: string | null
  enabled?: boolean
  row: { status: string; error_message?: string | null } | null
}): CardState {
  if (input.card.requiredPlan && input.planKey !== input.card.requiredPlan) return 'needs_plan'
  const metaReady = input.card.key === 'meta' && input.enabled === true
  if (input.card.availability !== 'live' && !metaReady) return 'coming_soon'
  if (input.row?.error_message) return 'error'
  if (input.row?.status === 'active') return 'connected'
  return 'disconnected'
}

export function pickCompanyIntegration<T extends { id: string; integration_key?: string | null }>(
  rows: T[],
  integrationId?: string,
): T | null {
  if (integrationId) return rows.find((row) => row.id === integrationId) ?? null
  return rows.find((row) => !row.integration_key || row.integration_key === 'website') ?? rows[0] ?? null
}

/** Legacy rows were created before integration_key existed. They are the website webhook. */
export function matchesCardKey(row: { integration_key?: string | null }, key: string): boolean {
  if (row.integration_key === key) return true
  return !row.integration_key && key === 'website'
}
