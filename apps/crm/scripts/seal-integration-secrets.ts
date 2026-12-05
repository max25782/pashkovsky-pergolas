/**
 * One-time seal of existing webhook secrets.
 * Do not run until migration 077 is applied and the server can decrypt
 * webhook_secret_encrypted. This file does not print secret values.
 *
 *   INTEGRATIONS_ENCRYPTION_KEY=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *     npx tsx scripts/seal-integration-secrets.ts
 */

import { createClient } from '@supabase/supabase-js'
import { storeWebhookSecret } from '../lib/integrations/secrets'

async function main() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey || !process.env.INTEGRATIONS_ENCRYPTION_KEY) {
    console.error('Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or INTEGRATIONS_ENCRYPTION_KEY')
    process.exit(1)
  }

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await db
    .from('company_integrations')
    .select('id, integration_key, webhook_secret, webhook_secret_encrypted, webhook_secret_hash')
  if (error) {
    console.error('Could not read integrations')
    process.exit(1)
  }

  let sealed = 0
  for (const row of data ?? []) {
    if (typeof row.webhook_secret !== 'string' || row.webhook_secret.length === 0) continue
    if (row.webhook_secret_encrypted || row.webhook_secret_hash) continue
    const kind = !row.integration_key || row.integration_key === 'website' ? 'hmac' : 'inbound'
    const stored = storeWebhookSecret(kind, row.webhook_secret)
    if (kind === 'hmac' && !stored.webhook_secret_encrypted) {
      console.error('Encryption key was rejected; plaintext left in place for', row.id)
      continue
    }
    const { error: updateError } = await db
      .from('company_integrations')
      .update({
        webhook_secret: null,
        webhook_secret_hash: stored.webhook_secret_hash,
        webhook_secret_encrypted: stored.webhook_secret_encrypted,
        secret_key_version: stored.secret_key_version,
      })
      .eq('id', row.id)
    if (updateError) {
      console.error('Update failed for', row.id)
      continue
    }
    sealed += 1
  }
  console.log('Sealed rows:', sealed)
}

main().catch(() => {
  console.error('Seal failed')
  process.exit(1)
})
