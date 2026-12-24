-- Module 4, part 4: the intelligence feed. Person-free aggregates and coverage facts that the deterministic insight rules (lib/modules/family-guardian/insights.ts)
-- evaluate. No scores are computed here and nothing is written to a family record: insights are recommendations that a leader acts on through the normal maker-checker RPCs.
-- The only identifiers returned are guardian / student ids for the few outliers a leader needs to review (no names, no contact details, no free text).

create function public.fam_intel_feed(p_tenant_id uuid, p_actor_user_id uuid, p_as_of date, p_window_days integer) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_w integer := coalesce(p_window_days, 7); v_asof date := coalesce(p_as_of, current_date); v_from timestamptz; v_to timestamptz; v_active integer;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if v_w < 1 or v_w > 90 then raise exception 'window must be 1-90 days' using errcode = '22003'; end if;
  v_to := (v_asof + 1)::timestamptz; v_from := v_to - make_interval(days => v_w);
  select count(*) into v_active from public.students where tenant_id = p_tenant_id and status = 'active';
  return jsonb_build_object(
    'contract', 'family-intel-feed.v1', 'as_of', v_asof, 'window_days', v_w,
    'coverage', jsonb_build_object(
      'active_students', v_active,
      'links_total', (select count(*) from public.student_guardians where tenant_id = p_tenant_id),
      'active_notices', (select count(*) from public.fam_consent_notices where tenant_id = p_tenant_id and status = 'active'),
      'decisions_in_window', (select count(*) from public.fam_access_log where tenant_id = p_tenant_id and created_at >= v_from and created_at < v_to),
      'baseline_days_with_decisions', (select count(distinct created_at::date) from public.fam_access_log where tenant_id = p_tenant_id and created_at >= v_from - interval '28 days' and created_at < v_from),
      'last_activity_at', (select max(t) from (select max(updated_at) t from public.student_guardians where tenant_id = p_tenant_id union all select max(created_at) from public.fam_access_log where tenant_id = p_tenant_id union all select max(created_at) from public.fam_consents where tenant_id = p_tenant_id) x)),
    'links', jsonb_build_object(
      'pending', (select count(*) from public.student_guardians where tenant_id = p_tenant_id and verification_status = 'pending'),
      'pending_oldest_days', (select coalesce(max(extract(day from v_to - created_at)), 0) from public.student_guardians where tenant_id = p_tenant_id and verification_status = 'pending'),
      'pending_over_7_days', (select count(*) from public.student_guardians where tenant_id = p_tenant_id and verification_status = 'pending' and created_at < v_to - interval '7 days'),
      'disputed', (select count(*) from public.student_guardians where tenant_id = p_tenant_id and verification_status = 'disputed'),
      'students_without_verified_guardian', (select count(*) from public.students s where s.tenant_id = p_tenant_id and s.status = 'active' and not exists (select 1 from public.student_guardians sg where sg.tenant_id = s.tenant_id and sg.student_id = s.id and sg.verification_status = 'verified')),
      'students_without_primary', (select count(*) from public.students s where s.tenant_id = p_tenant_id and s.status = 'active' and exists (select 1 from public.student_guardians sg where sg.tenant_id = s.tenant_id and sg.student_id = s.id and sg.verification_status = 'verified')
                                    and not exists (select 1 from public.student_guardians sg where sg.tenant_id = s.tenant_id and sg.student_id = s.id and sg.is_primary and sg.verification_status = 'verified'))),
    'consent', (select coalesce(jsonb_agg(jsonb_build_object('purpose', n.purpose, 'scope_kind', n.scope_kind,
        'covered_students', (select count(*) from public.fam_consent_state st where st.tenant_id = p_tenant_id and st.purpose = n.purpose and st.status = 'granted' and (st.valid_until is null or st.valid_until > v_to)),
        'expiring_in_window', (select count(*) from public.fam_consent_state st where st.tenant_id = p_tenant_id and st.purpose = n.purpose and st.status = 'granted' and st.valid_until > v_to and st.valid_until <= v_to + make_interval(days => v_w)),
        'revoked_in_window', (select count(*) from public.fam_consents c where c.tenant_id = p_tenant_id and c.purpose = n.purpose and c.decision = 'revoked' and c.created_at >= v_from and c.created_at < v_to),
        'pending_requests', (select count(*) from public.fam_consent_requests r where r.tenant_id = p_tenant_id and r.purpose = n.purpose and r.status = 'pending'),
        'expired_requests_in_window', (select count(*) from public.fam_consent_requests r where r.tenant_id = p_tenant_id and r.purpose = n.purpose and r.status = 'expired' and r.created_at >= v_from))), '[]'::jsonb)
        from public.fam_consent_notices n where n.tenant_id = p_tenant_id and n.status = 'active'),
    'acks', jsonb_build_object(
      'awaiting', (select count(*) from public.fam_dispatches where tenant_id = p_tenant_id and ack_state = 'awaiting'),
      'overdue', (select count(*) from public.fam_dispatches where tenant_id = p_tenant_id and ack_state = 'overdue'),
      'acknowledged_in_window', (select count(*) from public.fam_dispatches where tenant_id = p_tenant_id and ack_state = 'acknowledged' and acked_at >= v_from and acked_at < v_to)),
    'portal', jsonb_build_object(
      'denied_in_window', (select count(*) from public.fam_access_log where tenant_id = p_tenant_id and decision = 'deny' and category <> 'pickup' and created_at >= v_from and created_at < v_to),
      'baseline_daily_denials', (select coalesce(jsonb_agg(n order by d), '[]'::jsonb) from (
          select gs.d, (select count(*) from public.fam_access_log l where l.tenant_id = p_tenant_id and l.decision = 'deny' and l.category <> 'pickup' and l.created_at::date = gs.d) n
            from generate_series((v_from - interval '28 days')::date, (v_from - interval '1 day')::date, interval '1 day') g(ts) cross join lateral (select g.ts::date d) gs) x),
      'outlier_guardians', (select coalesce(jsonb_agg(jsonb_build_object('guardian_id', guardian_id, 'denials', n, 'distinct_students', s, 'unlinked_attempts', u) order by n desc), '[]'::jsonb) from (
          select guardian_id, count(*) n, count(distinct student_id) s, count(*) filter (where reason = 'no_link') u from public.fam_access_log
           where tenant_id = p_tenant_id and decision = 'deny' and guardian_id is not null and category <> 'pickup' and created_at >= v_from and created_at < v_to group by guardian_id having count(*) >= 3 order by count(*) desc limit 5) x)),
    'pickup', jsonb_build_object(
      'checks_in_window', (select count(*) from public.fam_access_log where tenant_id = p_tenant_id and category = 'pickup' and created_at >= v_from and created_at < v_to),
      'denied_students', (select coalesce(jsonb_agg(jsonb_build_object('student_id', student_id, 'denials', n, 'restricted_denials', r) order by r desc, n desc), '[]'::jsonb) from (
          select student_id, count(*) n, count(*) filter (where reason in ('restricted_by_order','protective_hold','nominator_restricted','pickup_not_allowed','link_suspended')) r from public.fam_access_log
           where tenant_id = p_tenant_id and category = 'pickup' and decision = 'deny' and created_at >= v_from and created_at < v_to group by student_id having count(*) >= 1 order by 3 desc, 2 desc limit 5) x)),
    'custody', jsonb_build_object(
      'active_orders', (select count(*) from public.fam_custody_orders where tenant_id = p_tenant_id and status in ('active','ending_requested')),
      'ending_within_30_days', (select count(*) from public.fam_custody_orders where tenant_id = p_tenant_id and status in ('active','ending_requested') and effective_to between v_asof and v_asof + 30),
      'past_end_date_not_closed', (select count(*) from public.fam_custody_orders where tenant_id = p_tenant_id and status in ('active','ending_requested') and effective_to < v_asof)),
    'cases', jsonb_build_object(
      'open', (select count(*) from public.fam_cases where tenant_id = p_tenant_id and status <> 'resolved'),
      'open_over_14_days', (select count(*) from public.fam_cases where tenant_id = p_tenant_id and status <> 'resolved' and created_at < v_to - interval '14 days'),
      'holds_open', (select count(*) from public.fam_cases where tenant_id = p_tenant_id and status <> 'resolved' and protective_hold),
      'escalated_unacknowledged', (select count(*) from public.fam_cases where tenant_id = p_tenant_id and handoff_status in ('pending','claimed'))),
    'duplicates', jsonb_build_object('open_candidates', (select count(*) from public.fam_duplicate_candidates where tenant_id = p_tenant_id and status = 'open')));
end $$;
revoke all on function public.fam_intel_feed(uuid, uuid, date, integer) from public, anon, authenticated;
grant execute on function public.fam_intel_feed(uuid, uuid, date, integer) to service_role;

-- Publishes a summary (counts per rule, never evidence rows) to the shared intelligence platform as a versioned event. Idempotent per day and window.
create function public.publish_fam_insights(p_tenant_id uuid, p_actor_user_id uuid, p_as_of date, p_summary jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if private.fam_jt(p_summary) <> 'object' or length(p_summary::text) > 4000 then raise exception 'invalid summary' using errcode = '22023'; end if;
  v_id := public.emit_domain_event(p_tenant_id, 'family.insights.generated', jsonb_build_object('contract', 'family-insights.v1', 'as_of', p_as_of) || p_summary, 'fam-insights:' || p_as_of::text);
  return jsonb_build_object('status', case when v_id is null then 'already_published' else 'published' end);
end $$;
revoke all on function public.publish_fam_insights(uuid, uuid, date, jsonb) from public, anon, authenticated;
grant execute on function public.publish_fam_insights(uuid, uuid, date, jsonb) to service_role;

-- Parent-portal reads, scoped by the same access decision as everything else. A guardian sees only what their verified link and category grants allow.
create function public.list_my_family_items(p_tenant_id uuid, p_actor_user_id uuid, p_what text, p_student_id uuid, p_limit integer) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_gid uuid; v_lim integer := coalesce(p_limit, 50); v_out jsonb;
begin
  if v_lim < 1 or v_lim > 200 then raise exception 'limit must be 1-200' using errcode = '22003'; end if;
  if p_what not in ('consents','requests','notices','access_history','pickup','emergency') then raise exception 'unknown list' using errcode = '22023'; end if;
  select g.id into v_gid from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p_actor_user_id and g.status = 'active';
  if v_gid is null or not private.fam_has_role(p_tenant_id, p_actor_user_id, array['parent']) then return '[]'::jsonb; end if;
  if p_what in ('notices','access_history') then
    if p_what = 'notices' then
      select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_out from (select id, kind, template_key, student_id, status, ack_state, ack_deadline, acked_at, created_at from public.fam_dispatches
        where tenant_id = p_tenant_id and guardian_id = v_gid and status <> 'suppressed' order by created_at desc limit v_lim) x;
    else
      select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_out from (select student_id, category, purpose, decision, created_at from public.fam_access_log
        where tenant_id = p_tenant_id and guardian_id = v_gid order by created_at desc limit v_lim) x;
    end if;
    return v_out;
  end if;
  if p_student_id is null then raise exception 'a student is required' using errcode = '22023'; end if;
  if private.fam_access_reason(p_tenant_id, p_student_id, v_gid, case p_what when 'pickup' then 'pickup' when 'emergency' then 'emergency' else 'basic' end, 'access') <> 'allowed' then return '[]'::jsonb; end if;
  if p_what = 'consents' then
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_out from (select purpose, scope_ref, status, valid_until, notice_version, updated_at from public.fam_consent_state
      where tenant_id = p_tenant_id and student_id = p_student_id order by purpose, scope_ref limit v_lim) x;
  elsif p_what = 'requests' then
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_out from (select id, purpose, scope_ref, status, expires_at, created_at from public.fam_consent_requests
      where tenant_id = p_tenant_id and student_id = p_student_id and guardian_id = v_gid order by created_at desc limit v_lim) x;
  elsif p_what = 'pickup' then
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_out from (select id, person_name, relationship, valid_from, valid_to, status from public.fam_pickup_authorizations
      where tenant_id = p_tenant_id and student_id = p_student_id order by created_at desc limit v_lim) x;
  else
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_out from (select id, full_name, phone, relationship, priority from public.fam_emergency_contacts
      where tenant_id = p_tenant_id and student_id = p_student_id and status = 'active' order by priority limit v_lim) x;
  end if;
  return v_out;
end $$;
revoke all on function public.list_my_family_items(uuid, uuid, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.list_my_family_items(uuid, uuid, text, uuid, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Least privilege: every write to a fam_ table goes through a SECURITY DEFINER function owned by the migration role.
-- The service role (and so any stolen server key) can read the tables but cannot insert, update, delete or truncate them directly,
-- which keeps the consent ledger, link history, case history and access log tamper-resistant.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename like 'fam\_%' loop
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from service_role, public, anon, authenticated', t);
    execute format('grant select on public.%I to service_role', t);
  end loop;
end $$;
