/**
 * Daily scan of active integrations (07:00 UTC, see vercel.json). Vercel Hobby allows
 * only daily crons; on Pro the schedule can go back to hourly. An owner is mailed at
 * most once a day per integration either way.
 * Writes integration_alerts and emails owners at most once per day per integration.
 * Vercel Cron sends Authorization: Bearer $CRON_SECRET. The route stays closed without it.
 */

import { NextRequest, NextResponse } from 'next/server'
import { authorizeCron } from '@/lib/cron/authorize'
import { scanIntegrationAlerts, type AlertMail } from '@/lib/integrations/alerts'
import { supabaseIntegrationStore } from '@/lib/integrations/supabase-store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function handle(request: NextRequest) {
  const auth = authorizeCron(request.headers.get('authorization'), [
    process.env.CRON_SECRET,
    process.env.CRON_SECRET_TOKEN,
  ])
  if (auth === 'unconfigured') {
    console.error('[integration-alerts] CRON_SECRET is not configured')
    return NextResponse.json({ error: 'Cron endpoint not configured' }, { status: 500 })
  }
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const result = await scanIntegrationAlerts({
      store: supabaseIntegrationStore(),
      now: new Date(),
      send: sendAlertMail,
    })
    return NextResponse.json(result)
  } catch {
    console.error('[integration-alerts] run failed')
    return NextResponse.json({ error: 'Integration alert run failed' }, { status: 500 })
  }
}

async function sendAlertMail(mail: AlertMail) {
  const { sendEmail } = await import('@/lib/email')
  const text = mail.text.replace(/[<>]/g, '')
  await sendEmail({
    to: mail.to.join(','),
    subject: mail.subject,
    text,
    html: `<p>${text.replace(/\n/g, '<br>')}</p>`,
  })
}

export const GET = handle
export const POST = handle
