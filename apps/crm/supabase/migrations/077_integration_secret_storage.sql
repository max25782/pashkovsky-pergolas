-- Not applied. Run after 076.
--
-- 075 already limits company_integrations SELECT/INSERT/UPDATE/DELETE to
-- owner and admin. This file stops those roles from reading the secret
-- columns and adds the columns the server uses instead:
--   webhook_secret_encrypted  AES-GCM ciphertext for the website HMAC key
--   webhook_secret_hash       SHA-256 of the inbound webhook secret
--   secret_key_version        which INTEGRATIONS_ENCRYPTION_KEY sealed it
--
-- SQL cannot seal existing rows: the key stays in the server environment
-- and must not be pasted here. After this file, run
-- apps/crm/scripts/seal-integration-secrets.ts once. Until that script
-- clears webhook_secret, the old HMAC URL keeps using the plaintext column.

ALTER TABLE public.company_integrations
  ADD COLUMN IF NOT EXISTS webhook_secret_encrypted text,
  ADD COLUMN IF NOT EXISTS webhook_secret_hash text,
  ADD COLUMN IF NOT EXISTS secret_key_version integer;

COMMENT ON COLUMN public.company_integrations.webhook_secret_encrypted IS
  'AES-GCM website HMAC key. Service role only.';
COMMENT ON COLUMN public.company_integrations.webhook_secret_hash IS
  'SHA-256 hex of the inbound webhook secret. Service role only.';

REVOKE SELECT (webhook_secret, config_encrypted, webhook_secret_encrypted, webhook_secret_hash)
  ON public.company_integrations
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE VIEW public.company_integrations_client
WITH (security_invoker = true) AS
SELECT
  id,
  company_id,
  integration_key,
  type,
  status,
  website_url,
  last_event_at,
  created_by,
  error_message,
  created_at,
  updated_at
FROM public.company_integrations;

REVOKE ALL ON public.company_integrations_client FROM PUBLIC, anon;
GRANT SELECT ON public.company_integrations_client TO authenticated;

COMMENT ON VIEW public.company_integrations_client IS
  'Company integrations without webhook secrets or encrypted config. RLS of the base table still applies.';
