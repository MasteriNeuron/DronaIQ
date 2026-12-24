-- Platform hardening: sensitive event families never leave their module through M29 workflows or M30 webhooks.
--
-- Found: M34 raises safeguarding.* domain events (a case id only). M30 outbound webhook subscriptions and M29 event-triggered workflows could subscribe to them, which would send the
-- existence and timing of a safeguarding matter (and its case id) to an external system or to whoever authors a workflow. The same holds for any future medical, welfare, counselling,
-- or support event. The events stay in the domain-event outbox for the in-product consumers; they are refused as webhook and workflow triggers.
--
--   * private.sensitive_event_type(text): the single list of families (safeguarding, medical, welfare, counselling, support).
--   * M30: subscriptions cannot name such a type (trigger), and the ingester skips them even for subscriptions made before this change.
--   * M29: a workflow version cannot trigger on such a type (trigger on wf_versions).
-- Recovery: drop the two triggers and their functions, re-create int_ingest_events_v1 from 20261226000170_integrations_m30.sql, then drop private.sensitive_event_type.

create function private.sensitive_event_type(p text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p ~ '^(safeguarding|medical|welfare|counselling|support)\.', false)
$$;

create function private.int_subscription_sensitive_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from unnest(new.event_types) t where private.sensitive_event_type(replace(t, '*', 'x'))) then
    raise exception 'safeguarding, medical, welfare, counselling and support events cannot be sent to an external system' using errcode = '22023'; end if;
  return new;
end $$;
create trigger int_subscription_sensitive_guard before insert or update of event_types on public.int_subscriptions for each row execute function private.int_subscription_sensitive_guard();

create function private.wf_version_sensitive_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.spec->'trigger'->>'type' in ('event', 'record_status') and private.sensitive_event_type(replace(coalesce(new.spec->'trigger'->>'event_type', ''), '*', 'x')) then
    raise exception 'a workflow cannot be triggered by a safeguarding, medical, welfare, counselling or support event' using errcode = '22023'; end if;
  return new;
end $$;
create trigger wf_version_sensitive_guard before insert or update of spec on public.wf_versions for each row execute function private.wf_version_sensitive_guard();

create or replace function public.int_ingest_events_v1(p_limit integer default 500) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t record; cur public.int_event_cursor; ev record; s record; v_pay jsonb; f text; n_ev integer := 0; n_del integer := 0; last_t timestamptz; last_i uuid; v_camp uuid; n integer;
begin
  for t in select distinct s2.tenant_id from public.int_subscriptions s2 join public.int_connections c on c.tenant_id = s2.tenant_id and c.id = s2.connection_id where s2.status = 'active' and c.status = 'active' loop
    insert into public.int_event_cursor (tenant_id) values (t.tenant_id) on conflict do nothing;
    select * into cur from public.int_event_cursor where tenant_id = t.tenant_id for update skip locked;
    if not found then continue; end if;
    last_t := cur.last_created_at; last_i := cur.last_id;
    for ev in select e.* from public.domain_events e where e.tenant_id = t.tenant_id
                and ((e.created_at, e.id) > (cur.last_created_at, coalesce(cur.last_id, '00000000-0000-0000-0000-000000000000'::uuid)) or (e.created_at > now() - interval '2 minutes' and e.created_at <= cur.last_created_at))
              order by e.created_at, e.id limit greatest(least(p_limit, 2000), 1) loop
      n_ev := n_ev + 1;
      if (ev.created_at, ev.id) > (last_t, coalesce(last_i, '00000000-0000-0000-0000-000000000000'::uuid)) then last_t := ev.created_at; last_i := ev.id; end if;
      if ev.event_type ~ '^(iam|dpdp|consent|integration)\.' or private.sensitive_event_type(ev.event_type) then continue; end if;
      v_camp := null;
      if ev.payload->>'campus_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_camp := (ev.payload->>'campus_id')::uuid; end if;
      for s in select x.*, c.rate_per_minute from public.int_subscriptions x join public.int_connections c on c.tenant_id = x.tenant_id and c.id = x.connection_id
                where x.tenant_id = t.tenant_id and x.status = 'active' and c.status = 'active' and x.created_at <= ev.created_at
                  and exists (select 1 from unnest(x.event_types) pt where pt = ev.event_type or (pt like '%.*' and starts_with(ev.event_type, left(pt, length(pt) - 1))))
                  and (x.campus_id is null or x.campus_id = v_camp) loop
        -- the envelope names the event; only fields the administrator listed travel with it
        v_pay := jsonb_build_object('id', ev.id, 'type', ev.event_type, 'occurred_at', ev.created_at, 'data', '{}'::jsonb);
        foreach f in array s.payload_fields loop
          if ev.payload ? f then v_pay := jsonb_set(v_pay, array['data', f], ev.payload->f); end if;
        end loop;
        insert into public.int_deliveries (tenant_id, subscription_id, connection_id, event_id, event_type, payload) values (t.tenant_id, s.id, s.connection_id, ev.id, ev.event_type, v_pay) on conflict do nothing;
        get diagnostics n = row_count; n_del := n_del + n;
      end loop;
    end loop;
    update public.int_event_cursor set last_created_at = last_t, last_id = last_i, updated_at = now() where tenant_id = t.tenant_id;
  end loop;
  return jsonb_build_object('events_seen', n_ev, 'deliveries_created', n_del);
end $$;

revoke all on function private.sensitive_event_type(text) from public, anon, authenticated;
revoke all on function private.int_subscription_sensitive_guard() from public, anon, authenticated;
revoke all on function private.wf_version_sensitive_guard() from public, anon, authenticated;
