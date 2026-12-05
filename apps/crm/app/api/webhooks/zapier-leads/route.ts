/**
 * Zapier Leads Webhook
 * POST /api/webhooks/zapier-leads
 *
 * Accepts leads from Zapier (Facebook Lead Ads → Webhooks by Zapier).
 * Auth: x-zapier-secret header must match ZAPIER_LEADS_SECRET
 *
 * Zap setup: Facebook Lead Ads (New Lead) → Webhooks by Zapier (POST)
 * URL: https://crm.pashkovsky-group.com/api/webhooks/zapier-leads
 * Payload Type: JSON
 * Headers: x-zapier-secret = <ZAPIER_LEADS_SECRET> (or Authorization: Bearer <same>)
 *
 * Map fields: full_name or first_name → name, phone_number or phone → phone, email → email
 */

import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { normalizePhoneIL } from '@/lib/middleware/integration-access'
import { newLeadDefaults } from '@/lib/leads/new-lead-defaults'
import { sendWhatsAppTemplate } from '@/lib/whatsapp-send'

const SECRET_RAW = process.env.ZAPIER_LEADS_SECRET
const SECRET = SECRET_RAW?.trim() || undefined
const COMPANY_ID = process.env.FB_LEADS_COMPANY_ID || process.env.DEFAULT_COMPANY_ID

const supabase =
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY,
        { auth: { autoRefreshToken: false, persistSession: false } }
      )
    : null

/** Constant-time comparison so the shared secret cannot be recovered byte by byte. */
function timingSafeEqualStr(provided: string | null, expected: string): boolean {
  if (!provided) return false
  const a = Buffer.from(provided, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/** Zapier "Custom Request Headers" must send one of these. */
function getProvidedWebhookSecret(req: NextRequest): string | null {
  const fromHeader = req.headers.get('x-zapier-secret')?.trim()
  if (fromHeader) return fromHeader
  const auth = req.headers.get('authorization')
  if (auth?.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim()
    if (token) return token
  }
  return null
}

function getString(obj: unknown, ...keys: string[]): string | null {
  if (obj === null || typeof obj !== 'object') return null
  const o = obj as Record<string, unknown>
  for (const k of keys) {
    const v = o[k]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return null
}

export async function POST(req: NextRequest) {
  if (!supabase || !COMPANY_ID) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 500 })
  }

  // The secret is mandatory. It used to be optional, which meant an unset
  // ZAPIER_LEADS_SECRET silently turned this endpoint into an open lead writer.
  if (!SECRET) {
    console.error('[Zapier Leads] ZAPIER_LEADS_SECRET not configured')
    return NextResponse.json({ error: 'Server not configured' }, { status: 500 })
  }

  if (!timingSafeEqualStr(getProvidedWebhookSecret(req), SECRET)) {
    return NextResponse.json(
      {
        error: 'Unauthorized',
        hint:
          'Send header x-zapier-secret matching ZAPIER_LEADS_SECRET, or Authorization: Bearer <same secret>. No extra spaces.',
      },
      { status: 401 },
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const name =
    getString(body, 'full_name', 'ful_name', 'fullName', 'first_name', 'name', 'Full Name', 'First Name') ||
    'Unknown'
  const phoneRaw =
    getString(body, 'phone_number', 'phone', 'Phone Number', 'Phone', 'מספר טלפון') || ''
  const phone = normalizePhoneIL(phoneRaw)
  const email = getString(body, 'email', 'Email', 'אימייל')
  const city = getString(body, 'city', 'City', 'עיר')
  const sourceRaw = getString(body, 'source', 'Source')
  const source = sourceRaw ? sourceRaw.toLowerCase() : 'facebook'

  if (!phone || phone.replace(/\D/g, '').length < 9) {
    return NextResponse.json(
      { error: 'Valid phone required (min 9 digits)', received: body },
      { status: 400 }
    )
  }

  const obj = body as Record<string, unknown>
  const extraFields: string[] = []
  const skipKeys = new Set([
    'full_name',
    'ful_name',
    'fullName',
    'first_name',
    'name',
    'phone_number',
    'phone',
    'email',
    'Full Name',
    'First Name',
    'Phone Number',
    'Phone',
    'Email',
    'city',
    'City',
    'עיר',
    'source',
    'Source',
    'created_time',
    'id',
    'leadgen_id',
  ])
  for (const [k, v] of Object.entries(obj)) {
    if (skipKeys.has(k)) continue
    if (v != null && String(v).trim()) {
      extraFields.push(`${k}: ${String(v)}`)
    }
  }
  const message = extraFields.length > 0 ? extraFields.join('; ') : null

  const { data: existing } = await supabase
    .from('leads')
    .select('id')
    .eq('company_id', COMPANY_ID)
    .eq('phone', phone)
    .limit(1)

  if (existing && existing.length > 0) {
    return NextResponse.json({ success: true, duplicate: true }, { status: 200 })
  }

  const {
    peekInboundLeadLimit,
    mergeOverLimitMetadata,
    recordInboundLeadOverLimit,
  } = await import('@/lib/subscription/inbound-lead-over-limit')
  const inboundLimit = await peekInboundLeadLimit(COMPANY_ID, supabase)
  const metadata = mergeOverLimitMetadata(
    { zapier: true },
    inboundLimit.overLimit,
    inboundLimit.check,
  )
  const defaults = await newLeadDefaults(supabase, COMPANY_ID)
  const { data: inserted, error } = await supabase
    .from('leads')
    .insert({
      company_id: COMPANY_ID,
      name,
      phone,
      email: email || null,
      city: city || null,
      message,
      source,
      status: 'waiting',
      google_conv_sent: false,
      metadata,
      ...defaults,
    })
    .select('id')
    .single()

  if (error) {
    console.error('[Zapier Leads] Insert error:', error)
    return NextResponse.json(
      { error: 'Failed to save lead', code: error.code },
      { status: 500 }
    )
  }

  if (inboundLimit.overLimit) {
    void recordInboundLeadOverLimit({
      supabase,
      companyId: COMPANY_ID,
      leadId: inserted?.id ?? null,
      source,
      check: inboundLimit.check,
    })
  }

  const templateName = process.env.WHATSAPP_TEMPLATE_NAME || 'hi'
  if (process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
    sendWhatsAppTemplate(phone, templateName, [name])
      .then((r) => {
        if (!r.ok) console.warn('[Zapier Leads] WhatsApp send failed:', r.error)
      })
      .catch((e) => console.warn('[Zapier Leads] WhatsApp send error:', e))
  }

  return NextResponse.json({ success: true }, { status: 201 })
}

export async function GET() {
  return NextResponse.json({
    service: 'zapier-leads',
    status: 'ok',
    hint: 'POST JSON with name, phone, email. Auth: x-zapier-secret or Authorization: Bearer (see ZAPIER_LEADS_SETUP.md)',
  })
}
