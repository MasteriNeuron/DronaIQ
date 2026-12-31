-- M24 legacy events: stop attributing an approval to anyone who never gave one.
--
-- 20261219000047 added approval columns and backfilled every existing event as approved, with approved_by = the creator (or a random UUID when there was none) and
-- approved_at = the creation time. None of that happened. This forward migration keeps the events live (they were visible before approvals existed) and says so plainly:
--   approval_basis = 'recorded'           an approval decision exists in event_approvals; approved_by / approved_at are that decision's
--   approval_basis = 'legacy_unverified'  the event predates approvals; approved_by and approved_at are empty
--   approval_basis is null                the event is not approved
-- 'legacy_unverified' can only be set here: no later insert or update may create it. A material change to such an event sends it for approval like any other.
--
-- Recovery: forward only. The cleared values were fabricated, so there is nothing to restore.

alter table public.school_events
  add column approval_basis text check (approval_basis in ('recorded', 'legacy_unverified')),
  drop constraint school_events_approved_has_actor;

update public.school_events e
   set approval_basis = 'recorded'
 where e.approval_status = 'approved'
   and exists (select 1 from public.event_approvals a where a.tenant_id = e.tenant_id and a.event_id = e.id and a.decision = 'approved');

update public.school_events
   set approval_basis = 'legacy_unverified', approved_by = null, approved_at = null
 where approval_status = 'approved' and approval_basis is null;

-- 'approved' was the column default so that the columns could be added to existing rows; a new row now starts unapproved.
alter table public.school_events alter column approval_status set default 'pending';

create function private.m24_approval_basis() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.approval_status <> 'approved' then
    new.approval_basis := null;
  elsif new.approved_by is not null and new.approved_at is not null then
    new.approval_basis := 'recorded';
  elsif tg_op = 'INSERT' and new.approval_basis = 'legacy_unverified' then
    raise exception 'legacy_unverified is reserved for events that predate approvals' using errcode = '23514';
  elsif tg_op = 'UPDATE' and (old.approval_basis is distinct from 'legacy_unverified' or new.approved_by is not null or new.approved_at is not null) then
    new.approval_basis := null; -- the constraint below then rejects an approval without an actor and a time
  end if;
  return new;
end $$;
revoke all on function private.m24_approval_basis() from public, anon, authenticated;

create trigger school_events_approval_basis before insert or update on public.school_events
  for each row execute function private.m24_approval_basis();

alter table public.school_events
  add constraint school_events_approved_has_actor check (
    approval_status <> 'approved'
    or (approval_basis is not distinct from 'recorded' and approved_by is not null and approved_at is not null)
    or (approval_basis is not distinct from 'legacy_unverified' and approved_by is null and approved_at is null)
  );
