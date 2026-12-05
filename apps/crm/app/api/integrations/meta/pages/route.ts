import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAuthAsync } from '@/lib/middleware/auth-async'
import { decryptConfig } from '@/lib/integrations/secrets'
import { supabaseIntegrationStore } from '@/lib/integrations/supabase-store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const actor = await actorOf(request)
  if (actor instanceof NextResponse) return actor
  const supabase = db()
  if (!supabase) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 })
  const { data, error } = await supabase
    .from('meta_page_connections')
    .select('page_id, page_name, form_ids, status')
    .eq('company_id', actor.companyId)
  if (error) return NextResponse.json({ pages: [] })
  return NextResponse.json({ pages: data ?? [] })
}

export async function POST(request: NextRequest) {
  const actor = await actorOf(request)
  if (actor instanceof NextResponse) return actor
  const body = await request.json().catch(() => null) as { pageId?: unknown; formIds?: unknown } | null
  const pageId = typeof body?.pageId === 'string' ? body.pageId : ''
  const formIds = Array.isArray(body?.formIds) ? body.formIds.filter((item): item is string => typeof item === 'string') : []
  if (!pageId) return NextResponse.json({ error: 'Unknown page' }, { status: 400 })

  const supabase = db()
  if (!supabase) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 })
  const { data: row } = await supabase
    .from('meta_page_connections')
    .select('token_encrypted')
    .eq('company_id', actor.companyId)
    .eq('page_id', pageId)
    .maybeSingle()
  if (!row?.token_encrypted) return NextResponse.json({ error: 'Unknown page' }, { status: 404 })

  let token = ''
  try {
    token = decryptConfig(row.token_encrypted)
  } catch {
    return NextResponse.json({ error: 'Token is unreadable' }, { status: 500 })
  }
  const subscribed = await fetch(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/subscribed_apps?subscribed_fields=leadgen&access_token=${encodeURIComponent(token)}`,
    { method: 'POST' },
  )
  if (!subscribed.ok) return NextResponse.json({ error: 'Could not subscribe the page' }, { status: 502 })

  const { error } = await supabase
    .from('meta_page_connections')
    .update({ form_ids: formIds, status: 'active' })
    .eq('company_id', actor.companyId)
    .eq('page_id', pageId)
  if (error) return NextResponse.json({ error: 'Could not save the page' }, { status: 500 })
  await supabase.from('audit_logs').insert({
    company_id: actor.companyId,
    action: 'integration_connected',
    resource_type: 'meta_page',
    status: 'success',
    metadata: { integration_key: 'meta', page_id: pageId },
  })
  return NextResponse.json({ ok: true })
}

async function actorOf(request: NextRequest) {
  const auth = await requireAuthAsync(request)
  if (!auth.authorized) return auth.error
  if (!auth.context.companyId) return NextResponse.json({ error: 'No company found for user' }, { status: 404 })
  const store = supabaseIntegrationStore()
  const role = await store.role(auth.user.id, auth.context.companyId)
  if (role !== 'owner' && role !== 'admin') return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  const flags = await store.featureFlags(auth.context.companyId)
  if (flags.meta !== true) return NextResponse.json({ error: 'coming_soon' }, { status: 403 })
  return { companyId: auth.context.companyId }
}

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}
