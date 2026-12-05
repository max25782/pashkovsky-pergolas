import { verifySignature } from '@/lib/middleware/integration-access'
import { decryptConfig } from '@/lib/integrations/secrets'

export interface WebhookCandidate {
  id: string
  company_id: string
  status?: string | null
  integration_key?: string | null
  webhook_secret?: string | null
  webhook_secret_encrypted?: string | null
}

/**
 * Recover the HMAC key. Encrypted storage wins. The plaintext column remains
 * the fallback until the seal script has copied the existing site secret.
 */
export function resolveSigningSecret(row: WebhookCandidate): string | null {
  if (row.webhook_secret_encrypted) {
    try {
      return decryptConfig(row.webhook_secret_encrypted)
    } catch {
      return null
    }
  }
  return row.webhook_secret || null
}

export function isWebsiteIntegration(row: WebhookCandidate): boolean {
  return !row.integration_key || row.integration_key === 'website'
}

/**
 * When the request names an integration, only that row is checked.
 * Requests without an id still match the existing website URL, and only
 * against website rows, so one company's secret is not a key for every row
 * of every other connector.
 */
export function matchWebsiteIntegration(input: {
  candidates: WebhookCandidate[]
  body: string
  signature: string
  integrationId: string | null
}): WebhookCandidate | null {
  const pool = input.integrationId
    ? input.candidates.filter((row) => row.id === input.integrationId)
    : input.candidates.filter(isWebsiteIntegration)
  for (const row of pool) {
    if (row.status && row.status !== 'active') continue
    const secret = resolveSigningSecret(row)
    if (!secret) continue
    if (verifySignature(input.body, input.signature, secret)) return row
  }
  return null
}
