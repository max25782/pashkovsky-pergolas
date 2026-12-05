import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { readVerifiedMetaBody } from '@/lib/webhooks/meta-signature'
import { companyIdForPage, leadRowForCompany, readMetaLead } from '@/lib/integrations/meta-leads'
import { normalizePhoneIL } from '@/lib/middleware/integration-access'
import { newLeadDefaults } from '@/lib/leads/new-lead-defaults'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * New Meta lead endpoint. The existing /api/webhooks/facebook-leads route
 * is unchanged and still uses FB_LEADS_COMPANY_ID.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const token = process.env.FB_LEADS_VERIFY_TOKEN?.trim()
  if (!token) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 })
  if (params.get('hub.mode') === 'subscribe' && params.get('hub.verify_token') === token && params.get('hub.challenge')) {
    return new Response(params.get('hub.challenge'), { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  return new Response('Forbidden', { status: 403 })
}

export async function POST(request: NextRequest) {
  const secret = process.env.FB_APP_SECRET
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret || !url || !key) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 })

  const verified = await readVerifiedMetaBody(request, secret)
  if (!verified.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: verified.status === 400 ? 400 : 401 })

  const lead = readMetaLead(verified.body)
  if (!lead) return NextResponse.json({ received: true }, { status: 200 })

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: connections, error } = await supabase
    .from('meta_page_connections')
    .select('company_id, page_id, status')
    .eq('page_id', lead.pageId)
    .eq('status', 'active')
  if (error) return NextResponse.json({ received: true }, { status: 200 })

  const companyId = companyIdForPage(connections ?? [], lead.pageId)
  const row = companyId ? leadRowForCompany(companyId, lead) : null
  if (!companyId || !row) return NextResponse.json({ received: true }, { status: 200 })

  const phone = String(row.phone)
  const { data: existing } = await supabase
    .from('leads')
    .select('id')
    .eq('company_id', companyId)
    .eq('phone', normalizePhoneIL(phone))
    .limit(1)
    .maybeSingle()
  if (existing?.id) return NextResponse.json({ received: true, deduped: true }, { status: 200 })

  const defaults = await newLeadDefaults(supabase, companyId)
  await supabase.from('leads').insert({ ...defaults, ...row })
  return NextResponse.json({ received: true }, { status: 200 })
}
