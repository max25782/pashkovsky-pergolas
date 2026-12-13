/**
 * One place that builds the Gemini generateContent URL.
 *
 * GEMINI_PROVIDER=ai_studio (default) -> generativelanguage.googleapis.com, AI Studio key (AIza...)
 * GEMINI_PROVIDER=vertex              -> Vertex AI express mode, API key from Google Cloud Credentials.
 *                                        Global endpoint, no project id or region.
 *
 * Both take the same request body, so callers only change the URL. The key is
 * still read from GEMINI_API_KEY. Never log the returned URL: it carries the key.
 *
 * Vertex express keys start with "AQ." and Google rejects them on the AI Studio
 * host ("requests to this API are blocked"). When GEMINI_PROVIDER is not set,
 * the key prefix decides, so a missing env var cannot send a Vertex key to the
 * wrong endpoint. An explicit GEMINI_PROVIDER always wins.
 */

export type GeminiProvider = 'ai_studio' | 'vertex'

const VERTEX_EXPRESS_KEY_PREFIX = 'AQ.'

export function geminiProvider(apiKey?: string): GeminiProvider {
  const raw = process.env.GEMINI_PROVIDER?.trim().toLowerCase()
  if (raw === 'vertex') return 'vertex'
  if (raw === 'ai_studio') return 'ai_studio'
  return apiKey?.startsWith(VERTEX_EXPRESS_KEY_PREFIX) ? 'vertex' : 'ai_studio'
}

export function geminiGenerateUrl(model: string, apiKey: string): string {
  const key = encodeURIComponent(apiKey)
  if (geminiProvider(apiKey) === 'vertex') {
    return `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${key}`
  }
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`
}
