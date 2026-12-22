-- DronaIQ Module 25 / 025002 (renumbered from 20261219000048 to avoid collision with Module 9)
-- Additive review corrections: zero destructive changes.
-- 1. Configurable minimum-disclosure policy on certificate_type_configs:
--    * Defaults strictly to 'minimal' (no student-identifying data exposed publicly).
--    * Enabling 'named_with_basis' requires an enumerated legal/policy basis code,
--      a policy document reference, a summary basis, non-empty allow-listed fields,
--      and server-stamped approver metadata (no arbitrary free-text basis alone).
-- 2. Returns token_digest and disclosure policy columns from verify_certificate_token_v2
--    for defense-in-depth digest check and policy-driven public verification projections.

alter table public.certificate_type_configs
  add column if not exists public_disclosure_mode text not null default 'minimal'
    check (public_disclosure_mode in ('minimal', 'named_with_basis')),
  add column if not exists public_disclosure_fields text[] not null default array[]::text[],
  add column if not exists public_disclosure_basis_code text
    check (
      public_disclosure_basis_code is null
      or public_disclosure_basis_code in (
        'statute_mandate',
        'court_or_authority_order',
        'explicit_guardian_consent',
        'explicit_adult_student_consent',
        'institutional_public_honour'
      )
    ),
  add column if not exists public_disclosure_policy_ref text,
  add column if not exists public_disclosure_basis text,
  add column if not exists public_disclosure_approved_by uuid,
  add column if not exists public_disclosure_approved_at timestamptz;

alter table public.certificate_type_configs
  drop constraint if exists certificate_type_configs_disclosure_basis_check;
alter table public.certificate_type_configs
  add constraint certificate_type_configs_disclosure_basis_check check (
    public_disclosure_mode = 'minimal'
    or (
      public_disclosure_basis_code is not null
      and public_disclosure_policy_ref is not null and length(btrim(public_disclosure_policy_ref)) >= 5
      and public_disclosure_basis is not null and length(btrim(public_disclosure_basis)) >= 5
      and cardinality(public_disclosure_fields) >= 1
    )
  );

alter table public.certificate_type_configs
  drop constraint if exists certificate_type_configs_disclosure_fields_check;
alter table public.certificate_type_configs
  add constraint certificate_type_configs_disclosure_fields_check check (
    public_disclosure_fields <@ array['recipient_name', 'class_label']::text[]
  );

-- Replace verify_certificate_token_v2 with disclosure policy + stored token_digest projection (same search_path & grants).
drop function if exists public.verify_certificate_token_v2(text);
create function public.verify_certificate_token_v2(p_token_digest text)
returns table (
  certificate_id           uuid,
  tenant_id                uuid,
  school_name              text,
  school_slug              text,
  type_code                text,
  category                 text,
  serial_no                text,
  academic_year_label      text,
  is_duplicate_copy        boolean,
  verification_status      text,
  issued_at                timestamptz,
  revoked_at               timestamptz,
  expires_at               timestamptz,
  superseded_by_serial     text,
  payload_sha256           text,
  canonical_snapshot       jsonb,
  token_digest             text,
  public_disclosure_mode   text,
  public_disclosure_fields text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.id,
    c.tenant_id,
    t.name,
    t.slug,
    coalesce(s.type_code, c.certificate_type),
    coalesce(s.category, 'student'),
    coalesce(s.serial_no, c.serial_no),
    coalesce(s.academic_year_label, c.academic_year_label),
    coalesce(s.is_duplicate_copy, c.is_duplicate_copy),
    case
      when vt.verification_status = 'valid' and vt.expires_at is not null and vt.expires_at <= now() then 'expired'
      when vt.verification_status = 'valid' and c.status = 'revoked' then 'revoked'
      else vt.verification_status
    end as verification_status,
    coalesce(s.issued_at, c.issued_at),
    coalesce(vt.revoked_at, c.revoked_at),
    vt.expires_at,
    sup.serial_no as superseded_by_serial,
    coalesce(s.payload_sha256, c.payload_sha256),
    coalesce(s.canonical_snapshot, c.recipient_snapshot_json),
    vt.token_digest,
    coalesce(tc.public_disclosure_mode, 'minimal'),
    coalesce(tc.public_disclosure_fields, array[]::text[])
  from public.certificate_verification_tokens vt
  join public.issued_certificates c on c.tenant_id = vt.tenant_id and c.id = vt.certificate_id
  join public.tenants t on t.id = vt.tenant_id
  left join public.certificate_issued_snapshots s on s.tenant_id = c.tenant_id and s.certificate_id = c.id
  left join public.issued_certificates sup on sup.tenant_id = vt.tenant_id and sup.id = vt.superseded_by_certificate_id
  left join lateral (
    select cfg.public_disclosure_mode, cfg.public_disclosure_fields
    from public.certificate_type_configs cfg
    where cfg.tenant_id = vt.tenant_id
      and cfg.code = coalesce(s.type_code, c.certificate_type)
      and cfg.campus_code in (coalesce(s.campus_code, ''), '')
    order by case when cfg.campus_code = coalesce(s.campus_code, '') and cfg.campus_code <> '' then 0 else 1 end
    limit 1
  ) tc on true
  where vt.token_digest = p_token_digest
  limit 1;
$$;
revoke all on function public.verify_certificate_token_v2(text) from public, anon, authenticated;
grant execute on function public.verify_certificate_token_v2(text) to service_role;
