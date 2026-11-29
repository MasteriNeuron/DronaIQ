-- Phase 6: the /admin dashboard's read model and its two missing write paths.
-- Every function is SECURITY DEFINER, service_role only, takes the tenant explicitly (the app derives it from the verified
-- membership, never from the request) and re-checks the plugin entitlement. Nothing here ever returns a credential or ciphertext.

-- ---------------------------------------------------------------------------------------------------------------------
-- Fees
-- ---------------------------------------------------------------------------------------------------------------------
create function public.admin_fee_overview(p_tenant_id uuid, p_filter text default 'all', p_as_of date default current_date, p_limit integer default 100)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_cfg jsonb;
begin
  perform private.require_plugin(p_tenant_id, 'fee_recovery');
  if p_filter not in ('all', 'overdue', 'partial', 'promised') then raise exception 'invalid filter' using errcode = '22023'; end if;
  select e.config into v_cfg from public.tenant_entitlements e where e.tenant_id = p_tenant_id and e.plugin_key = 'fee_recovery';
  return jsonb_build_object(
    'totals', (select jsonb_build_object(
        'open_paise', coalesce(sum(i.balance_paise), 0), 'open_count', count(*),
        'overdue_paise', coalesce(sum(i.balance_paise) filter (where i.due_date < p_as_of), 0),
        'overdue_count', count(*) filter (where i.due_date < p_as_of))
      from public.student_invoices i where i.tenant_id = p_tenant_id and i.status in ('open', 'partial') and i.balance_paise > 0),
    'invoices', coalesce((select jsonb_agg(to_jsonb(x) order by x.due_date, x.invoice_no) from (
        select i.id, i.invoice_no, i.student_id, s.full_name as student_name, s.class_label, s.section, i.period_label, i.due_date,
               i.balance_paise, i.status::text as status, (p_as_of - i.due_date) as days_overdue, i.promise_date
          from public.student_invoices i
          join public.students s on s.tenant_id = i.tenant_id and s.id = i.student_id
         where i.tenant_id = p_tenant_id and i.status in ('open', 'partial') and i.balance_paise > 0
           and (p_filter = 'all' or (p_filter = 'overdue' and i.due_date < p_as_of) or (p_filter = 'partial' and i.status = 'partial')
                or (p_filter = 'promised' and i.promise_date is not null and i.promise_date >= p_as_of))
         order by i.due_date, i.invoice_no
         limit least(greatest(p_limit, 1), 200)) x), '[]'::jsonb),
    'recent_payments', coalesce((select jsonb_agg(to_jsonb(y) order by y.received_at desc) from (
        select p.id, s.full_name as student_name, p.amount_paise, p.method::text as method, p.received_at
          from public.fee_payments p join public.students s on s.tenant_id = p.tenant_id and s.id = p.student_id
         where p.tenant_id = p_tenant_id and p.status = 'succeeded' order by p.received_at desc limit 10) y), '[]'::jsonb),
    'collect', jsonb_build_object('vpa', v_cfg ->> 'upi_vpa', 'payee_name', v_cfg ->> 'payee_name'));
end $$;

create function public.admin_tally_overview(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'tally_connector');
  return jsonb_build_object(
    'counts', jsonb_build_object(
      'pending', (select count(*) from public.tally_sync_queue q where q.tenant_id = p_tenant_id and q.status = 'pending'),
      'leased', (select count(*) from public.tally_sync_queue q where q.tenant_id = p_tenant_id and q.status = 'leased'),
      'done', (select count(*) from public.tally_sync_queue q where q.tenant_id = p_tenant_id and q.status = 'done'),
      'dead', (select count(*) from public.tally_sync_queue q where q.tenant_id = p_tenant_id and q.status = 'dead')),
    'connectors', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at) from (
        select t.id, t.name, t.status, t.key_version, t.agent_version, t.last_seen_at, t.created_at
          from public.tally_connectors t where t.tenant_id = p_tenant_id) c), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(to_jsonb(r) order by r.seq desc) from (
        select q.id, q.seq, q.kind, q.status::text as status, q.attempts, q.last_error, q.created_at, q.done_at
          from public.tally_sync_queue q where q.tenant_id = p_tenant_id and q.kind = 'receipt_voucher'
         order by (q.status = 'dead') desc, q.seq desc limit 25) r), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Admissions
-- ---------------------------------------------------------------------------------------------------------------------
create function public.admin_leads(p_tenant_id uuid, p_limit integer default 300)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'admission_crm');
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
      select l.id, l.parent_name, l.phone, l.child_name, l.class_applying, l.source, l.stage::text as stage, l.stage_changed_at, l.visit_at, l.created_at
        from public.admission_leads l where l.tenant_id = p_tenant_id order by l.created_at desc limit least(greatest(p_limit, 1), 500)) x), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Compliance: CBSE Appendix IX + DPDP
-- ---------------------------------------------------------------------------------------------------------------------
create function public.admin_cbse_overview(p_tenant_id uuid, p_as_of date default current_date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'cbse_disclosure');
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.section, x.display_order, x.item_key) from (
      select d.id, d.section::text as section, d.item_key, d.label, d.value, d.document_url, d.self_attested, d.issued_on, d.display_order,
             (d.expiry_date at time zone 'Asia/Kolkata')::date as expires_on,
             case when d.expiry_date is null then null else (d.expiry_date at time zone 'Asia/Kolkata')::date - p_as_of end as days_left
        from public.cbse_disclosures d where d.tenant_id = p_tenant_id) x), '[]'::jsonb);
end $$;

create function public.admin_dpdp_overview(p_tenant_id uuid, p_as_of date default current_date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'dpdp_vault');
  return jsonb_build_object(
    'notices', coalesce((select jsonb_agg(to_jsonb(n)) from (
        select distinct on (v.purpose) v.id, v.purpose::text as purpose, v.version, v.summary, v.published_at
          from public.consent_notice_versions v where v.tenant_id = p_tenant_id order by v.purpose, v.version desc) n), '[]'::jsonb),
    'students', coalesce((select jsonb_agg(to_jsonb(s) order by s.class_label, s.full_name) from (
        select st.id, st.full_name, st.class_label, st.section, st.dob,
               coalesce((select jsonb_object_agg(c.purpose::text, c.granted) from public.consent_current c where c.tenant_id = st.tenant_id and c.student_id = st.id), '{}'::jsonb) as consent
          from public.students st where st.tenant_id = p_tenant_id and st.status = 'active' and st.erased_at is null
         order by st.class_label, st.full_name limit 300) s), '[]'::jsonb),
    'age18', coalesce((select jsonb_agg(to_jsonb(a) order by a.turns_18_on) from (
        select st.id, st.full_name, st.class_label, (st.dob + interval '18 years')::date as turns_18_on
          from public.students st
         where st.tenant_id = p_tenant_id and st.status = 'active' and st.erased_at is null and st.dob is not null
           and (st.dob + interval '18 years')::date between p_as_of and p_as_of + 60) a), '[]'::jsonb),
    'apaar', jsonb_build_object(
      'counts', coalesce((select jsonb_object_agg(l.flag::text, l.n) from (
          select r.flag, count(*) as n from (select distinct on (a.student_id) a.flag from public.apaar_records a where a.tenant_id = p_tenant_id order by a.student_id, a.recorded_at desc, a.id desc) r group by r.flag) l), '{}'::jsonb),
      'archive', coalesce((select jsonb_agg(to_jsonb(z) order by z.recorded_at desc) from (
          select r.student_id, st.full_name, st.class_label, r.flag::text as flag, r.recorded_at
            from (select distinct on (a.student_id) a.* from public.apaar_records a where a.tenant_id = p_tenant_id order by a.student_id, a.recorded_at desc, a.id desc) r
            join public.students st on st.tenant_id = r.tenant_id and st.id = r.student_id
           where r.flag in ('REFUSED', 'NOGEN') order by r.recorded_at desc limit 100) z), '[]'::jsonb)),
    'breaches', coalesce((select jsonb_agg(to_jsonb(b) order by b.detected_at desc) from (
        select i.id, i.detected_at, i.summary, i.data_categories, i.affected_count, i.status::text as status, i.board_deadline_at, i.board_notified_at,
               round((extract(epoch from (i.board_deadline_at - now())) / 3600)::numeric, 1) as hours_left
          from public.breach_incidents i where i.tenant_id = p_tenant_id order by i.detected_at desc limit 50) b), '[]'::jsonb),
    'erasures_due', (select count(*) from public.erasure_requests e where e.tenant_id = p_tenant_id and e.status = 'scheduled' and e.due_on <= p_as_of + 30));
end $$;

create function public.cbse_disclosure_save(
  p_tenant_id uuid, p_section text, p_item_key text, p_label text, p_value text, p_document_key text,
  p_self_attested boolean, p_issued_on date, p_expiry_date date, p_actor uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.require_plugin(p_tenant_id, 'cbse_disclosure');
  if p_item_key !~ '^[a-z][a-z0-9_]{1,60}$' then raise exception 'invalid item key' using errcode = '22023'; end if;
  if p_document_key is not null and (p_document_key not like 'tenants/' || p_tenant_id::text || '/public/%' or p_document_key like '%..%') then
    raise exception 'document must live under the school''s own public storage prefix' using errcode = '22023';
  end if;
  insert into public.cbse_disclosures (tenant_id, section, item_key, label, value, document_url, self_attested, issued_on, expiry_date)
  values (p_tenant_id, p_section::public.cbse_section, p_item_key, p_label, p_value, p_document_key, coalesce(p_self_attested, false), p_issued_on,
          case when p_expiry_date is null then null else (p_expiry_date::timestamp at time zone 'Asia/Kolkata') end)
  on conflict (tenant_id, item_key) do update
    set label = excluded.label, value = excluded.value, document_url = coalesce(excluded.document_url, public.cbse_disclosures.document_url),
        self_attested = excluded.self_attested, issued_on = excluded.issued_on, expiry_date = excluded.expiry_date, updated_at = now()
  returning id into v_id;
  perform private.audit(p_tenant_id, 'cbse.disclosure.saved', 'cbse_disclosure', v_id::text, jsonb_build_object('item_key', p_item_key, 'has_document', p_document_key is not null), p_actor, 'staff');
  return v_id;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- WhatsApp hub, bridges, transport
-- ---------------------------------------------------------------------------------------------------------------------
create function public.admin_whatsapp_overview(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'whatsapp_hub');
  return jsonb_build_object(
    -- Deliberately no access_token_ciphertext: the token is write-only.
    'account', (select jsonb_build_object('waba_id', a.waba_id, 'phone_number_id', a.phone_number_id, 'display_phone', a.display_phone, 'status', a.status::text, 'verified_at', a.verified_at)
                  from public.whatsapp_accounts a where a.tenant_id = p_tenant_id),
    'balance_paise', coalesce((select w.balance from public.tenant_wallets w where w.tenant_id = p_tenant_id and w.wallet_type = 'whatsapp_credits'), 0),
    'preferences', coalesce((select jsonb_agg(to_jsonb(p) order by p.event_type, p.audience) from (
        select n.event_type, n.audience, n.channel::text as channel, n.enabled, n.template_key, n.recipient_phone
          from public.notification_preferences n where n.tenant_id = p_tenant_id and n.channel = 'whatsapp') p), '[]'::jsonb),
    'logs', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from (
        select m.id, m.category::text as category, m.event_type, m.template_name, m.recipient_last4, m.status::text as status, m.cost_paise, m.charged, m.created_at
          from public.message_logs m where m.tenant_id = p_tenant_id and m.channel = 'whatsapp' order by m.created_at desc limit 50) l), '[]'::jsonb));
end $$;

create function public.notification_pref_set(
  p_tenant_id uuid, p_event_type text, p_audience text, p_enabled boolean, p_template_key text default null, p_recipient_phone text default null, p_actor uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'whatsapp_hub');
  insert into public.notification_preferences (tenant_id, event_type, audience, channel, enabled, template_key, recipient_phone)
  values (p_tenant_id, p_event_type, p_audience, 'whatsapp', p_enabled, p_template_key, p_recipient_phone)
  on conflict (tenant_id, event_type, audience, channel) do update
    set enabled = excluded.enabled, template_key = coalesce(excluded.template_key, public.notification_preferences.template_key),
        recipient_phone = coalesce(excluded.recipient_phone, public.notification_preferences.recipient_phone), updated_at = now();
  perform private.audit(p_tenant_id, 'notification.preference.set', 'notification_preference', p_event_type || ':' || p_audience, jsonb_build_object('enabled', p_enabled), p_actor, 'staff');
end $$;

create function public.admin_bridges_overview(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'attendance_adms');
  return jsonb_build_object(
    'devices', coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at) from (
        select x.id, x.serial_number, x.name, x.status, x.key_version, x.firmware, x.last_seen_at, x.created_at
          from public.adms_devices x where x.tenant_id = p_tenant_id) d), '[]'::jsonb),
    'punches_today', (select count(*) from public.attendance_punches p where p.tenant_id = p_tenant_id and (p.punched_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date));
end $$;

create function public.admin_transport_overview(p_tenant_id uuid, p_as_of date default current_date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'transport_compliance');
  return jsonb_build_object(
    'summary', public.transport_compliance_summary(p_tenant_id, p_as_of),
    'vehicles', coalesce((select jsonb_agg(to_jsonb(v) order by v.reg_no) from (
        select x.id, x.reg_no, x.contractor_name, x.route_label, x.seats from public.transport_vehicles x where x.tenant_id = p_tenant_id and x.active) v), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(to_jsonb(s) order by s.role, s.full_name) from (
        select x.id, x.role, x.full_name, x.gender, x.vehicle_id, x.heavy_vehicle_since from public.transport_staff x where x.tenant_id = p_tenant_id and x.active) s), '[]'::jsonb),
    'documents', coalesce((select jsonb_agg(to_jsonb(d) order by d.expires_on) from (
        select t.id, t.doc_type::text as doc_type, t.vehicle_id, t.staff_id, coalesce(v.reg_no, st.full_name) as subject, t.expires_on, (t.expires_on - p_as_of) as days_left
          from public.transport_documents t
          left join public.transport_vehicles v on v.tenant_id = t.tenant_id and v.id = t.vehicle_id
          left join public.transport_staff st on st.tenant_id = t.tenant_id and st.id = t.staff_id
         where t.tenant_id = p_tenant_id) d), '[]'::jsonb),
    'partners', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at) from (
        select x.id, x.name, x.status, x.key_version, x.last_seen_at, x.created_at from public.transport_partners x where x.tenant_id = p_tenant_id) p), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Teachers: attendance exceptions only (no plugin: it is core school data and carries no fee / consent information)
-- ---------------------------------------------------------------------------------------------------------------------
create function public.admin_attendance_anomalies(p_tenant_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.absent_days desc, x.full_name), '[]'::jsonb) from (
    select a.student_id, s.full_name, s.class_label, s.section, a.absent_days
      from public.pulse_attendance_anomalies a join public.students s on s.tenant_id = a.tenant_id and s.id = a.student_id
     where a.tenant_id = p_tenant_id limit 50) x;
$$;

-- Privileges: service_role only.
revoke all on function public.admin_fee_overview(uuid, text, date, integer) from public, anon, authenticated;
grant execute on function public.admin_fee_overview(uuid, text, date, integer) to service_role;
revoke all on function public.admin_tally_overview(uuid) from public, anon, authenticated;
grant execute on function public.admin_tally_overview(uuid) to service_role;
revoke all on function public.admin_leads(uuid, integer) from public, anon, authenticated;
grant execute on function public.admin_leads(uuid, integer) to service_role;
revoke all on function public.admin_cbse_overview(uuid, date) from public, anon, authenticated;
grant execute on function public.admin_cbse_overview(uuid, date) to service_role;
revoke all on function public.admin_dpdp_overview(uuid, date) from public, anon, authenticated;
grant execute on function public.admin_dpdp_overview(uuid, date) to service_role;
revoke all on function public.cbse_disclosure_save(uuid, text, text, text, text, text, boolean, date, date, uuid) from public, anon, authenticated;
grant execute on function public.cbse_disclosure_save(uuid, text, text, text, text, text, boolean, date, date, uuid) to service_role;
revoke all on function public.admin_whatsapp_overview(uuid) from public, anon, authenticated;
grant execute on function public.admin_whatsapp_overview(uuid) to service_role;
revoke all on function public.notification_pref_set(uuid, text, text, boolean, text, text, uuid) from public, anon, authenticated;
grant execute on function public.notification_pref_set(uuid, text, text, boolean, text, text, uuid) to service_role;
revoke all on function public.admin_bridges_overview(uuid) from public, anon, authenticated;
grant execute on function public.admin_bridges_overview(uuid) to service_role;
revoke all on function public.admin_transport_overview(uuid, date) from public, anon, authenticated;
grant execute on function public.admin_transport_overview(uuid, date) to service_role;
revoke all on function public.admin_attendance_anomalies(uuid) from public, anon, authenticated;
grant execute on function public.admin_attendance_anomalies(uuid) to service_role;
