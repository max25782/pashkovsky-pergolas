import { NextRequest, NextResponse } from 'next/server'
import { requireAuthAsync } from '@/lib/middleware/auth-async'
import { metaConfigured, signOAuthState } from '@/lib/integrations/meta-oauth'
import { supabaseIntegrationStore } from '@/lib/integrations/supabase-store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = await requireAuthAsync(request)
  if (!auth.authorized) return auth.error
  if (!auth.context.companyId) return NextResponse.json({ error: 'No company found for user' }, { status: 404 })
  const store = supabaseIntegrationStore()
  const role = await store.role(auth.user.id, auth.context.companyId)
  if (role !== 'owner' && role !== 'admin') return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  const flags = await store.featureFlags(auth.context.companyId)
  if (flags.meta !== true) return NextResponse.json({ error: 'coming_soon' }, { status: 403 })
  if (!metaConfigured()) return NextResponse.json({ error: 'Meta app is not configured' }, { status: 503 })

  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin
  const state = signOAuthState({ userId: auth.user.id, companyId: auth.context.companyId, now: Date.now() })
  const url = new URL('https://www.facebook.com/v21.0/dialog/oauth')
  url.searchParams.set('client_id', process.env.FB_APP_ID!)
  url.searchParams.set('redirect_uri', `${origin}/api/integrations/meta/oauth/callback`)
  url.searchParams.set('scope', 'pages_show_list,leads_retrieval,pages_manage_metadata')
  url.searchParams.set('state', state)
  return NextResponse.redirect(url)
}
