-- Module 17 completion: approval and procurement notifications, through the event contract Module 18 (Communication) consumes.
-- This module sends NOTHING itself. It writes one `comms.notify.requested` domain event (schema_version 1) naming the recipients and a template key.
-- Until Module 18 is merged and has seeded the template keys listed in docs/MODULE_17_INVENTORY_PROCUREMENT_REPORT.md, the event stays in the outbox
-- (events with no handler are never claimed), and when Module 18 runs without the template the message is suppressed as `template_missing`, not delivered.

create function public.proc_notify_v1(p_tenant_id uuid, p_template_key text, p_roles text[], p_user_ids uuid[], p_exclude_user uuid, p_variables jsonb, p_dedupe_key text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_recipients jsonb; v_n integer; v_event uuid; v_vars jsonb := '{}'::jsonb; k text; v jsonb;
begin
  if p_template_key is null or p_template_key !~ '^[a-z][a-z0-9_.]{1,63}$' then raise exception 'invalid template key' using errcode = '22023'; end if;
  if p_dedupe_key is null or char_length(p_dedupe_key) not between 1 and 190 then raise exception 'invalid dedupe key' using errcode = '22023'; end if;
  -- variables must be flat strings or numbers; anything else is dropped rather than forwarded
  for k, v in select * from jsonb_each(coalesce(p_variables, '{}'::jsonb)) loop
    if jsonb_typeof(v) = 'string' then v_vars := v_vars || jsonb_build_object(k, left(v #>> '{}', 1000));
    elsif jsonb_typeof(v) = 'number' then v_vars := v_vars || jsonb_build_object(k, v); end if;
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('kind', 'user', 'id', u.user_id)), '[]'::jsonb), count(*) into v_recipients, v_n from (
    select distinct m.user_id from public.tenant_memberships m
     where m.tenant_id = p_tenant_id and m.status = 'active'
       and ((p_roles is not null and m.role::text = any (p_roles)) or (p_user_ids is not null and m.user_id = any (p_user_ids)))
       and (p_exclude_user is null or m.user_id <> p_exclude_user)
     limit 50) u;
  if v_n = 0 then return jsonb_build_object('emitted', false, 'recipients', 0); end if;
  v_event := public.emit_domain_event(p_tenant_id, 'comms.notify.requested', jsonb_build_object(
    'schema_version', 1, 'template_key', p_template_key, 'category', 'transactional', 'channels', jsonb_build_array('in_app', 'email'), 'locale', 'en',
    'recipients', v_recipients, 'variables', v_vars, 'source', 'inventory_procurement'), 'm17:' || p_dedupe_key);
  return jsonb_build_object('emitted', v_event is not null, 'recipients', v_n, 'event_id', v_event);
end $$;
revoke all on function public.proc_notify_v1(uuid, text, text[], uuid[], uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.proc_notify_v1(uuid, text, text[], uuid[], uuid, jsonb, text) to service_role;
