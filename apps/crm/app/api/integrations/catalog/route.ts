import { NextRequest, NextResponse } from 'next/server'
import { requireAuthAsync } from '@/lib/middleware/auth-async'
import {
  connectCard,
  disconnectCard,
  listCards,
  requestCard,
  rotateSecret,
  testCard,
  type ActionResult,
} from '@/lib/integrations/service'
import { supabaseIntegrationStore } from '@/lib/integrations/supabase-store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const actor = await sessionActor(request)
  if (actor instanceof NextResponse) return actor
  const store = supabaseIntegrationStore()
  return run(() => listCards(store, actor, originOf(request)))
}

export async function POST(request: NextRequest) {
  const actor = await sessionActor(request)
  if (actor instanceof NextResponse) return actor
  const body = await readBody(request)
  const action = typeof body.action === 'string' ? body.action : 'connect'
  const origin = originOf(request)
  const store = supabaseIntegrationStore()
  if (action === 'disconnect') return run(() => disconnectCard(store, actor, body.key))
  if (action === 'test') return run(() => testCard(store, actor, body.key))
  if (action === 'rotate') return run(() => rotateSecret(store, actor, body.key))
  if (action === 'request') return run(() => requestCard(store, actor, { key: body.key, note: body.note }))
  return run(() => connectCard(store, actor, {
    key: body.key,
    websiteUrl: body.website_url,
    paypal: body.paypal,
    bank_name: body.bank_name,
    account_holder: body.account_holder,
    account_number: body.account_number,
  }, origin))
}

async function sessionActor(request: NextRequest) {
  const auth = await requireAuthAsync(request)
  if (!auth.authorized) return auth.error
  if (!auth.context.companyId) {
    return NextResponse.json({ error: 'No company found for user' }, { status: 404 })
  }
  return { userId: auth.user.id, companyId: auth.context.companyId }
}

async function readBody(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    const body = await request.json()
    return body && typeof body === 'object' ? body as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function originOf(request: NextRequest): string {
  return process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin
}

async function run(work: () => Promise<ActionResult>) {
  try {
    const result = await work()
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    console.error('[integrations] request failed')
    if (message.includes('company_integrations_company_id_key')) {
      return NextResponse.json(
        { error: 'Apply migration 075 before connecting a second integration' },
        { status: 409 },
      )
    }
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
