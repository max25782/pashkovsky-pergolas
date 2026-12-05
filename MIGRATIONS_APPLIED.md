# Migrations applied in production (manual)

Track CRM Supabase migrations applied outside automatic migrate tooling.
Dates are application dates (UTC+2 / Israel local). Status reflects prod DB state.

| Number / file | Date | Status |
|---|---|---|
| `067_offers_public_token` | 2026-11-17 | applied |
| `069_meta_capi` (formerly drafted as `067_meta_capi`) | 2026-11 (tables created manually in original form) | tables present; hardening section (REVOKE/GRANT/DROP upsert policy/search_path) **not yet applied** |
| `068_gallery_public_read` | — | pending apply |
| `070_tz_expense_invoices` | — | pending apply (file only, not run) |

## Notes

- On branch `security/tenant-isolation-audit`, `067` is offers public token and `068` is gallery public SELECT. Meta CAPI migration is numbered **`069_meta_capi.sql`** on `feature/meta-capi-qualified-leads` to avoid collision.
- Re-running `069_meta_capi.sql` is idempotent (`IF NOT EXISTS` / `DROP … IF EXISTS`) so prod can apply the full file to pick up the hardening block without recreating data.
