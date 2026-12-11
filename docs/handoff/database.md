# Database (Supabase, Mumbai)

- Production project: `xqyzctohmtlvsaklcdfv` (ap-south-1), **free plan (500 MB)**: keep bulky data out of it (Aira
  chats live in SQLite files on the server, media in B2).
- Migrations: `supabase/migrations/<date><six-digit number>_name.sql` (for example `20261211000047_aira_school_assistant.sql`); the number runs in order (047 is the latest at the time of
  writing). Every new table has row-level security enabled and forced; `tests/security/migrations-guard.test.ts`
  checks the migration sources.
- Applying: `npm run db:migrate` (tracks files in `dronaiq_ops.schema_migrations` with a checksum; `--status` and
  `--dry-run` change nothing). Migration 047 was applied through Supabase's own migration tool instead, so check both
  records before applying. **Applying to production needs the owner's yes.** Back up first if a migration rewrites data.
- Never edit an applied migration file: add a new one.
- Tenant data is always filtered by `tenant_id`; server code uses the admin client only inside guarded handlers
  (`tenantRoute`).
- Reading production for diagnosis (select only) is fine; writes, including demo content, need the owner's yes.
