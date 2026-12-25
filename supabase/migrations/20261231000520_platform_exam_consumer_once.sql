-- consume_exam_events could handle one event twice. The loop's NOT EXISTS used the snapshot taken when the query began,
-- so a row finished and unlocked by another worker was locked and handled again. Re-check after the row lock.
create or replace function public.consume_exam_events(p_tenant_id uuid, p_handler text, p_limit integer default 50) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare ev public.domain_events%rowtype; v_ok integer := 0; v_fail integer := 0; v_dead integer := 0; v_err text; v_prev public.exam_event_inbox%rowtype;
begin
  for ev in select e.* from public.domain_events e
             where e.tenant_id = p_tenant_id and e.event_type in ('attendance.absent_marked','fee.payment.received','dpdp.erasure.notice')
               and not exists (select 1 from public.exam_event_inbox i where i.handler = p_handler and i.event_id = e.id and i.status in ('processed','dead'))
             order by e.created_at, e.id limit least(greatest(p_limit, 1), 500) for update of e skip locked loop
    select * into v_prev from public.exam_event_inbox where handler = p_handler and event_id = ev.id;
    -- A new statement has a new snapshot: another worker may have finished this event after the loop's query began.
    continue when v_prev.status in ('processed', 'dead');
    begin
      perform private.exam_handle_event(ev);
      insert into public.exam_event_inbox (tenant_id, handler, event_id, event_type, status) values (p_tenant_id, p_handler, ev.id, ev.event_type, 'processed')
      on conflict (handler, event_id) do update set status = 'processed', attempts = public.exam_event_inbox.attempts + 1, last_error = null, processed_at = now();
      v_ok := v_ok + 1;
    exception when others then
      get stacked diagnostics v_err = message_text;
      insert into public.exam_event_inbox (tenant_id, handler, event_id, event_type, status, last_error) values (p_tenant_id, p_handler, ev.id, ev.event_type, 'failed', left(v_err, 300))
      on conflict (handler, event_id) do update set attempts = public.exam_event_inbox.attempts + 1, last_error = left(v_err, 300),
        status = case when public.exam_event_inbox.attempts + 1 >= 5 then 'dead' else 'failed' end, processed_at = now();
      if (select status from public.exam_event_inbox where handler = p_handler and event_id = ev.id) = 'dead' then v_dead := v_dead + 1; else v_fail := v_fail + 1; end if;
    end;
  end loop;
  return jsonb_build_object('processed', v_ok, 'failed', v_fail, 'dead', v_dead);
end $$;
