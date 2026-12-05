import crypto from 'crypto'

const SECRET_FIELD = /secret|token|password|authorization|api_key|config_encrypted/i

/** AES-256-GCM. The key is INTEGRATIONS_ENCRYPTION_KEY (base64, 32 bytes). */
export function encryptConfig(plaintext: string, keyVersion = 1): { ciphertext: string; keyVersion: number } {
  const key = encryptionKey()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return {
    ciphertext: Buffer.concat([iv, tag, encrypted]).toString('base64'),
    keyVersion,
  }
}

export function decryptConfig(ciphertext: string): string {
  const key = encryptionKey()
  const packed = Buffer.from(ciphertext, 'base64')
  if (packed.length < 12 + 16) throw new Error('Invalid encrypted config')
  const iv = packed.subarray(0, 12)
  const tag = packed.subarray(12, 28)
  const data = packed.subarray(28)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}

export function generateWebhookSecret(): string {
  return crypto.randomBytes(32).toString('hex')
}

export function hashWebhookSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex')
}

/** Compare a stored SHA-256 hex digest with the hash of the presented secret. */
export function hashesMatch(storedHex: string, presentedSecret: string): boolean {
  return secretsMatch(storedHex, hashWebhookSecret(presentedSecret))
}

export interface StoredWebhookSecret {
  webhook_secret: string | null
  webhook_secret_hash: string
  webhook_secret_encrypted: string | null
  secret_key_version: number | null
}

/**
 * Website HMAC needs the original secret, so it is stored encrypted.
 * The inbound route stores only the hash. If the encryption key is not set yet,
 * the website secret stays in webhook_secret so the existing site keeps verifying.
 */
export function storeWebhookSecret(kind: 'hmac' | 'inbound', secret: string): StoredWebhookSecret {
  const webhook_secret_hash = hashWebhookSecret(secret)
  if (kind === 'inbound') {
    return {
      webhook_secret: null,
      webhook_secret_hash,
      webhook_secret_encrypted: null,
      secret_key_version: null,
    }
  }
  try {
    const encrypted = encryptConfig(secret)
    return {
      webhook_secret: null,
      webhook_secret_hash,
      webhook_secret_encrypted: encrypted.ciphertext,
      secret_key_version: encrypted.keyVersion,
    }
  } catch {
    return {
      webhook_secret: secret,
      webhook_secret_hash,
      webhook_secret_encrypted: null,
      secret_key_version: null,
    }
  }
}

export function secretsMatch(left: string, right: string): boolean {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  if (a.length === 0 || a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

/** Drop anything that could be a credential before it is stored or returned. */
export function safeEventPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(payload)) {
    if (SECRET_FIELD.test(key)) continue
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null) {
      out[key] = value
    }
  }
  return out
}

export function redactIntegration<T extends Record<string, unknown>>(row: T): Record<string, unknown> {
  let hasSecret = false
  const copy: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    if (SECRET_FIELD.test(key)) {
      if (typeof value === 'string' && value.length > 0) hasSecret = true
      continue
    }
    copy[key] = value
  }
  copy.has_secret = hasSecret
  return copy
}

function encryptionKey(): Buffer {
  const raw = process.env.INTEGRATIONS_ENCRYPTION_KEY
  if (!raw) throw new Error('INTEGRATIONS_ENCRYPTION_KEY is not set')
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) throw new Error('INTEGRATIONS_ENCRYPTION_KEY must be 32 bytes in base64')
  return key
}
