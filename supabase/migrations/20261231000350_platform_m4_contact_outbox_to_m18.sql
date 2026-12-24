-- Platform hardening, second pass: M4 guardian contact-change messages are delivered through the M18 outbox.
--
-- Before this, fam_contact_outbox (verification codes and notices) was drained only by an external worker that no part of the system ran, so a code was queued and never sent.
-- The M18 outbox already has the pieces: leased claims, retries with backoff, dead letters, an 'authentication' category that may use a contact still being verified,
-- and a worker (cron comms-outbox). This migration hands M4 rows to it and mirrors the outcome back:
--   pending  -> queued (handed to M18; the code leaves the M4 row at once)  -> sent | failed (read from comms_outbox, never assumed)
-- Rules kept:
--   * Queueing is not delivery and is never proof of ownership. The change still becomes active only when verify_fam_contact_change accepts the code against its own hash and expiry.
--   * 'sent' on the M4 row means M18 reports the provider accepted it. An undelivered code simply expires with the request (24 hours) and the guardian can ask again through M4's own request limits.
--   * A request that is cancelled, rejected, expired or activated withdraws any code message still waiting in M18 (trigger below).
--   * The code lives in comms_outbox.payload only until M18 sends, fails or suppresses it; M18 clears the payload at each of those points.
--   * The M18 contact point created for the new address stays 'pending' (or whatever it already was). It is a transport address, not an M4 verification.
-- Old-contact notices use the 'critical' category: they warn about a possible account takeover and must not be held for quiet hours or quota.
-- Limit: an SMS needs a registered DLT template at the provider; that registration and a live provider are outside this repository (EXTERNALLY UNVERIFIED).
-- Recovery: drop the trigger, the two functions and the column; restore the status check without 'queued'; the system templates are append-only by design (leave them).

insert into public.comms_system_templates (template_key, channel, locale, category, subject, body, variable_keys) values
  ('family.contact_verification', 'sms',   'en', 'authentication', null, 'DronaIQ: {{code}} is your code to confirm the new {{field}} on your guardian profile. It works for 24 hours. Do not share it.', array['code','field']),
  ('family.contact_verification', 'email', 'en', 'authentication', 'Confirm the new {{field}} on your guardian profile', 'Your code is {{code}}. Enter it in your guardian profile to finish changing your {{field}}. It works for 24 hours. The school will never ask you for it.', array['code','field']),
  ('family.contact_old_notice',   'sms',   'en', 'critical', null, 'DronaIQ: a change to the {{field}} on your guardian profile was approved by the school. If you did not ask for it, contact the school office now.', array['field']),
  ('family.contact_old_notice',   'email', 'en', 'critical', 'A change to your {{field}} was approved', 'A change to the {{field}} on your guardian profile was approved by the school and is waiting for the new contact to be confirmed. If you did not ask for it, contact the school office now.', array['field']),
  ('family.contact_activated',    'sms',   'en', 'critical', null, 'DronaIQ: the {{field}} on your guardian profile has been changed. If this was not you, contact the school office now.', array['field']),
  ('family.contact_activated',    'email', 'en', 'critical', 'Your {{field}} was changed', 'The {{field}} on your guardian profile has been changed. If this was not you, contact the school office now.', array['field']);

alter table public.fam_contact_outbox add column comms_outbox_id uuid;
alter table public.fam_contact_outbox drop constraint fam_contact_outbox_status_check;
alter table public.fam_contact_outbox add constraint fam_contact_outbox_status_check check (status in ('pending','claimed','queued','sent','failed'));
create index fam_contact_outbox_queued_idx on public.fam_contact_outbox (tenant_id, created_at) where status = 'queued';

create function public.fam_contact_outbox_pump_v1(p_limit integer default 50, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; c public.fam_contact_changes%rowtype; v_cp uuid; v_res jsonb; v_tpl text; v_cat text; v_val text; v_queued integer := 0; v_failed integer := 0; v_synced integer := 0; m public.comms_outbox%rowtype;
begin
  if p_limit is null or p_limit < 1 or p_limit > 200 then raise exception 'limit must be 1-200' using errcode = '22003'; end if;
  -- 1. hand pending rows to M18
  for r in select * from public.fam_contact_outbox o where o.status = 'pending' order by o.created_at limit p_limit for update skip locked loop
    continue when not private.fam_adapter_up(r.tenant_id, 'communication');   -- fail closed: the row waits
    select * into c from public.fam_contact_changes x where x.tenant_id = r.tenant_id and x.id = r.change_id;
    v_val := case when r.channel = 'email' then lower(btrim(r.recipient)) else btrim(r.recipient) end;
    if r.purpose = 'new_contact_code' and c.status <> 'awaiting_verification' then
      update public.fam_contact_outbox set status = 'failed', payload = payload - 'code', last_error = 'request_closed', updated_at = now() where id = r.id; v_failed := v_failed + 1; continue;
    end if;
    if (r.channel = 'email' and v_val !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') or (r.channel = 'sms' and v_val !~ '^\+91[6-9][0-9]{9}$') then
      update public.fam_contact_outbox set status = 'failed', payload = payload - 'code', last_error = 'invalid_contact_format', updated_at = now() where id = r.id; v_failed := v_failed + 1; continue;
    end if;
    insert into public.comms_contact_points (tenant_id, owner_kind, owner_id, channel, value, value_masked, status)
    values (r.tenant_id, 'guardian', r.guardian_id, r.channel, v_val,
            case when r.channel = 'email' then left(split_part(v_val, '@', 1), 1) || '***@' || split_part(v_val, '@', 2) else '+91******' || right(v_val, 4) end, 'pending')
    on conflict (tenant_id, owner_kind, owner_id, channel, value) do update set updated_at = now() returning id into v_cp;
    v_tpl := case r.purpose when 'new_contact_code' then 'family.contact_verification' when 'old_contact_notice' then 'family.contact_old_notice' else 'family.contact_activated' end;
    v_cat := case when r.purpose = 'new_contact_code' then 'authentication' else 'critical' end;
    v_res := public.comms_outbox_enqueue_v1(r.tenant_id, r.channel, v_cat, 'guardian', r.guardian_id, v_cp, v_tpl, 'en',
      jsonb_build_object('field', coalesce(r.payload ->> 'field', c.field)) || case when r.purpose = 'new_contact_code' then jsonb_build_object('code', r.payload ->> 'code') else '{}'::jsonb end,
      'fam-contact:' || r.id::text, 'family.contact_change', r.change_id, null, p_now);
    if v_res ->> 'status' = 'suppressed' then
      -- M18 refused it (opted out of the channel, revoked contact ...): the reason is kept, the code is not
      update public.fam_contact_outbox set status = 'failed', payload = payload - 'code', comms_outbox_id = (v_res ->> 'id')::uuid, last_error = left(coalesce(v_res ->> 'reason', 'suppressed'), 300), attempts = attempts + 1, updated_at = now() where id = r.id;
      v_failed := v_failed + 1;
    else
      update public.fam_contact_outbox set status = 'queued', payload = payload - 'code', comms_outbox_id = (v_res ->> 'id')::uuid, attempts = attempts + 1, last_error = null, updated_at = now() where id = r.id;
      v_queued := v_queued + 1;
    end if;
  end loop;
  -- 2. mirror what M18 reports for rows it already holds
  for r in select * from public.fam_contact_outbox o where o.status = 'queued' and o.comms_outbox_id is not null order by o.created_at limit p_limit for update skip locked loop
    select * into m from public.comms_outbox x where x.tenant_id = r.tenant_id and x.id = r.comms_outbox_id;
    if not found then continue; end if;
    if m.status in ('sent','delivered','read','acknowledged') then
      update public.fam_contact_outbox set status = 'sent', provider_ref = case when m.provider_message_id ~ '^[A-Za-z0-9][A-Za-z0-9_.:/=-]{0,150}$' then m.provider_message_id else null end, last_error = null, updated_at = now() where id = r.id; v_synced := v_synced + 1;
    elsif m.status in ('failed','dead_letter','suppressed','cancelled') then
      update public.fam_contact_outbox set status = 'failed', last_error = left(coalesce(m.suppress_reason, m.error_code, m.status), 300), updated_at = now() where id = r.id; v_synced := v_synced + 1;
    end if;
  end loop;
  return jsonb_build_object('queued', v_queued, 'failed', v_failed, 'synced', v_synced);
end $$;
revoke all on function public.fam_contact_outbox_pump_v1(integer, timestamptz) from public, anon, authenticated;
grant execute on function public.fam_contact_outbox_pump_v1(integer, timestamptz) to service_role;

-- A request that ends withdraws any code message M18 has not yet picked up (one already being sent cannot be recalled and is left to finish).
create function private.fam_contact_change_closed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('cancelled','expired','rejected','activated') and old.status is distinct from new.status then
    update public.comms_outbox o set status = 'cancelled', payload = '{}'::jsonb, updated_at = now()
     where o.tenant_id = new.tenant_id and o.source_type = 'family.contact_change' and o.source_event_id = new.id and o.template_key = 'family.contact_verification' and o.status = 'queued';
    update public.fam_contact_outbox x set status = 'failed', payload = payload - 'code', last_error = 'request_closed', updated_at = now()
     where x.tenant_id = new.tenant_id and x.change_id = new.id and x.purpose = 'new_contact_code' and x.status = 'queued'
       and exists (select 1 from public.comms_outbox o where o.id = x.comms_outbox_id and o.status = 'cancelled');
  end if;
  return null;
end $$;
revoke all on function private.fam_contact_change_closed() from public, anon, authenticated;
create trigger fam_contact_changes_closed after update of status on public.fam_contact_changes for each row execute function private.fam_contact_change_closed();
