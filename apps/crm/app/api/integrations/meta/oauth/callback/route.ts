import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAuthAsync } from '@/lib/middleware/auth-async'
import { readOAuthState } from '@/lib/integrations/meta-oauth'
import { encryptConfig } from '@/lib/integrations/secrets'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin
  const back = `${origin}/app/settings/integrations`
  const auth = await requireAuthAsync(request)
  if (!auth.authorized || !auth.context.companyId) return NextResponse.redirect(`${back}?meta=forbidden`)

  const state = request.nextUrl.searchParams.get('state') ?? ''
  const parsed = readOAuthState(state, Date.now())
  if (!parsed || parsed.companyId !== auth.context.companyId || parsed.userId !== auth.user.id) {
    return NextResponse.redirect(`${back}?meta=forbidden`)
  }
  const code = request.nextUrl.searchParams.get('code')
  if (!code || !process.env.FB_APP_ID || !process.env.FB_APP_SECRET) {
    return NextResponse.redirect(`${back}?meta=error`)
  }

  const redirectUri = `${origin}/api/integrations/meta/oauth/callback`
  const tokenUrl = new URL('https://graph.facebook.com/v21.0/oauth/access_token')
  tokenUrl.searchParams.set('client_id', process.env.FB_APP_ID)
  tokenUrl.searchParams.set('client_secret', process.env.FB_APP_SECRET)
  tokenUrl.searchParams.set('redirect_uri', redirectUri)
  tokenUrl.searchParams.set('code', code)
  const tokenResponse = await fetch(tokenUrl)
  const tokenJson = await tokenResponse.json().catch(() => null) as { access_token?: unknown } | null
  const userToken = typeof tokenJson?.access_token === 'string' ? tokenJson.access_token : ''
  if (!userToken) return NextResponse.redirect(`${back}?meta=error`)

  const pagesResponse = await fetch(`https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token&access_token=${encodeURIComponent(userToken)}`)
  const pagesJson = await pagesResponse.json().catch(() => null) as { data?: Array<{ id?: unknown; name?: unknown; access_token?: unknown }> } | null
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return NextResponse.redirect(`${back}?meta=error`)
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

  for (const page of pagesJson?.data ?? []) {
    if (typeof page.id !== 'string' || typeof page.access_token !== 'string') continue
    const { data: existing } = await supabase.from('meta_page_connections').select('company_id').eq('page_id', page.id).maybeSingle()
    if (existing && existing.company_id !== auth.context.companyId) continue
    let sealed: { ciphertext: string; keyVersion: number }
    try {
      sealed = encryptConfig(page.access_token)
    } catch {
      return NextResponse.redirect(`${back}?meta=error`)
    }
    await supabase.from('meta_page_connections').upsert(
      {
        company_id: auth.context.companyId,
        page_id: page.id,
        page_name: typeof page.name === 'string' ? page.name : null,
        token_encrypted: sealed.ciphertext,
        key_version: sealed.keyVersion,
        status: 'pending',
      },
      { onConflict: 'page_id' },
    )
  }
  return NextResponse.redirect(`${back}?meta=pages`)
}
