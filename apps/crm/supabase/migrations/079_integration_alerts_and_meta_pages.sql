-- Not applied. Run after 078.
--
-- Alerts are one open row per company, integration and kind. The server
-- sends at most one email per day and never stores a secret in this table.
-- Meta page tokens are encrypted and hidden from client roles. The existing
-- /api/webhooks/facebook-leads route does not read this table.

ALTER TABLE public.company_integrations
  ADD COLUMN IF NOT EXISTS failure_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS token_expires_at timestamptz;

CREATE TABLE IF NOT EXISTS public.integration_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  integration_id uuid NOT NULL REFERENCES public.company_integrations (id) ON DELETE CASCADE,
  kind text NOT NULL,
  last_sent_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT integration_alerts_company_integration_kind_key UNIQUE (company_id, integration_id, kind)
);

ALTER TABLE public.integration_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS integration_alerts_admin_select ON public.integration_alerts;
CREATE POLICY integration_alerts_admin_select ON public.integration_alerts
  FOR SELECT TO authenticated
  USING (public.is_company_owner_or_admin(company_id));

DROP POLICY IF EXISTS integration_alerts_service_all ON public.integration_alerts;
CREATE POLICY integration_alerts_service_all ON public.integration_alerts
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

REVOKE ALL ON public.integration_alerts FROM PUBLIC, anon;
GRANT SELECT ON public.integration_alerts TO authenticated;

CREATE TABLE IF NOT EXISTS public.meta_page_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  page_id text NOT NULL,
  page_name text,
  form_ids text[] NOT NULL DEFAULT '{}',
  token_encrypted text,
  key_version integer,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT meta_page_connections_page_id_key UNIQUE (page_id)
);

ALTER TABLE public.meta_page_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS meta_page_connections_admin_select ON public.meta_page_connections;
CREATE POLICY meta_page_connections_admin_select ON public.meta_page_connections
  FOR SELECT TO authenticated
  USING (public.is_company_owner_or_admin(company_id));

DROP POLICY IF EXISTS meta_page_connections_service_all ON public.meta_page_connections;
CREATE POLICY meta_page_connections_service_all ON public.meta_page_connections
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

REVOKE ALL ON public.meta_page_connections FROM PUBLIC, anon;
GRANT SELECT ON public.meta_page_connections TO authenticated;
REVOKE SELECT (token_encrypted, key_version) ON public.meta_page_connections FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.meta_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  confirmation_code text NOT NULL UNIQUE,
  meta_user_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.meta_deletion_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meta_deletion_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.meta_deletion_requests TO service_role;
