-- Not applied. Run after 075.
--
-- leads_phone_key is UNIQUE (phone) for the whole database, so the same
-- phone cannot belong to two companies. No query uses
-- upsert(..., { onConflict: 'phone' }) or ON CONFLICT (phone).
-- The replacement is UNIQUE (company_id, phone).

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.leads
    WHERE phone IS NOT NULL
    GROUP BY company_id, phone
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'leads already has two rows with the same company_id and phone; merge them before 076';
  END IF;
END $$;

ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_phone_key;

DROP INDEX IF EXISTS public.leads_phone_key;

CREATE UNIQUE INDEX IF NOT EXISTS leads_company_id_phone_key
  ON public.leads (company_id, phone);
