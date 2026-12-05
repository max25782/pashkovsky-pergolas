-- Not applied. Run in the Supabase SQL editor after 074.
--
-- Existing company_integrations rows are the website webhook (one per company).
-- This file lets a company have one row per catalog key, stores encrypted
-- API credentials separately from webhook_secret, and records "request access"
-- clicks. Reading the table is limited to owner and admin below.
-- 077 moves webhook_secret into an encrypted column and hides it from
-- client roles. Apply 075 before 076 and 077.

ALTER TABLE public.company_integrations
  ADD COLUMN IF NOT EXISTS integration_key text,
  ADD COLUMN IF NOT EXISTS config_encrypted text,
  ADD COLUMN IF NOT EXISTS key_version integer,
  ADD COLUMN IF NOT EXISTS created_by uuid,
  ADD COLUMN IF NOT EXISTS error_message text;

UPDATE public.company_integrations
SET integration_key = 'website'
WHERE integration_key IS NULL;

ALTER TABLE public.company_integrations
  ALTER COLUMN integration_key SET NOT NULL;

ALTER TABLE public.company_integrations
  ALTER COLUMN webhook_secret DROP NOT NULL;

ALTER TABLE public.company_integrations
  DROP CONSTRAINT IF EXISTS company_integrations_company_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS company_integrations_company_id_integration_key_key
  ON public.company_integrations (company_id, integration_key);

CREATE TABLE IF NOT EXISTS public.integration_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  integration_key text NOT NULL,
  user_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT integration_requests_company_key_key UNIQUE (company_id, integration_key)
);

CREATE INDEX IF NOT EXISTS idx_integration_requests_key
  ON public.integration_requests (integration_key);

ALTER TABLE public.integration_requests ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_company_owner_or_admin(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.company_members m
    WHERE m.user_id = auth.uid()
      AND m.company_id = p_company_id
      AND m.role IN ('owner', 'admin')
  );
$$;

REVOKE ALL ON FUNCTION public.is_company_owner_or_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_company_owner_or_admin(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Company members can view their integration" ON public.company_integrations;
DROP POLICY IF EXISTS company_integrations_admin_select ON public.company_integrations;
DROP POLICY IF EXISTS company_integrations_admin_insert ON public.company_integrations;
DROP POLICY IF EXISTS company_integrations_admin_update ON public.company_integrations;
DROP POLICY IF EXISTS company_integrations_admin_delete ON public.company_integrations;

CREATE POLICY company_integrations_admin_select ON public.company_integrations
  FOR SELECT TO authenticated
  USING (public.is_company_owner_or_admin(company_id));

CREATE POLICY company_integrations_admin_insert ON public.company_integrations
  FOR INSERT TO authenticated
  WITH CHECK (public.is_company_owner_or_admin(company_id));

CREATE POLICY company_integrations_admin_update ON public.company_integrations
  FOR UPDATE TO authenticated
  USING (public.is_company_owner_or_admin(company_id))
  WITH CHECK (public.is_company_owner_or_admin(company_id));

CREATE POLICY company_integrations_admin_delete ON public.company_integrations
  FOR DELETE TO authenticated
  USING (public.is_company_owner_or_admin(company_id));

DROP POLICY IF EXISTS "Company members can view their integration events" ON public.integration_events;
DROP POLICY IF EXISTS integration_events_admin_select ON public.integration_events;

CREATE POLICY integration_events_admin_select ON public.integration_events
  FOR SELECT TO authenticated
  USING (public.is_company_owner_or_admin(company_id));

DROP POLICY IF EXISTS integration_requests_admin_all ON public.integration_requests;
CREATE POLICY integration_requests_admin_all ON public.integration_requests
  FOR ALL TO authenticated
  USING (public.is_company_owner_or_admin(company_id))
  WITH CHECK (public.is_company_owner_or_admin(company_id));

DROP POLICY IF EXISTS integration_requests_service_all ON public.integration_requests;
CREATE POLICY integration_requests_service_all ON public.integration_requests
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
