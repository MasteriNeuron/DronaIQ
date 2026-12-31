-- Platform hardening: M22 (medical and welfare) is no longer a path to safeguarding case management or to safeguarding case content for school leadership.
--
-- M34 owns safeguarding (restricted duties, named-person exclusion, append-only decisions, case-bound documents). M22 still carried its own safeguarding route:
-- a referral with route 'safeguarding', a case of kind 'safeguarding' and an escalation that turns a welfare case into one, all readable by principals and super admins
-- through the general medical-lead path.
--
-- This migration:
--   1. Reading safeguarding cases in M22 (wel_vis, wel_any) needs the M22 'safeguarding' designation. A principal or super admin no longer gets in because of the role.
--   2. New safeguarding referrals, cases and escalations are refused in M22 with a pointer to the M34 concern route. Historical rows are kept and unchanged.
--   3. Counselling and wellbeing behaviour is unchanged.
-- No historical medical or welfare data is deleted or rewritten. A school that holds historical M22 safeguarding cases should move them to M34 deliberately
-- (the designated safeguarding staff can still read them) and then end the M22 'safeguarding' designations.
--
-- Recovery: restore wel_vis and wel_any from 20261222000110_medical_welfare_m22.sql and drop the two triggers and the two guard functions below.

create or replace function private.wel_vis(p_tenant uuid, p_user uuid, p_kind text, p_campus uuid) returns text language sql stable security definer set search_path = '' as $$
  select case
    when private.med_role(p_tenant, p_user) is null or private.med_role(p_tenant, p_user) in ('parent', 'student') then 'none'
    when not private.campus_allows_user(p_tenant, p_user, p_campus) then 'none'
    when p_kind = 'safeguarding' then case when private.med_designated(p_tenant, p_user, 'safeguarding', p_campus) then 'full' else 'none' end
    else case when private.med_designated(p_tenant, p_user, 'counsellor', p_campus) then 'full' when private.med_is_lead(p_tenant, p_user) then 'meta' else 'none' end
  end
$$;

create or replace function private.wel_any(p_tenant uuid, p_user uuid, p_kind text) returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_kind = 'safeguarding' then private.med_has_desig(p_tenant, p_user, 'safeguarding')
              else private.med_is_lead(p_tenant, p_user) or private.med_has_desig(p_tenant, p_user, 'counsellor') end
$$;

create function private.wel_no_new_safeguarding_case() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'safeguarding' and (tg_op = 'INSERT' or old.kind is distinct from 'safeguarding') then
    raise exception 'safeguarding concerns are recorded in the safeguarding module, not in welfare cases' using errcode = '22023';
  end if;
  return new;
end $$;
create function private.wel_no_new_safeguarding_referral() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.route = 'safeguarding' and (tg_op = 'INSERT' or old.route is distinct from 'safeguarding') then
    raise exception 'safeguarding concerns are recorded in the safeguarding module, not in welfare referrals' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger wel_cases_no_new_safeguarding before insert or update of kind on public.wel_cases for each row execute function private.wel_no_new_safeguarding_case();
create trigger wel_referrals_no_new_safeguarding before insert or update of route on public.wel_referrals for each row execute function private.wel_no_new_safeguarding_referral();
revoke all on function private.wel_no_new_safeguarding_case() from public, anon, authenticated;
revoke all on function private.wel_no_new_safeguarding_referral() from public, anon, authenticated;
