-- Module 16 (Library) x Modules 17, 18, 25 and 28: campus scope, acquisition through procurement, notifications, documents, read models.
--
-- Version 028910 on purpose: it needs the Module 28 campus tables and helpers (028001..028003), the Module 17 procurement tables and
-- campus guards (017xxx, 028901/028902), the Module 18 template table and event pipeline (018001/018002) and Module 25 reference format.
-- It is additive: no Module 16 table is dropped, no Module 16 function body is changed except where named below
--   * private.library_require_actor      now also records WHO is acting for the rest of the transaction (library.actor), so the guards below can see them
--   * library_search_v1                   now filters by campus
--   * library_acquisition_receive_v1      now allows several receipts per goods-receipt line (partial deliveries), bounded by the accepted quantity
--
-- Campus rule (Module 28's, reused and never re-derived):
--   school-wide people touch everything, including records with no campus (every record that existed before this migration);
--   campus-scoped people touch only their own campuses' records and never records with no campus;
--   a suspended campus can be read and not written (P0409); a wrong campus is 42501;
--   parents and students are "self only": they act on their own and their children's records, and a borrower must belong to the library's campus.
--
-- What "a library" is: a book row (a title in one campus's collection). Its copies, loans, reservations, licences, stocktakes, discrepancies, fine
-- disputes, fine collections and acquisition requests take the book's campus when they are written and keep it (history does not move when a
-- book is later assigned elsewhere). A school-level book (campus_id null) is shared catalogue stock held by the school.

-- ---------------------------------------------------------------------------
-- 0. Who is acting (set by every library writer through library_require_actor, transaction-local)
-- ---------------------------------------------------------------------------
create or replace function private.library_require_actor(p_tenant_id uuid, p_actor_id uuid, p_roles text[]) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text;
begin
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active';
  if v_role is null or (p_roles is not null and not (v_role = any(p_roles))) then
    raise exception 'active authorized library membership required' using errcode = '42501';
  end if;
  perform set_config('library.actor', p_actor_id::text, true);
  return v_role;
end $$;
revoke all on function private.library_require_actor(uuid, uuid, text[]) from public, anon, authenticated;

create function private.library_actor() returns uuid language sql stable set search_path = '' as $$
  select nullif(current_setting('library.actor', true), '')::uuid
$$;
revoke all on function private.library_actor() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Campus columns
-- ---------------------------------------------------------------------------
alter table public.library_acquisition_requests add column close_reason text;
alter table public.library_acquisition_requests drop constraint library_acquisition_requests_status_check;
alter table public.library_acquisition_requests add constraint library_acquisition_requests_status_check check (status in ('pending', 'partially_received', 'received', 'closed'));
alter table public.library_acquisition_requests add constraint library_acquisition_requests_close_check check ((status = 'closed') = (close_reason is not null));
alter table public.library_acquisition_requests add column purpose text;
alter table public.library_acquisition_requests add column created_via text not null default 'indent' check (created_via in ('indent', 'library'));

do $$ declare t text; begin
  foreach t in array array['library_books', 'library_copies', 'library_loans', 'library_reservations', 'library_acquisition_requests', 'library_digital_licenses',
                            'library_stocktakes', 'library_stock_discrepancies', 'library_fine_disputes', 'library_fine_collections'] loop
    execute format('alter table public.%I add column if not exists campus_id uuid', t);
    execute format('alter table public.%I add constraint %I foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id) on delete restrict', t, t || '_campus_fk');
    execute format('create index %I on public.%I (tenant_id, campus_id) where campus_id is not null', t || '_campus_idx', t);
  end loop;
end $$;
create index library_loans_due_idx on public.library_loans (tenant_id, due_on) where status = 'issued';

-- ---------------------------------------------------------------------------
-- 2. One resolver: which campus does this record belong to? NULL = not found; otherwise a one-element array whose element may be NULL (school level)
-- ---------------------------------------------------------------------------
create function private.library_campuses_of(p_kind text, p_tenant uuid, p_id uuid) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare v_a uuid; v_found boolean := false;
begin
  if p_kind = 'school' then return array[null::uuid]; end if;
  if p_id is null then return null; end if;
  case p_kind
    when 'book'        then select true, x.campus_id into v_found, v_a from public.library_books x where x.tenant_id = p_tenant and x.id = p_id;
    when 'copy'        then select true, x.campus_id into v_found, v_a from public.library_copies x where x.tenant_id = p_tenant and x.id = p_id;
    when 'loan'        then select true, x.campus_id into v_found, v_a from public.library_loans x where x.tenant_id = p_tenant and x.id = p_id;
    when 'reservation' then select true, x.campus_id into v_found, v_a from public.library_reservations x where x.tenant_id = p_tenant and x.id = p_id;
    when 'acquisition' then select true, x.campus_id into v_found, v_a from public.library_acquisition_requests x where x.tenant_id = p_tenant and x.id = p_id;
    when 'acquisition_item' then select true, r.campus_id into v_found, v_a from public.library_acquisition_items x join public.library_acquisition_requests r on r.tenant_id = x.tenant_id and r.id = x.request_id where x.tenant_id = p_tenant and x.id = p_id;
    when 'license'     then select true, x.campus_id into v_found, v_a from public.library_digital_licenses x where x.tenant_id = p_tenant and x.id = p_id;
    when 'discrepancy' then select true, x.campus_id into v_found, v_a from public.library_stock_discrepancies x where x.tenant_id = p_tenant and x.id = p_id;
    when 'dispute'     then select true, x.campus_id into v_found, v_a from public.library_fine_disputes x where x.tenant_id = p_tenant and x.id = p_id;
    when 'collection'  then select true, x.campus_id into v_found, v_a from public.library_fine_collections x where x.tenant_id = p_tenant and x.id = p_id;
    else raise exception 'invalid_kind' using errcode = '22023';
  end case;
  if v_found is not true then return null; end if;
  return array[v_a];
end $$;
revoke all on function private.library_campuses_of(text, uuid, uuid) from public, anon, authenticated;
grant execute on function private.library_campuses_of(text, uuid, uuid) to service_role;

-- The campuses a parent's children or a student themself belong to today (for reading the catalogue directly).
create function private.library_self_campuses(p_tenant uuid, p_user uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct c) filter (where c is not null), '{}') from (
    select private.mc_campus_on(p_tenant, s.id, current_date) as c from public.students s where s.tenant_id = p_tenant and s.user_id = p_user
    union all
    select private.mc_campus_on(p_tenant, sg.student_id, current_date) from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
     where sg.tenant_id = p_tenant and g.user_id = p_user
  ) x;
$$;
revoke all on function private.library_self_campuses(uuid, uuid) from public, anon, authenticated;
grant execute on function private.library_self_campuses(uuid, uuid) to service_role;

-- A person's scope in one value, computed once per call: { role, mode, campus_ids, suspended_ids }.
create function private.library_scope(p_tenant uuid, p_actor uuid) returns jsonb
language sql stable security definer set search_path = '' as $$ select private.campus_scope_state(p_tenant, p_actor) $$;
revoke all on function private.library_scope(uuid, uuid) from public, anon, authenticated;
grant execute on function private.library_scope(uuid, uuid) to service_role;

-- May a person with this scope read a record of this campus? self-only people are not limited here (their own-record policies do that).
create function private.library_scope_allows(p_scope jsonb, p_campus uuid, p_self_ok boolean default true) returns boolean
language sql immutable set search_path = '' as $$
  select case p_scope->>'mode'
    when 'school_wide' then true
    when 'scoped' then p_campus is not null and (p_scope->'campus_ids') ? p_campus::text
    when 'self_only' then p_self_ok
    else false end
$$;
revoke all on function private.library_scope_allows(jsonb, uuid, boolean) from public, anon, authenticated;
grant execute on function private.library_scope_allows(jsonb, uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Guards (triggers, so every write path is covered, including ones that do not exist yet)
-- ---------------------------------------------------------------------------
create function private.library_campus_write_guard(p_tenant uuid, p_campus uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_actor uuid := private.library_actor(); v jsonb;
begin
  if v_actor is null then return; end if;           -- a system job carries no person
  v := private.campus_scope_state(p_tenant, v_actor);
  if v->>'mode' = 'self_only' then return; end if;  -- borrowers act on their own records; the borrower rule below covers their campus
  if not private.campus_allows_user(p_tenant, v_actor, p_campus) then raise exception 'campus_scope: this user may not act on that campus' using errcode = '42501'; end if;
  if p_campus is not null and (v->'suspended_ids') ? p_campus::text then raise exception 'campus_suspended' using errcode = 'P0409'; end if;
end $$;
revoke all on function private.library_campus_write_guard(uuid, uuid) from public, anon, authenticated;
grant execute on function private.library_campus_write_guard(uuid, uuid) to service_role;

-- A borrower belongs to the library they borrow from: a student is placed at the campus; a staff member's own scope must include it.
create function private.library_borrower_campus_check(p_tenant uuid, p_campus uuid, p_student uuid, p_staff uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_c uuid; v_user uuid; v jsonb;
begin
  if p_campus is null then return; end if;
  if p_student is not null then
    v_c := private.mc_campus_on(p_tenant, p_student, current_date);
    if v_c is distinct from p_campus then raise exception 'campus_scope: the student belongs to a different campus than this library' using errcode = '42501'; end if;
  elsif p_staff is not null then
    select user_id into v_user from public.staff_profiles where tenant_id = p_tenant and id = p_staff;
    if v_user is not null then
      v := private.campus_scope_state(p_tenant, v_user);
      if v->>'mode' = 'scoped' and not ((v->'campus_ids') ? p_campus::text) then raise exception 'campus_scope: the staff member belongs to a different campus than this library' using errcode = '42501'; end if;
      if v->>'mode' in ('none', 'unresolved') then raise exception 'campus_scope: the staff member has no campus access' using errcode = '42501'; end if;
    end if;
  end if;
end $$;
revoke all on function private.library_borrower_campus_check(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.library_borrower_campus_check(uuid, uuid, uuid, uuid) to service_role;

-- Insert: take the parent's campus (never the caller's word for it) and check the person.
create function private.library_campus_stamp() returns trigger language plpgsql security definer set search_path = '' as $$
declare v uuid; v_found boolean := false; v_bid uuid;
begin
  if tg_table_name = 'library_books' then
    null;                                                                        -- the book carries the campus it was created at (library_book_create_v1)
  elsif tg_table_name = 'library_acquisition_requests' then
    select true, i.campus_id into v_found, v from public.purchase_indents i where i.tenant_id = new.tenant_id and i.id = new.procurement_indent_id;
    new.campus_id := case when v_found is true then v else null end;
  elsif tg_table_name in ('library_fine_disputes', 'library_fine_collections') then
    select true, l.campus_id into v_found, v from public.library_loans l where l.tenant_id = new.tenant_id and l.id = new.loan_id;
    new.campus_id := case when v_found is true then v else null end;
  else
    v_bid := new.book_id;
    select true, b.campus_id into v_found, v from public.library_books b where b.tenant_id = new.tenant_id and b.id = v_bid;
    new.campus_id := case when v_found is true then v else null end;
  end if;
  perform private.library_campus_write_guard(new.tenant_id, new.campus_id);
  if tg_table_name in ('library_loans', 'library_reservations') then
    perform private.library_borrower_campus_check(new.tenant_id, new.campus_id, new.student_id, new.staff_id);
  end if;
  return new;
end $$;
revoke all on function private.library_campus_stamp() from public, anon, authenticated;

-- Update: the campus is fixed once set (null -> value is how a school-level record is assigned), and a person may only change a record of their campus.
create function private.library_campus_update_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.campus_id is not null and new.campus_id is distinct from old.campus_id then raise exception 'the campus of a library record cannot be changed' using errcode = '22023'; end if;
  perform private.library_campus_write_guard(old.tenant_id, old.campus_id);
  return new;
end $$;
revoke all on function private.library_campus_update_guard() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['library_books', 'library_copies', 'library_loans', 'library_reservations', 'library_acquisition_requests', 'library_digital_licenses',
                            'library_stocktakes', 'library_stock_discrepancies', 'library_fine_disputes', 'library_fine_collections'] loop
    execute format('create trigger %I before insert on public.%I for each row execute function private.library_campus_stamp()', t || '_campus_stamp', t);
  end loop;
  -- updates are guarded where a person changes a record (not on the append-only evidence tables)
  foreach t in array array['library_books', 'library_copies', 'library_loans', 'library_reservations', 'library_acquisition_requests', 'library_digital_licenses', 'library_stock_discrepancies', 'library_fine_disputes', 'library_fine_collections'] loop
    execute format('create trigger %I before update on public.%I for each row execute function private.library_campus_update_guard()', t || '_campus_update', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Direct client reads (never the service layer): the same rule as a restrictive policy
-- ---------------------------------------------------------------------------
create function private.library_campus_read_ok(p_tenant uuid, p_campus uuid, p_catalogue boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v jsonb;
begin
  if v_uid is null then return false; end if;
  v := private.campus_scope_state(p_tenant, v_uid);
  if v->>'mode' = 'self_only' and p_catalogue then return p_campus is null or p_campus = any (private.library_self_campuses(p_tenant, v_uid)); end if;
  return private.library_scope_allows(v, p_campus, true);
end $$;
revoke all on function private.library_campus_read_ok(uuid, uuid, boolean) from public, anon;
grant execute on function private.library_campus_read_ok(uuid, uuid, boolean) to authenticated, service_role;

do $$ declare t text; begin
  foreach t in array array['library_books', 'library_copies'] loop
    execute format('create policy %I on public.%I as restrictive for select to authenticated using (private.library_campus_read_ok(tenant_id, campus_id, true))', t || '_campus_scope', t);
  end loop;
  foreach t in array array['library_loans', 'library_reservations', 'library_acquisition_requests', 'library_digital_licenses', 'library_stocktakes', 'library_stock_discrepancies', 'library_fine_disputes', 'library_fine_collections'] loop
    execute format('create policy %I on public.%I as restrictive for select to authenticated using (private.library_campus_read_ok(tenant_id, campus_id, false))', t || '_campus_scope', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. The decision and the choices, for the service layer
-- ---------------------------------------------------------------------------
create function public.library_campus_authorize_v1(p_tenant uuid, p_actor uuid, p_kind text, p_id uuid, p_write boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_c uuid[]; v jsonb; v_ok boolean; v_susp boolean := false;
begin
  v_c := private.library_campuses_of(p_kind, p_tenant, p_id);
  if v_c is null then return jsonb_build_object('found', false, 'allowed', false, 'reason', 'not_found'); end if;
  v := private.campus_scope_state(p_tenant, p_actor);
  if v->>'mode' = 'self_only' then
    v_ok := not p_write and (v_c[1] is null or v_c[1] = any (private.library_self_campuses(p_tenant, p_actor)));
  else
    v_ok := private.campus_allows_user(p_tenant, p_actor, v_c[1]);
    if v_ok and p_write and v_c[1] is not null and (v->'suspended_ids') ? v_c[1]::text then v_susp := true; end if;
  end if;
  return jsonb_build_object('found', true, 'allowed', v_ok and not v_susp, 'reason', case when not v_ok then 'campus_scope' when v_susp then 'campus_suspended' else null end, 'campus_ids', to_jsonb(v_c));
end $$;
revoke all on function public.library_campus_authorize_v1(uuid, uuid, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.library_campus_authorize_v1(uuid, uuid, text, uuid, boolean) to service_role;

create function public.library_campus_choices_v1(p_tenant uuid, p_actor uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'status', c.status, 'is_primary', c.is_primary) order by c.is_primary desc, c.code), '[]'::jsonb)
    from public.campuses c where c.tenant_id = p_tenant and c.status <> 'closed' and private.campus_allows_user(p_tenant, p_actor, c.id);
$$;
revoke all on function public.library_campus_choices_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_campus_choices_v1(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Books are created through a function (so the campus and the person are checked in the database, and the service role no longer inserts)
-- ---------------------------------------------------------------------------
create function public.library_book_create_v1(p_tenant_id uuid, p_actor_id uuid, p_campus uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_row public.library_books%rowtype; v_total integer; v_isbn text; v_prefix text;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  if jsonb_typeof(p_data) <> 'object' then raise exception 'book details are required' using errcode = '22023'; end if;
  if p_campus is not null and not private.mc_campus_open_locked(p_tenant_id, p_campus, true) then raise exception 'campus_not_active' using errcode = 'P0409'; end if;
  perform private.library_campus_write_guard(p_tenant_id, p_campus);
  v_total := coalesce(nullif(p_data->>'total_copies', '')::integer, 1);
  insert into public.library_books (tenant_id, campus_id, isbn, accession_prefix, title, author, publisher, category, language, shelf_location, total_copies, available_copies, is_reference_only, digital_storage_key)
  values (p_tenant_id, p_campus, nullif(btrim(p_data->>'isbn'), ''), nullif(btrim(p_data->>'accession_prefix'), ''), btrim(p_data->>'title'), btrim(p_data->>'author'), nullif(btrim(p_data->>'publisher'), ''),
          p_data->>'category', coalesce(nullif(btrim(p_data->>'language'), ''), 'en'), nullif(btrim(p_data->>'shelf_location'), ''), v_total,
          coalesce(nullif(p_data->>'available_copies', '')::integer, v_total), coalesce((p_data->>'is_reference_only')::boolean, false), nullif(btrim(p_data->>'digital_storage_key'), ''))
  returning * into v_row;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.book.created', 'library_books', v_row.id::text, jsonb_build_object('campus_id', p_campus, 'title', v_row.title));
  return to_jsonb(v_row);
end $$;
revoke all on function public.library_book_create_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.library_book_create_v1(uuid, uuid, uuid, jsonb) to service_role;

-- A school-level book is assigned to a campus once, by a school manager. Its copies and its open records follow it; closed history stays school-level.
create function public.library_book_campus_set_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid, p_campus uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_old uuid; v_found boolean := false; v_n integer := 0;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']);
  if p_campus is null then raise exception 'choose a campus' using errcode = '22023'; end if;
  if not private.mc_can_admin(p_tenant_id, p_actor_id, p_campus) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.mc_campus_open_locked(p_tenant_id, p_campus, true) then raise exception 'campus_not_active' using errcode = 'P0409'; end if;
  select true, campus_id into v_found, v_old from public.library_books where tenant_id = p_tenant_id and id = p_book_id for update;
  if v_found is not true then raise exception 'book not found' using errcode = 'P0404'; end if;
  if v_old is not null then raise exception 'this book already belongs to a campus' using errcode = 'P0409'; end if;
  -- every borrower with an open loan or live reservation must already belong to the campus, or the assignment would orphan them
  if exists (select 1 from public.library_loans l where l.tenant_id = p_tenant_id and l.book_id = p_book_id and l.status = 'issued' and l.student_id is not null and private.mc_campus_on(p_tenant_id, l.student_id, current_date) is distinct from p_campus)
     or exists (select 1 from public.library_reservations r where r.tenant_id = p_tenant_id and r.book_id = p_book_id and r.status in ('queued', 'ready_for_pickup') and r.student_id is not null and private.mc_campus_on(p_tenant_id, r.student_id, current_date) is distinct from p_campus) then
    raise exception 'students from other campuses still hold or wait for this book' using errcode = 'P0409';
  end if;
  update public.library_books set campus_id = p_campus, updated_at = now() where tenant_id = p_tenant_id and id = p_book_id;
  update public.library_copies set campus_id = p_campus where tenant_id = p_tenant_id and book_id = p_book_id and campus_id is null;
  update public.library_loans set campus_id = p_campus where tenant_id = p_tenant_id and book_id = p_book_id and campus_id is null and status = 'issued';
  update public.library_reservations set campus_id = p_campus where tenant_id = p_tenant_id and book_id = p_book_id and campus_id is null and status in ('queued', 'ready_for_pickup');
  update public.library_digital_licenses set campus_id = p_campus where tenant_id = p_tenant_id and book_id = p_book_id and campus_id is null;
  update public.library_stock_discrepancies set campus_id = p_campus where tenant_id = p_tenant_id and book_id = p_book_id and campus_id is null;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.book.campus_set', 'library_books', p_book_id::text, jsonb_build_object('campus_id', p_campus));
  return jsonb_build_object('id', p_book_id, 'campus_id', p_campus);
end $$;
revoke all on function public.library_book_campus_set_v1(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_book_campus_set_v1(uuid, uuid, uuid, uuid) to service_role;

-- The catalogue search honours the campus: a campus-scoped person sees their campuses' books (and no school-level ones); a student or parent sees
-- their campus's books and the school's shared ones; an optional filter narrows to one campus.
drop function public.library_search_v1(uuid, uuid, text, text, integer, integer);
create function public.library_search_v1(p_tenant_id uuid, p_actor_id uuid, p_query text default null, p_category text default null, p_limit integer default 50, p_offset integer default 0, p_campus uuid default null)
returns setof public.library_books language plpgsql stable security definer set search_path = '' as $$
declare v_query text := nullif(btrim(p_query), ''); v jsonb; v_self uuid[] := '{}';
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, null);
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  if v->>'mode' = 'self_only' then v_self := private.library_self_campuses(p_tenant_id, p_actor_id); end if;
  return query
    select b.* from public.library_books b
    where b.tenant_id = p_tenant_id and (p_category is null or b.category = p_category)
      and (p_campus is null or b.campus_id = p_campus)
      and (case v->>'mode' when 'school_wide' then true when 'scoped' then b.campus_id is not null and (v->'campus_ids') ? b.campus_id::text
                           when 'self_only' then b.campus_id is null or b.campus_id = any (v_self) else false end)
      and (v_query is null
        or to_tsvector('simple', coalesce(b.title, '') || ' ' || coalesce(b.author, '') || ' ' || coalesce(b.publisher, '') || ' ' || coalesce(b.edition, '') || ' ' ||
             coalesce(b.classification_code, '') || ' ' || array_to_string(b.authors, ' ') || ' ' || array_to_string(b.subjects, ' ')) @@ plainto_tsquery('simple', v_query)
        or b.isbn ilike '%' || replace(replace(v_query, '%', ''), '_', '') || '%'
        or b.title ilike '%' || replace(replace(v_query, '%', ''), '_', '') || '%'
        or b.author ilike '%' || replace(replace(v_query, '%', ''), '_', '') || '%')
    order by b.title, b.id
    limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0);
end $$;
revoke all on function public.library_search_v1(uuid, uuid, text, text, integer, integer, uuid) from public, anon, authenticated;
grant execute on function public.library_search_v1(uuid, uuid, text, text, integer, integer, uuid) to service_role;

-- ===========================================================================
-- Part 2. Module 17: library acquisition -> purchase indent -> purchase order -> goods receipt -> library stock
-- ===========================================================================
-- The existing relationships are untouched: library_acquisition_requests -> purchase_indents (tenant_id, id), library_acquisition_items ->
-- purchase_indent_lines (tenant_id, id), library_acquisition_receipts -> goods_receipt_lines (tenant_id, id). What changes:
--   * a library can raise the indent itself (library_acquisition_propose_v1 calls Module 17's own indent function with the campus);
--   * one goods-receipt line may be received into the library in several steps (a partial delivery), never beyond its ACCEPTED quantity;
--   * rejected goods never become copies; a replacement delivery arrives as a new goods-receipt line on the same order line and is received the same way;
--   * a request that procurement cannot finish can be closed (short supply) with a reason, after which nothing more is received.

alter table public.library_acquisition_receipts add column idempotency_key text;
alter table public.library_acquisition_receipts add constraint library_acquisition_receipts_key_len check (idempotency_key is null or length(btrim(idempotency_key)) between 3 and 120);
alter table public.library_acquisition_receipts drop constraint library_acquisition_receipt_line_unique;
create index library_acquisition_receipts_line_idx on public.library_acquisition_receipts (tenant_id, goods_receipt_line_id);
create unique index library_acquisition_receipts_key_idx on public.library_acquisition_receipts (tenant_id, idempotency_key) where idempotency_key is not null;

create function public.library_acquisition_propose_v1(p_tenant_id uuid, p_actor_id uuid, p_campus uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_it jsonb; v_lines jsonb := '[]'::jsonb; v_b public.library_books%rowtype; v_campus uuid := p_campus; v_seen uuid[] := '{}'; v_ind jsonb; v_req public.library_acquisition_requests%rowtype;
  v_n integer := 0; v_lid uuid; v_code text; v_copies integer; v_price bigint; v_purpose text; v_book_campus uuid; v_items jsonb := '[]'::jsonb; v_ind_id uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  v_purpose := btrim(coalesce(p_data->>'purpose', ''));
  if length(v_purpose) < 3 or length(v_purpose) > 500 then raise exception 'say what the books are for' using errcode = '22023'; end if;
  if jsonb_typeof(p_data->'items') <> 'array' or jsonb_array_length(p_data->'items') not between 1 and 100 then raise exception 'items are required' using errcode = '22023'; end if;
  if nullif(p_data->>'financial_year_id', '') is null or (p_data->>'financial_year_id') !~ '^[0-9a-fA-F-]{36}$' then raise exception 'a financial year is required' using errcode = '22023'; end if;
  for v_it in select * from jsonb_array_elements(p_data->'items') loop
    if jsonb_typeof(v_it) <> 'object' or (v_it->>'book_id') !~ '^[0-9a-fA-F-]{36}$' or (v_it->>'copies') !~ '^[0-9]{1,5}$' or (v_it->>'unit_price_paise') !~ '^[0-9]{1,10}$' then
      raise exception 'invalid item' using errcode = '22023';
    end if;
    v_copies := (v_it->>'copies')::integer; v_price := (v_it->>'unit_price_paise')::bigint;
    if v_copies < 1 then raise exception 'invalid item' using errcode = '22023'; end if;
    if (v_it->>'book_id')::uuid = any(v_seen) then raise exception 'duplicate item' using errcode = '22023'; end if;
    v_seen := v_seen || (v_it->>'book_id')::uuid;
    select * into v_b from public.library_books where tenant_id = p_tenant_id and id = (v_it->>'book_id')::uuid;
    if not found then raise exception 'book not found' using errcode = 'P0404'; end if;
    if v_b.campus_id is not null then
      if v_book_campus is not null and v_book_campus <> v_b.campus_id then raise exception 'books from different campuses cannot share one request' using errcode = '22023'; end if;
      v_book_campus := v_b.campus_id;
    end if;
    v_code := 'LIB-' || upper(left(replace(v_b.id::text, '-', ''), 10));
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('item_name', v_b.title, 'item_code', v_code, 'quantity', v_copies, 'unit', 'pcs', 'estimated_unit_price_paise', v_price));
    v_items := v_items || jsonb_build_array(jsonb_build_object('book_id', v_b.id, 'copies', v_copies));
  end loop;
  if v_book_campus is not null then
    if v_campus is not null and v_campus <> v_book_campus then raise exception 'the request is for a different campus than the books' using errcode = '22023'; end if;
    v_campus := v_book_campus;
  end if;
  -- Module 17's own function creates the indent (its approval, budget check and numbering are unchanged); the campus travels with it.
  v_ind := public.m17_indent_create_v1(p_tenant_id, p_actor_id, jsonb_build_object('financial_year_id', p_data->>'financial_year_id', 'department_name', 'Library', 'purpose', v_purpose,
             'budget_line_id', p_data->'budget_line_id', 'lines', v_lines), v_campus);
  v_ind_id := (v_ind->>'id')::uuid;
  insert into public.library_acquisition_requests (tenant_id, procurement_indent_id, requested_by, purpose, created_via) values (p_tenant_id, v_ind_id, p_actor_id, v_purpose, 'library') returning * into v_req;
  for v_it in select * from jsonb_array_elements(v_items) loop
    v_n := v_n + 1;
    select id, item_code into v_lid, v_code from public.purchase_indent_lines where tenant_id = p_tenant_id and indent_id = v_ind_id and line_no = v_n;
    insert into public.library_acquisition_items (tenant_id, request_id, book_id, purchase_indent_line_id, item_code, requested_copies)
    values (p_tenant_id, v_req.id, (v_it->>'book_id')::uuid, v_lid, v_code, (v_it->>'copies')::integer);
  end loop;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.acquisition.proposed', 'library_acquisition_requests', v_req.id::text,
    jsonb_build_object('indent_id', v_ind_id, 'indent_no', v_ind->>'indent_no', 'campus_id', v_req.campus_id, 'books', v_n));
  begin   -- the indent's approvers hear about it through Module 17's own notification; a failure here never blocks the request
    perform public.proc_notify_scoped_v1(p_tenant_id, 'procurement.indent_pending', array['principal', 'super_admin'], null, p_actor_id,
      jsonb_build_object('indent_no', v_ind->>'indent_no', 'department', 'Library', 'amount_paise', v_ind->>'estimated_total_paise'), 'indent-pending:' || v_ind_id::text, 'indent', v_ind_id);
  exception when others then null; end;
  return to_jsonb(v_req) || jsonb_build_object('indent', v_ind);
end $$;
revoke all on function public.library_acquisition_propose_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.library_acquisition_propose_v1(uuid, uuid, uuid, jsonb) to service_role;

-- Receive accepted goods into the library. Several receipts per goods-receipt line are allowed (partial deliveries) up to the accepted quantity.
-- Lock order: book (1), then the acquisition item (6), the request, the goods-receipt line. A repeated call with the same idempotency key returns the first receipt.
drop function public.library_acquisition_receive_v1(uuid, uuid, uuid, uuid, integer, text[]);
create function public.library_acquisition_receive_v1(p_tenant_id uuid, p_actor_id uuid, p_item_id uuid, p_grn_line_id uuid, p_copies integer, p_accessions text[] default null, p_idempotency_key text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_item public.library_acquisition_items%rowtype; v_req public.library_acquisition_requests%rowtype; v_rec public.library_acquisition_receipts%rowtype; v_grn record;
  v_book_id uuid; v_i integer; v_acc text; v_shelf text; v_total_received integer; v_done boolean; v_already integer; v_title text; v_key text := nullif(btrim(p_idempotency_key), '');
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  if p_copies is null or p_copies < 1 or p_copies > 10000 or (p_accessions is not null and cardinality(p_accessions) <> p_copies) then raise exception 'invalid copy count' using errcode = '22023'; end if;
  select book_id into v_book_id from public.library_acquisition_items where tenant_id = p_tenant_id and id = p_item_id;
  if not found then raise exception 'acquisition item not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;                   -- lock 1: book
  select * into v_item from public.library_acquisition_items where tenant_id = p_tenant_id and id = p_item_id for update;     -- lock 6
  if v_key is not null then
    select * into v_rec from public.library_acquisition_receipts where tenant_id = p_tenant_id and idempotency_key = v_key;
    if found then
      if v_rec.acquisition_item_id <> p_item_id or v_rec.goods_receipt_line_id <> p_grn_line_id or v_rec.accepted_copies <> p_copies then raise exception 'this key was already used for a different receipt' using errcode = 'P0409'; end if;
      return to_jsonb(v_rec) || jsonb_build_object('replayed', true);
    end if;
  end if;
  select * into v_req from public.library_acquisition_requests where tenant_id = p_tenant_id and id = v_item.request_id for update;
  if v_req.status = 'closed' then raise exception 'this request was closed' using errcode = 'P0409'; end if;
  -- chain: GRN line -> PO line -> PO.indent_id must equal the request's indent, and item codes must match
  select gl.accepted_qty, gl.rejected_qty, pol.item_code, po.indent_id, gn.inspection_status, po.status as po_status, gn.campus_id as grn_campus into v_grn from public.goods_receipt_lines gl
    join public.goods_receipt_notes gn on gn.tenant_id = gl.tenant_id and gn.id = gl.grn_id
    join public.purchase_order_lines pol on pol.tenant_id = gl.tenant_id and pol.id = gl.po_line_id
    join public.purchase_orders po on po.tenant_id = pol.tenant_id and po.id = pol.po_id
   where gl.tenant_id = p_tenant_id and gl.id = p_grn_line_id for update of gl;                                           -- the receipt line serialises receipts against it
  if not found then raise exception 'goods receipt line not found' using errcode = 'P0404'; end if;
  if v_grn.inspection_status = 'rejected' or v_grn.po_status not in ('approved', 'partially_received', 'fully_received', 'closed') then raise exception 'goods receipt was rejected or its purchase order is not approved' using errcode = 'P0409'; end if;
  if v_grn.indent_id is distinct from v_req.procurement_indent_id or v_grn.item_code is distinct from v_item.item_code then raise exception 'goods receipt line does not belong to this acquisition' using errcode = 'P0409'; end if;
  if v_grn.grn_campus is not null and v_req.campus_id is not null and v_grn.grn_campus <> v_req.campus_id then raise exception 'campus_mismatch: the goods were received for a different campus' using errcode = '22023'; end if;
  select coalesce(sum(accepted_copies), 0) into v_already from public.library_acquisition_receipts where tenant_id = p_tenant_id and goods_receipt_line_id = p_grn_line_id;
  if p_copies > v_grn.accepted_qty - v_already then raise exception 'only % accepted copies remain on this receipt line (% rejected goods never become copies)', greatest(v_grn.accepted_qty - v_already, 0)::integer, v_grn.rejected_qty::integer using errcode = 'P0409'; end if;
  if v_item.received_copies + p_copies > v_item.requested_copies then raise exception 'copies exceed the requested quantity' using errcode = 'P0409'; end if;
  select shelf_location, title into v_shelf, v_title from public.library_books where tenant_id = p_tenant_id and id = v_book_id;
  insert into public.library_acquisition_receipts (tenant_id, acquisition_item_id, goods_receipt_line_id, accepted_copies, received_by, idempotency_key) values (p_tenant_id, p_item_id, p_grn_line_id, p_copies, p_actor_id, v_key) returning * into v_rec;
  for v_i in 1..p_copies loop
    v_acc := coalesce(btrim(p_accessions[v_i]), private.library_next_accession(p_tenant_id, v_book_id));
    insert into public.library_copies (tenant_id, book_id, accession_no, shelf_location, acquisition_receipt_id) values (p_tenant_id, v_book_id, v_acc, v_shelf, v_rec.id);
  end loop;
  update public.library_acquisition_items set received_copies = received_copies + p_copies where tenant_id = p_tenant_id and id = p_item_id;
  select coalesce(bool_and(received_copies >= requested_copies), false) into v_done from public.library_acquisition_items where tenant_id = p_tenant_id and request_id = v_item.request_id;
  select coalesce(sum(received_copies), 0) into v_total_received from public.library_acquisition_items where tenant_id = p_tenant_id and request_id = v_item.request_id;
  update public.library_acquisition_requests set status = case when v_done then 'received' when v_total_received > 0 then 'partially_received' else status end, updated_at = now() where tenant_id = p_tenant_id and id = v_item.request_id;
  perform private.library_recount(p_tenant_id, v_book_id);
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.acquisition.received', 'library_acquisition_receipts', v_rec.id::text, jsonb_build_object('book_id', v_book_id, 'copies', p_copies, 'goods_receipt_line_id', p_grn_line_id));
  perform private.library_promote_waitlist_v1(p_tenant_id, v_book_id);
  perform private.library_notify_office(p_tenant_id, 'library.acquisition_received', v_req.campus_id, jsonb_build_object('book_title', left(v_title, 200), 'copies', p_copies), 'acq-received:' || v_rec.id::text);
  return to_jsonb(v_rec) || jsonb_build_object('replayed', false, 'remaining_on_line', greatest(v_grn.accepted_qty - v_already - p_copies, 0));
end $$;
revoke all on function public.library_acquisition_receive_v1(uuid, uuid, uuid, uuid, integer, text[], text) from public, anon, authenticated;
grant execute on function public.library_acquisition_receive_v1(uuid, uuid, uuid, uuid, integer, text[], text) to service_role;

create function public.library_acquisition_close_v1(p_tenant_id uuid, p_actor_id uuid, p_request_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_req public.library_acquisition_requests%rowtype;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']);
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into v_req from public.library_acquisition_requests where tenant_id = p_tenant_id and id = p_request_id for update;
  if not found then raise exception 'acquisition not found' using errcode = 'P0404'; end if;
  if v_req.status = 'closed' then return to_jsonb(v_req) || jsonb_build_object('replayed', true); end if;
  if v_req.status = 'received' then raise exception 'everything was received' using errcode = 'P0409'; end if;
  update public.library_acquisition_requests set status = 'closed', close_reason = left(btrim(p_reason), 300), updated_at = now() where tenant_id = p_tenant_id and id = p_request_id returning * into v_req;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.acquisition.closed', 'library_acquisition_requests', p_request_id::text, jsonb_build_object('reason', left(btrim(p_reason), 300)));
  return to_jsonb(v_req);
end $$;
revoke all on function public.library_acquisition_close_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.library_acquisition_close_v1(uuid, uuid, uuid, text) to service_role;

-- What can be received into the library for one requested title: every receipt line on the orders raised from the indent, with what was accepted,
-- rejected, already received and what remains. A line is receivable only when it has accepted goods remaining and its receipt and order are not rejected.
create function public.library_acquisition_receivable_v1(p_tenant_id uuid, p_actor_id uuid, p_item_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_item public.library_acquisition_items%rowtype; v_req public.library_acquisition_requests%rowtype; v jsonb;
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff', 'accountant']);
  select * into v_item from public.library_acquisition_items where tenant_id = p_tenant_id and id = p_item_id;
  if not found then raise exception 'acquisition item not found' using errcode = 'P0404'; end if;
  select * into v_req from public.library_acquisition_requests where tenant_id = p_tenant_id and id = v_item.request_id;
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  if not private.library_scope_allows(v, v_req.campus_id, false) then raise exception 'acquisition not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('item_id', v_item.id, 'requested_copies', v_item.requested_copies, 'received_copies', v_item.received_copies, 'request_status', v_req.status,
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'goods_receipt_line_id', gl.id, 'grn_no', gn.grn_no, 'received_on', gn.received_on, 'po_no', po.po_no, 'po_status', po.status, 'inspection_status', gn.inspection_status,
        'received_qty', gl.received_qty, 'accepted_qty', gl.accepted_qty, 'rejected_qty', gl.rejected_qty, 'rejection_reason', gl.rejection_reason,
        'library_received', coalesce(r.n, 0), 'remaining', greatest(gl.accepted_qty - coalesce(r.n, 0), 0),
        'receivable', v_req.status <> 'closed' and gn.inspection_status <> 'rejected' and po.status in ('approved', 'partially_received', 'fully_received', 'closed') and gl.accepted_qty - coalesce(r.n, 0) > 0)
        order by gn.received_on, gn.grn_no, gl.id)
      from public.goods_receipt_lines gl
      join public.goods_receipt_notes gn on gn.tenant_id = gl.tenant_id and gn.id = gl.grn_id
      join public.purchase_order_lines pol on pol.tenant_id = gl.tenant_id and pol.id = gl.po_line_id
      join public.purchase_orders po on po.tenant_id = pol.tenant_id and po.id = pol.po_id
      left join lateral (select sum(rr.accepted_copies)::integer n from public.library_acquisition_receipts rr where rr.tenant_id = gl.tenant_id and rr.goods_receipt_line_id = gl.id) r on true
     where gl.tenant_id = p_tenant_id and po.indent_id = v_req.procurement_indent_id and pol.item_code = v_item.item_code), '[]'::jsonb));
end $$;
revoke all on function public.library_acquisition_receivable_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_acquisition_receivable_v1(uuid, uuid, uuid) to service_role;

-- The acquisitions list: each request with its indent, orders and per-title progress (ordered, accepted, rejected, received into the library).
create function public.library_acquisitions_v1(p_tenant_id uuid, p_actor_id uuid, p_status text default null, p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_total integer; v_items jsonb;
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff', 'accountant']);
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  select count(*) into v_total from public.library_acquisition_requests r
   where r.tenant_id = p_tenant_id and (p_status is null or r.status = p_status) and private.library_scope_allows(v, r.campus_id, false);
  select coalesce(jsonb_agg(x order by (x->>'created_at') desc), '[]'::jsonb) into v_items from (
    select to_jsonb(r) || jsonb_build_object(
      'indent', (select jsonb_build_object('id', i.id, 'indent_no', i.indent_no, 'status', i.status, 'estimated_total_paise', i.estimated_total_paise) from public.purchase_indents i where i.tenant_id = r.tenant_id and i.id = r.procurement_indent_id),
      'orders', coalesce((select jsonb_agg(jsonb_build_object('id', po.id, 'po_no', po.po_no, 'status', po.status) order by po.po_no) from public.purchase_orders po where po.tenant_id = r.tenant_id and po.indent_id = r.procurement_indent_id), '[]'::jsonb),
      'items', coalesce((select jsonb_agg(jsonb_build_object('id', it.id, 'book_id', it.book_id, 'title', b.title, 'author', b.author, 'item_code', it.item_code, 'requested_copies', it.requested_copies, 'received_copies', it.received_copies,
          'ordered_qty', coalesce((select sum(pol.ordered_qty) from public.purchase_order_lines pol join public.purchase_orders po2 on po2.tenant_id = pol.tenant_id and po2.id = pol.po_id where pol.tenant_id = r.tenant_id and po2.indent_id = r.procurement_indent_id and pol.item_code = it.item_code), 0),
          'accepted_qty', coalesce((select sum(pol.accepted_qty) from public.purchase_order_lines pol join public.purchase_orders po2 on po2.tenant_id = pol.tenant_id and po2.id = pol.po_id where pol.tenant_id = r.tenant_id and po2.indent_id = r.procurement_indent_id and pol.item_code = it.item_code), 0),
          'rejected_qty', coalesce((select sum(gl.rejected_qty) from public.goods_receipt_lines gl join public.purchase_order_lines pol on pol.tenant_id = gl.tenant_id and pol.id = gl.po_line_id join public.purchase_orders po2 on po2.tenant_id = pol.tenant_id and po2.id = pol.po_id
                                    where gl.tenant_id = r.tenant_id and po2.indent_id = r.procurement_indent_id and pol.item_code = it.item_code), 0)) order by b.title)
          from public.library_acquisition_items it join public.library_books b on b.tenant_id = it.tenant_id and b.id = it.book_id where it.tenant_id = r.tenant_id and it.request_id = r.id), '[]'::jsonb)) as x
      from public.library_acquisition_requests r
     where r.tenant_id = p_tenant_id and (p_status is null or r.status = p_status) and private.library_scope_allows(v, r.campus_id, false)
     order by r.created_at desc limit greatest(least(coalesce(p_limit, 50), 100), 1) offset greatest(coalesce(p_offset, 0), 0)) q;
  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;
revoke all on function public.library_acquisitions_v1(uuid, uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.library_acquisitions_v1(uuid, uuid, text, integer, integer) to service_role;

-- ===========================================================================
-- Part 3. Module 18: notifications through the real event pipeline (comms.notify.requested)
-- ===========================================================================
insert into public.comms_system_templates (template_key, channel, locale, category, subject, body, variable_keys) values
  ('library.loan_overdue', 'in_app', 'en', 'service', 'Library books are overdue', 'You have {{count}} overdue library book(s): {{titles}}. Please return them to the library.', array['count', 'titles']),
  ('library.loan_overdue', 'email', 'en', 'service', 'Library books are overdue', 'You have {{count}} overdue library book(s): {{titles}}. Please return them to the library.', array['count', 'titles']),
  ('library.loan_due_soon', 'in_app', 'en', 'service', 'Library books are due soon', '{{count}} library book(s) are due on {{due_on}}: {{titles}}.', array['count', 'titles', 'due_on']),
  ('library.loan_due_soon', 'email', 'en', 'service', 'Library books are due soon', '{{count}} library book(s) are due on {{due_on}}: {{titles}}.', array['count', 'titles', 'due_on']),
  ('library.fine_assessed', 'in_app', 'en', 'transactional', 'A library fine was assessed', 'A library charge of {{amount}} was assessed for {{book_title}}. Open the library to see the details or to dispute it.', array['amount', 'book_title']),
  ('library.fine_assessed', 'email', 'en', 'transactional', 'A library fine was assessed', 'A library charge of {{amount}} was assessed for {{book_title}}. Open the library to see the details or to dispute it.', array['amount', 'book_title']),
  ('library.fine_paid', 'in_app', 'en', 'transactional', 'Library fine paid', 'The library charge of {{amount}} for {{book_title}} was paid. Thank you.', array['amount', 'book_title']),
  ('library.fine_paid', 'email', 'en', 'transactional', 'Library fine paid', 'The library charge of {{amount}} for {{book_title}} was paid. Thank you.', array['amount', 'book_title']),
  ('library.fine_waived', 'in_app', 'en', 'transactional', 'Library fine waived', 'The library charge of {{amount}} for {{book_title}} was waived.', array['amount', 'book_title']),
  ('library.fine_waived', 'email', 'en', 'transactional', 'Library fine waived', 'The library charge of {{amount}} for {{book_title}} was waived.', array['amount', 'book_title']),
  ('library.acquisition_received', 'in_app', 'en', 'transactional', 'Books received into the library', '{{copies}} cop(ies) of {{book_title}} were added to the library.', array['copies', 'book_title']),
  ('library.acquisition_received', 'email', 'en', 'transactional', 'Books received into the library', '{{copies}} cop(ies) of {{book_title}} were added to the library.', array['copies', 'book_title']),
  ('library.license_expiring', 'in_app', 'en', 'service', 'A digital licence is ending', 'The licence {{license_reference}} for {{book_title}} ends on {{ends_on}}. Renew it to keep students reading.', array['license_reference', 'book_title', 'ends_on']),
  ('library.license_expiring', 'email', 'en', 'service', 'A digital licence is ending', 'The licence {{license_reference}} for {{book_title}} ends on {{ends_on}}. Renew it to keep students reading.', array['license_reference', 'book_title', 'ends_on'])
;

-- One event, one contract: the same one every other module uses (Module 18 consumes it unchanged). Recipients are users and guardians.
create function private.library_notify(p_tenant uuid, p_template text, p_category text, p_recipients jsonb, p_vars jsonb, p_dedupe text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_vars jsonb := '{}'::jsonb; k text; v jsonb;
begin
  if p_recipients is null or jsonb_typeof(p_recipients) <> 'array' or jsonb_array_length(p_recipients) = 0 then return; end if;
  for k, v in select * from jsonb_each(coalesce(p_vars, '{}'::jsonb)) loop
    if jsonb_typeof(v) = 'string' then v_vars := v_vars || jsonb_build_object(k, left(v #>> '{}', 1000));
    elsif jsonb_typeof(v) = 'number' then v_vars := v_vars || jsonb_build_object(k, v); end if;
  end loop;
  perform private.library_emit_v1(p_tenant, 'comms.notify.requested', jsonb_build_object('schema_version', 1, 'template_key', p_template, 'category', p_category,
    'channels', jsonb_build_array('in_app', 'email'), 'locale', 'en', 'recipients', p_recipients, 'variables', v_vars, 'source', 'library'), 'm16:' || left(p_dedupe, 180));
end $$;
revoke all on function private.library_notify(uuid, text, text, jsonb, jsonb, text) from public, anon, authenticated;

-- The borrower and, when the school has switched the guardian-access contract on, the student's guardians.
create function private.library_borrower_recipients(p_tenant uuid, p_student uuid, p_staff uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := '[]'::jsonb;
begin
  if p_student is not null then
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'user', 'id', s.user_id)), '[]'::jsonb) into v from public.students s where s.tenant_id = p_tenant and s.id = p_student and s.user_id is not null;
    if private.library_adapter_up(p_tenant, 'guardian_access') then
      v := v || coalesce((select jsonb_agg(jsonb_build_object('kind', 'guardian', 'id', g.id)) from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
                           where sg.tenant_id = p_tenant and sg.student_id = p_student), '[]'::jsonb);
    end if;
  elsif p_staff is not null then
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'user', 'id', sp.user_id)), '[]'::jsonb) into v from public.staff_profiles sp where sp.tenant_id = p_tenant and sp.id = p_staff and sp.user_id is not null;
  end if;
  return v;
end $$;
revoke all on function private.library_borrower_recipients(uuid, uuid, uuid) from public, anon, authenticated;

create function private.library_notify_borrower(p_tenant uuid, p_template text, p_category text, p_student uuid, p_staff uuid, p_vars jsonb, p_dedupe text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.library_notify(p_tenant, p_template, p_category, private.library_borrower_recipients(p_tenant, p_student, p_staff), p_vars, p_dedupe);
exception when others then null;   -- a notification problem never undoes a circulation or fee change
end $$;
revoke all on function private.library_notify_borrower(uuid, text, text, uuid, uuid, jsonb, text) from public, anon, authenticated;

-- The office people who may act on the record's campus (school-wide people for a school-level record).
create function private.library_notify_office(p_tenant uuid, p_template text, p_campus uuid, p_vars jsonb, p_dedupe text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_rcp jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('kind', 'user', 'id', u.user_id)), '[]'::jsonb) into v_rcp from (
    select distinct m.user_id from public.tenant_memberships m
     where m.tenant_id = p_tenant and m.status = 'active' and m.role::text in ('admin_staff', 'principal', 'super_admin') and private.campus_allows_user(p_tenant, m.user_id, p_campus) limit 50) u;
  perform private.library_notify(p_tenant, p_template, 'transactional', v_rcp, p_vars, p_dedupe);
exception when others then null;
end $$;
revoke all on function private.library_notify_office(uuid, text, uuid, jsonb, text) from public, anon, authenticated;

create function private.library_money(p_paise bigint) returns text language sql immutable set search_path = '' as $$
  select 'Rs ' || to_char(coalesce(p_paise, 0)::numeric / 100, 'FM999999990.00')
$$;
revoke all on function private.library_money(bigint) from public, anon, authenticated;

-- Fine events: assessed, paid and waived tell the borrower (and, when enabled, the guardians). Append-only history rows are the trigger point,
-- so every path that records a fine event (return, collection settlement, waiver, accepted dispute) notifies exactly once.
create function private.library_fine_notify_trigger() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_student uuid; v_staff uuid; v_title text; v_tpl text;
begin
  v_tpl := case new.action when 'fine.assessed' then 'library.fine_assessed' when 'fine.replacement' then 'library.fine_assessed' when 'fine.paid' then 'library.fine_paid' when 'fine.waived' then 'library.fine_waived' else null end;
  if v_tpl is null or new.amount_paise <= 0 then return new; end if;
  select l.student_id, l.staff_id, b.title into v_student, v_staff, v_title from public.library_loans l join public.library_books b on b.tenant_id = l.tenant_id and b.id = l.book_id where l.tenant_id = new.tenant_id and l.id = new.loan_id;
  perform private.library_notify_borrower(new.tenant_id, v_tpl, 'transactional', v_student, v_staff, jsonb_build_object('amount', private.library_money(new.amount_paise), 'book_title', left(coalesce(v_title, 'your book'), 200)), 'fine:' || new.id::text);
  return new;
exception when others then return new;
end $$;
revoke all on function private.library_fine_notify_trigger() from public, anon, authenticated;
create trigger library_fine_history_notify after insert on public.library_fine_history for each row execute function private.library_fine_notify_trigger();

-- Scheduled sweeps (service role only; the route that triggers them is a school-office action). One digest per borrower per day, so a student with
-- several late books gets one message, not several (and stays inside the platform's per-day limit).
create function public.library_notify_overdue_v1(p_tenant_id uuid, p_today date default current_date, p_limit integer default 500) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_n integer := 0;
begin
  for r in
    select l.student_id, l.staff_id, count(*)::integer as n, (array_agg(b.title order by l.due_on, b.title))[1:3] as titles
      from public.library_loans l join public.library_books b on b.tenant_id = l.tenant_id and b.id = l.book_id
     where l.tenant_id = p_tenant_id and l.status = 'issued' and l.due_on < p_today
     group by l.student_id, l.staff_id order by min(l.due_on) limit greatest(least(coalesce(p_limit, 500), 2000), 1) loop
    perform private.library_notify_borrower(p_tenant_id, 'library.loan_overdue', 'service', r.student_id, r.staff_id,
      jsonb_build_object('count', r.n, 'titles', left(array_to_string(r.titles, ', '), 300)), 'overdue:' || coalesce(r.student_id, r.staff_id)::text || ':' || p_today::text);
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('borrowers', v_n, 'on', p_today);
end $$;
revoke all on function public.library_notify_overdue_v1(uuid, date, integer) from public, anon, authenticated;
grant execute on function public.library_notify_overdue_v1(uuid, date, integer) to service_role;

create function public.library_notify_due_soon_v1(p_tenant_id uuid, p_today date default current_date, p_days integer default 2, p_limit integer default 500) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_n integer := 0; v_to date := p_today + greatest(least(coalesce(p_days, 2), 14), 0);
begin
  for r in
    select l.student_id, l.staff_id, count(*)::integer as n, (array_agg(b.title order by l.due_on, b.title))[1:3] as titles, min(l.due_on) as due_on
      from public.library_loans l join public.library_books b on b.tenant_id = l.tenant_id and b.id = l.book_id
     where l.tenant_id = p_tenant_id and l.status = 'issued' and l.due_on >= p_today and l.due_on <= v_to
     group by l.student_id, l.staff_id order by min(l.due_on) limit greatest(least(coalesce(p_limit, 500), 2000), 1) loop
    perform private.library_notify_borrower(p_tenant_id, 'library.loan_due_soon', 'service', r.student_id, r.staff_id,
      jsonb_build_object('count', r.n, 'titles', left(array_to_string(r.titles, ', '), 300), 'due_on', r.due_on::text), 'duesoon:' || coalesce(r.student_id, r.staff_id)::text || ':' || p_today::text);
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('borrowers', v_n, 'on', p_today);
end $$;
revoke all on function public.library_notify_due_soon_v1(uuid, date, integer, integer) from public, anon, authenticated;
grant execute on function public.library_notify_due_soon_v1(uuid, date, integer, integer) to service_role;

create function public.library_notify_licenses_v1(p_tenant_id uuid, p_today date default current_date, p_days integer default 30) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_n integer := 0;
begin
  for r in select dl.id, dl.campus_id, dl.license_reference, dl.ends_on, b.title from public.library_digital_licenses dl join public.library_books b on b.tenant_id = dl.tenant_id and b.id = dl.book_id
            where dl.tenant_id = p_tenant_id and dl.active and dl.ends_on is not null and dl.ends_on >= p_today and dl.ends_on <= p_today + greatest(least(coalesce(p_days, 30), 120), 1) loop
    perform private.library_notify_office(p_tenant_id, 'library.license_expiring', r.campus_id, jsonb_build_object('license_reference', left(r.license_reference, 120), 'book_title', left(r.title, 200), 'ends_on', r.ends_on::text), 'license-ending:' || r.id::text);
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('licences', v_n);
end $$;
revoke all on function public.library_notify_licenses_v1(uuid, date, integer) from public, anon, authenticated;
grant execute on function public.library_notify_licenses_v1(uuid, date, integer) to service_role;

-- ===========================================================================
-- Part 4. Module 25: documents attached to library records (references only; Module 25 keeps the files and decides who may open them)
-- ===========================================================================
create table public.library_document_links (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  campus_id     uuid,
  entity_type   text not null,
  entity_id     uuid not null,
  doc_kind      text not null,
  label         text not null,
  document_ref  text not null,
  created_by    uuid not null,
  created_at    timestamptz not null default now(),
  removed_at    timestamptz,
  removed_by    uuid,
  constraint library_document_links_entity check (entity_type in ('book', 'license', 'acquisition', 'loan', 'dispute')),
  constraint library_document_links_kind check (doc_kind in ('licence_agreement', 'purchase_invoice', 'delivery_challan', 'damage_evidence', 'dispute_evidence', 'cover', 'other')),
  constraint library_document_links_label check (char_length(btrim(label)) between 1 and 160),
  constraint library_document_links_ref check (document_ref ~ '^m25:doc:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  constraint library_document_links_removed check ((removed_at is null) = (removed_by is null)),
  constraint library_document_links_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id) on delete restrict
);
create unique index library_document_links_live_uniq on public.library_document_links (tenant_id, entity_type, entity_id, document_ref) where removed_at is null;
create index library_document_links_entity_idx on public.library_document_links (tenant_id, entity_type, entity_id) where removed_at is null;
create index library_document_links_campus_idx on public.library_document_links (tenant_id, campus_id) where campus_id is not null;
alter table public.library_document_links enable row level security;
alter table public.library_document_links force row level security;
revoke all on public.library_document_links from public, anon, authenticated, service_role;
grant select on public.library_document_links to authenticated;
grant select, insert, update on public.library_document_links to service_role;
create policy library_document_links_select_office on public.library_document_links for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));
create policy library_document_links_campus_scope on public.library_document_links as restrictive for select to authenticated using (private.library_campus_read_ok(tenant_id, campus_id, false));

create function public.library_document_link_v1(p_tenant_id uuid, p_actor_id uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_type text := p_data->>'entity_type'; v_id uuid; v_kind text; v_c uuid[]; v_row public.library_document_links%rowtype; v_ref text := btrim(coalesce(p_data->>'document_ref', ''));
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  if (p_data->>'entity_id') is null or (p_data->>'entity_id') !~ '^[0-9a-fA-F-]{36}$' then raise exception 'choose a record' using errcode = '22023'; end if;
  v_id := (p_data->>'entity_id')::uuid; v_kind := coalesce(nullif(p_data->>'doc_kind', ''), 'other');
  v_c := private.library_campuses_of(case v_type when 'book' then 'book' when 'license' then 'license' when 'acquisition' then 'acquisition' when 'dispute' then 'dispute' else v_type end, p_tenant_id, v_id);
  if v_type not in ('book', 'license', 'acquisition', 'loan', 'dispute') then raise exception 'unknown entity type' using errcode = '22023'; end if;
  if v_type = 'loan' then v_c := private.library_campuses_of('loan', p_tenant_id, v_id); end if;
  if v_c is null then raise exception 'that record was not found in this school' using errcode = 'P0404'; end if;
  perform private.library_campus_write_guard(p_tenant_id, v_c[1]);
  insert into public.library_document_links (tenant_id, campus_id, entity_type, entity_id, doc_kind, label, document_ref, created_by)
  values (p_tenant_id, v_c[1], v_type, v_id, v_kind, btrim(coalesce(p_data->>'label', '')), v_ref, p_actor_id)
  on conflict (tenant_id, entity_type, entity_id, document_ref) where removed_at is null do nothing returning * into v_row;
  if not found then
    select * into v_row from public.library_document_links where tenant_id = p_tenant_id and entity_type = v_type and entity_id = v_id and document_ref = v_ref and removed_at is null;
    return to_jsonb(v_row) || jsonb_build_object('replayed', true);
  end if;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.document.linked', 'library_document_links', v_row.id::text, jsonb_build_object('entity_type', v_type, 'entity_id', v_id, 'doc_kind', v_kind, 'campus_id', v_c[1]));
  return to_jsonb(v_row);
end $$;
revoke all on function public.library_document_link_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.library_document_link_v1(uuid, uuid, jsonb) to service_role;

create function public.library_document_unlink_v1(p_tenant_id uuid, p_actor_id uuid, p_link_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_row public.library_document_links%rowtype;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  select * into v_row from public.library_document_links where tenant_id = p_tenant_id and id = p_link_id for update;
  if not found then raise exception 'document link not found' using errcode = 'P0404'; end if;
  perform private.library_campus_write_guard(p_tenant_id, v_row.campus_id);
  if v_row.removed_at is not null then return to_jsonb(v_row) || jsonb_build_object('replayed', true); end if;
  update public.library_document_links set removed_at = now(), removed_by = p_actor_id where id = v_row.id returning * into v_row;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.document.unlinked', 'library_document_links', v_row.id::text, jsonb_build_object('entity_type', v_row.entity_type, 'entity_id', v_row.entity_id));
  return to_jsonb(v_row);
end $$;
revoke all on function public.library_document_unlink_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_document_unlink_v1(uuid, uuid, uuid) to service_role;

-- Office people see every link of a record they may see. A borrower (student, parent, teacher) sees only the links on their own loans and fine disputes;
-- Module 25 still decides whether they may open the file itself.
create function public.library_document_links_list_v1(p_tenant_id uuid, p_actor_id uuid, p_entity_type text, p_entity_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v jsonb; v_c uuid[]; v_mine jsonb; v_ok boolean := false; v_loan uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  if v_role in ('super_admin', 'principal', 'admin_staff', 'accountant') then
    v_c := private.library_campuses_of(p_entity_type, p_tenant_id, p_entity_id);
    v_ok := v_c is not null and private.library_scope_allows(v, v_c[1], false);
  elsif p_entity_type in ('loan', 'dispute') then
    v_loan := case when p_entity_type = 'loan' then p_entity_id else (select d.loan_id from public.library_fine_disputes d where d.tenant_id = p_tenant_id and d.id = p_entity_id) end;
    v_mine := public.library_my_borrowers_v1(p_tenant_id, p_actor_id);
    v_ok := exists (select 1 from public.library_loans l where l.tenant_id = p_tenant_id and l.id = v_loan
                      and ((l.student_id is not null and (v_mine->'student_ids') ? l.student_id::text) or (l.staff_id is not null and (v_mine->>'staff_id') = l.staff_id::text)));
  end if;
  if not v_ok then raise exception 'record not found' using errcode = 'P0404'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) - 'tenant_id' order by x.created_at desc) from public.library_document_links x
                    where x.tenant_id = p_tenant_id and x.entity_type = p_entity_type and x.entity_id = p_entity_id and x.removed_at is null), '[]'::jsonb);
end $$;
revoke all on function public.library_document_links_list_v1(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.library_document_links_list_v1(uuid, uuid, text, uuid) to service_role;

-- ===========================================================================
-- Part 5. Read models for the library screens (all campus-filtered in the database, so a page of 50 is 50 rows the person may see)
-- ===========================================================================
-- Every function takes the viewer, resolves the campus scope once, and filters each row with private.library_scope_allows.
-- Office people (super_admin, principal, admin_staff, accountant) see their campuses' records; a teacher sees their own loans; a student or a
-- parent sees only their own and their children's (parents through the verified guardian contract, as everywhere else in this module).

create function private.library_office(p_role text) returns boolean language sql immutable set search_path = '' as $$
  select p_role in ('super_admin', 'principal', 'admin_staff', 'accountant')
$$;
revoke all on function private.library_office(text) from public, anon, authenticated;

create function public.library_dashboard_v1(p_tenant_id uuid, p_actor_id uuid, p_campus uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_today date := current_date; v_out jsonb; v_cam jsonb;
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff', 'accountant']);
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  v_out := jsonb_build_object(
    'titles', (select count(*) from public.library_books b where b.tenant_id = p_tenant_id and private.library_scope_allows(v, b.campus_id, false) and (p_campus is null or b.campus_id = p_campus)),
    'copies', coalesce((select jsonb_object_agg(s.status, s.n) from (select c.status, count(*)::integer n from public.library_copies c where c.tenant_id = p_tenant_id and private.library_scope_allows(v, c.campus_id, false) and (p_campus is null or c.campus_id = p_campus) group by c.status) s), '{}'::jsonb),
    'active_loans', (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.status = 'issued' and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus)),
    'overdue_loans', (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.status = 'issued' and l.due_on < v_today and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus)),
    'due_in_3_days', (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.status = 'issued' and l.due_on between v_today and v_today + 3 and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus)),
    'issued_today', (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.issued_on = v_today and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus)),
    'returned_today', (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.returned_on = v_today and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus)),
    'reservations_queued', (select count(*) from public.library_reservations r where r.tenant_id = p_tenant_id and r.status = 'queued' and private.library_scope_allows(v, r.campus_id, false) and (p_campus is null or r.campus_id = p_campus)),
    'reservations_ready', (select count(*) from public.library_reservations r where r.tenant_id = p_tenant_id and r.status = 'ready_for_pickup' and private.library_scope_allows(v, r.campus_id, false) and (p_campus is null or r.campus_id = p_campus)),
    'fines_pending_paise', coalesce((select sum(l.fine_paise) from public.library_loans l where l.tenant_id = p_tenant_id and l.fine_status = 'pending' and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus)), 0),
    'fines_pending_count', (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.fine_status = 'pending' and l.fine_paise > 0 and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus)),
    'disputes_open', (select count(*) from public.library_fine_disputes d where d.tenant_id = p_tenant_id and d.status = 'pending' and private.library_scope_allows(v, d.campus_id, false) and (p_campus is null or d.campus_id = p_campus)),
    'collections_open', (select count(*) from public.library_fine_collections c where c.tenant_id = p_tenant_id and c.status in ('queued', 'claimed', 'requested') and private.library_scope_allows(v, c.campus_id, false) and (p_campus is null or c.campus_id = p_campus)),
    'acquisitions_open', (select count(*) from public.library_acquisition_requests a where a.tenant_id = p_tenant_id and a.status in ('pending', 'partially_received') and private.library_scope_allows(v, a.campus_id, false) and (p_campus is null or a.campus_id = p_campus)),
    'low_stock_titles', (select count(*) from public.library_books b where b.tenant_id = p_tenant_id and not b.is_reference_only and b.available_copies < b.minimum_stock_level and private.library_scope_allows(v, b.campus_id, false) and (p_campus is null or b.campus_id = p_campus)),
    'licenses_ending_30d', (select count(*) from public.library_digital_licenses d where d.tenant_id = p_tenant_id and d.active and d.ends_on between v_today and v_today + 30 and private.library_scope_allows(v, d.campus_id, false) and (p_campus is null or d.campus_id = p_campus)),
    'discrepancies_open', (select count(*) from public.library_stock_discrepancies d where d.tenant_id = p_tenant_id and d.status = 'open' and private.library_scope_allows(v, d.campus_id, false) and (p_campus is null or d.campus_id = p_campus)));
  v_cam := coalesce((select jsonb_agg(x order by x->>'code') from (
      select jsonb_build_object('campus_id', c.id, 'code', c.code, 'name', c.name,
        'titles', (select count(*) from public.library_books b where b.tenant_id = p_tenant_id and b.campus_id = c.id),
        'copies', (select count(*) from public.library_copies k where k.tenant_id = p_tenant_id and k.campus_id = c.id and k.status <> 'retired'),
        'active_loans', (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.campus_id = c.id and l.status = 'issued'),
        'overdue_loans', (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.campus_id = c.id and l.status = 'issued' and l.due_on < v_today),
        'fines_pending_paise', coalesce((select sum(l.fine_paise) from public.library_loans l where l.tenant_id = p_tenant_id and l.campus_id = c.id and l.fine_status = 'pending'), 0)) x
        from public.campuses c where c.tenant_id = p_tenant_id and c.status <> 'closed' and private.library_scope_allows(v, c.id, false)) q), '[]'::jsonb);
  return v_out || jsonb_build_object('by_campus', v_cam, 'scope', v->>'mode', 'campus_filter', p_campus);
end $$;
revoke all on function public.library_dashboard_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_dashboard_v1(uuid, uuid, uuid) to service_role;

-- Loans. Office: every loan of their campuses. Teacher: their own. Student and parent: their own and their children's. Search matches title, accession, borrower.
create function public.library_loans_v1(p_tenant_id uuid, p_actor_id uuid, p_status text default null, p_overdue boolean default false, p_q text default null, p_campus uuid default null,
                                         p_book_id uuid default null, p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v jsonb; v_mine jsonb; v_students uuid[] := '{}'; v_staff uuid; v_q text := nullif(btrim(p_q), ''); v_total integer; v_items jsonb; v_office boolean;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  v_office := private.library_office(v_role);
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  if not v_office then
    v_mine := public.library_my_borrowers_v1(p_tenant_id, p_actor_id);
    select coalesce(array_agg(x::uuid), '{}') into v_students from jsonb_array_elements_text(v_mine->'student_ids') x;
    v_staff := nullif(v_mine->>'staff_id', '')::uuid;
    if v_role not in ('student', 'parent', 'teacher') then raise exception 'forbidden' using errcode = '42501'; end if;
  end if;
  with base as (
    select l.*, b.title, b.author, s.full_name as student_name, s.admission_no, sp.full_name as staff_name
      from public.library_loans l
      join public.library_books b on b.tenant_id = l.tenant_id and b.id = l.book_id
      left join public.students s on s.tenant_id = l.tenant_id and s.id = l.student_id
      left join public.staff_profiles sp on sp.tenant_id = l.tenant_id and sp.id = l.staff_id
     where l.tenant_id = p_tenant_id
       and (v_office and private.library_scope_allows(v, l.campus_id, false) or (not v_office and ((l.student_id is not null and l.student_id = any(v_students)) or (l.staff_id is not null and l.staff_id = v_staff))))
       and (p_campus is null or l.campus_id = p_campus) and (p_book_id is null or l.book_id = p_book_id)
       and (p_status is null or l.status = p_status) and (not coalesce(p_overdue, false) or (l.status = 'issued' and l.due_on < current_date))
       and (v_q is null or b.title ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or l.accession_no ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%'
            or coalesce(s.full_name, sp.full_name, '') ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or coalesce(s.admission_no, '') ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%'))
  select (select count(*) from base),
         coalesce((select jsonb_agg(to_jsonb(q) order by q.due_on, q.id) from (select id, book_id, campus_id, borrower_type, student_id, staff_id, accession_no, issued_on, due_on, returned_on, status, fine_paise, fine_status,
                      renewals_count, title, author, coalesce(student_name, staff_name) as borrower_name, admission_no,
                      case when status = 'issued' and due_on < current_date then (current_date - due_on) else 0 end as days_overdue
                 from base order by due_on, id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) q), '[]'::jsonb)
    into v_total, v_items;
  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;
revoke all on function public.library_loans_v1(uuid, uuid, text, boolean, text, uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.library_loans_v1(uuid, uuid, text, boolean, text, uuid, uuid, integer, integer) to service_role;

create function public.library_reservations_v1(p_tenant_id uuid, p_actor_id uuid, p_status text default null, p_book_id uuid default null, p_campus uuid default null, p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v jsonb; v_mine jsonb; v_students uuid[] := '{}'; v_staff uuid; v_total integer; v_items jsonb; v_office boolean;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  v_office := private.library_office(v_role);
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  if not v_office then
    if v_role not in ('student', 'parent', 'teacher') then raise exception 'forbidden' using errcode = '42501'; end if;
    v_mine := public.library_my_borrowers_v1(p_tenant_id, p_actor_id);
    select coalesce(array_agg(x::uuid), '{}') into v_students from jsonb_array_elements_text(v_mine->'student_ids') x;
    v_staff := nullif(v_mine->>'staff_id', '')::uuid;
  end if;
  with base as (
    select r.*, b.title, b.author, s.full_name as student_name, s.admission_no, sp.full_name as staff_name,
           (select count(*) from public.library_reservations q where q.tenant_id = r.tenant_id and q.book_id = r.book_id and q.status = 'queued' and q.reserved_at <= r.reserved_at) as queue_position
      from public.library_reservations r
      join public.library_books b on b.tenant_id = r.tenant_id and b.id = r.book_id
      left join public.students s on s.tenant_id = r.tenant_id and s.id = r.student_id
      left join public.staff_profiles sp on sp.tenant_id = r.tenant_id and sp.id = r.staff_id
     where r.tenant_id = p_tenant_id
       and (v_office and private.library_scope_allows(v, r.campus_id, false) or (not v_office and ((r.student_id is not null and r.student_id = any(v_students)) or (r.staff_id is not null and r.staff_id = v_staff))))
       and (p_campus is null or r.campus_id = p_campus) and (p_book_id is null or r.book_id = p_book_id) and (p_status is null or r.status = p_status))
  select (select count(*) from base),
         coalesce((select jsonb_agg(to_jsonb(q) order by q.reserved_at, q.id) from (select id, book_id, campus_id, borrower_type, student_id, staff_id, status, reserved_at, expires_on, copy_id, title, author,
                      coalesce(student_name, staff_name) as borrower_name, admission_no, case when status = 'queued' then queue_position else null end as queue_position
                 from base order by reserved_at, id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) q), '[]'::jsonb)
    into v_total, v_items;
  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;
revoke all on function public.library_reservations_v1(uuid, uuid, text, uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.library_reservations_v1(uuid, uuid, text, uuid, uuid, integer, integer) to service_role;

-- Copies of one book with each copy's current loan (office only; a campus the person may not see is "not found").
create function public.library_copies_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_c uuid[];
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff', 'accountant']);
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  v_c := private.library_campuses_of('book', p_tenant_id, p_book_id);
  if v_c is null or not private.library_scope_allows(v, v_c[1], false) then raise exception 'book not found' using errcode = 'P0404'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'accession_no', c.accession_no, 'barcode', c.barcode, 'status', c.status, 'shelf_location', c.shelf_location, 'campus_id', c.campus_id, 'last_verified_at', c.last_verified_at,
      'acquisition_receipt_id', c.acquisition_receipt_id, 'loan', (select jsonb_build_object('id', l.id, 'due_on', l.due_on, 'borrower_type', l.borrower_type) from public.library_loans l where l.tenant_id = c.tenant_id and l.copy_id = c.id and l.status = 'issued' limit 1)) order by c.accession_no)
    from public.library_copies c where c.tenant_id = p_tenant_id and c.book_id = p_book_id), '[]'::jsonb);
end $$;
revoke all on function public.library_copies_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_copies_v1(uuid, uuid, uuid) to service_role;

-- Barcode / accession lookup for the circulation desk: which copy, which book, whether it can be issued, who has it.
create function public.library_copy_lookup_v1(p_tenant_id uuid, p_actor_id uuid, p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_c public.library_copies%rowtype; v_b public.library_books%rowtype; v_loan jsonb; v_code text := nullif(btrim(p_code), '');
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff', 'accountant']);
  if v_code is null then raise exception 'scan or type an accession number or barcode' using errcode = '22023'; end if;
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  select * into v_c from public.library_copies where tenant_id = p_tenant_id and (accession_no = v_code or barcode = v_code) limit 1;
  if not found or not private.library_scope_allows(v, v_c.campus_id, false) then raise exception 'copy not found' using errcode = 'P0404'; end if;
  select * into v_b from public.library_books where tenant_id = p_tenant_id and id = v_c.book_id;
  select jsonb_build_object('id', l.id, 'due_on', l.due_on, 'borrower_type', l.borrower_type, 'student_id', l.student_id, 'staff_id', l.staff_id, 'borrower_name', coalesce(s.full_name, sp.full_name))
    into v_loan from public.library_loans l left join public.students s on s.tenant_id = l.tenant_id and s.id = l.student_id left join public.staff_profiles sp on sp.tenant_id = l.tenant_id and sp.id = l.staff_id
   where l.tenant_id = p_tenant_id and l.copy_id = v_c.id and l.status = 'issued' limit 1;
  return jsonb_build_object('copy_id', v_c.id, 'accession_no', v_c.accession_no, 'barcode', v_c.barcode, 'status', v_c.status, 'book_id', v_b.id, 'title', v_b.title, 'author', v_b.author, 'campus_id', v_c.campus_id,
    'reference_only', v_b.is_reference_only, 'loan', v_loan);
end $$;
revoke all on function public.library_copy_lookup_v1(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.library_copy_lookup_v1(uuid, uuid, text) to service_role;

-- Members: the students and staff a librarian can lend to, with their library standing.
create function public.library_members_v1(p_tenant_id uuid, p_actor_id uuid, p_type text default 'student', p_q text default null, p_campus uuid default null, p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_q text := nullif(btrim(p_q), ''); v_pol public.library_borrowing_policies%rowtype; v_total integer; v_items jsonb; v_today date := current_date;
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff', 'accountant']);
  if p_type not in ('student', 'staff') then raise exception 'type must be student or staff' using errcode = '22023'; end if;
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  select * into v_pol from public.library_borrowing_policies where tenant_id = p_tenant_id;
  if p_type = 'student' then
    with base as (
      select s.id, s.full_name, s.admission_no, s.class_label, s.section, private.mc_campus_on(p_tenant_id, s.id, v_today) as campus_id
        from public.students s where s.tenant_id = p_tenant_id and s.status::text = 'active'
         and (v_q is null or s.full_name ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or s.admission_no ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')),
    vis as (select * from base b where private.library_scope_allows(v, b.campus_id, false) and (p_campus is null or b.campus_id = p_campus))
    select (select count(*) from vis),
           coalesce((select jsonb_agg(to_jsonb(q) order by q.full_name, q.id) from (
              select x.id, x.full_name, x.admission_no, x.class_label, x.section, x.campus_id,
                     (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.student_id = x.id and l.status = 'issued')::integer as active_loans,
                     (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.student_id = x.id and l.status = 'issued' and l.due_on < v_today)::integer as overdue_loans,
                     coalesce((select sum(l.fine_paise) from public.library_loans l where l.tenant_id = p_tenant_id and l.student_id = x.id and l.fine_status = 'pending'), 0) as fines_pending_paise,
                     (select count(*) from public.library_reservations r where r.tenant_id = p_tenant_id and r.student_id = x.id and r.status in ('queued', 'ready_for_pickup'))::integer as reservations,
                     v_pol.student_max_active_loans as loan_limit
                from vis x order by x.full_name, x.id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) q), '[]'::jsonb)
      into v_total, v_items;
  else
    with vis as (
      select sp.id, sp.full_name, sp.employee_code from public.staff_profiles sp
       where sp.tenant_id = p_tenant_id and sp.status = 'active' and (v_q is null or sp.full_name ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or sp.employee_code ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
         and (v->>'mode' = 'school_wide' or (v->>'mode' = 'scoped' and sp.user_id is not null and (private.campus_scope_state(p_tenant_id, sp.user_id)->'campus_ids') ?| (select array_agg(x) from jsonb_array_elements_text(v->'campus_ids') x)))
         and p_campus is null)
    select (select count(*) from vis),
           coalesce((select jsonb_agg(to_jsonb(q) order by q.full_name, q.id) from (
              select x.id, x.full_name, x.employee_code,
                     (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.staff_id = x.id and l.status = 'issued')::integer as active_loans,
                     (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.staff_id = x.id and l.status = 'issued' and l.due_on < v_today)::integer as overdue_loans,
                     coalesce((select sum(l.fine_paise) from public.library_loans l where l.tenant_id = p_tenant_id and l.staff_id = x.id and l.fine_status = 'pending'), 0) as fines_pending_paise,
                     (select count(*) from public.library_reservations r where r.tenant_id = p_tenant_id and r.staff_id = x.id and r.status in ('queued', 'ready_for_pickup'))::integer as reservations,
                     v_pol.staff_max_active_loans as loan_limit
                from vis x order by x.full_name, x.id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) q), '[]'::jsonb)
      into v_total, v_items;
  end if;
  return jsonb_build_object('total', v_total, 'items', v_items, 'policy', jsonb_build_object('student_max_active_loans', v_pol.student_max_active_loans, 'staff_max_active_loans', v_pol.staff_max_active_loans));
end $$;
revoke all on function public.library_members_v1(uuid, uuid, text, text, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.library_members_v1(uuid, uuid, text, text, uuid, integer, integer) to service_role;

-- One member's standing: loans, fines, reservations, collections (office), for the member drawer.
create function public.library_member_v1(p_tenant_id uuid, p_actor_id uuid, p_type text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_name text; v_campus uuid; v_out jsonb;
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff', 'accountant']);
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  if p_type = 'student' then
    select s.full_name, private.mc_campus_on(p_tenant_id, s.id, current_date) into v_name, v_campus from public.students s where s.tenant_id = p_tenant_id and s.id = p_id;
  elsif p_type = 'staff' then
    select sp.full_name into v_name from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = p_id;
  else raise exception 'type must be student or staff' using errcode = '22023'; end if;
  if v_name is null or (p_type = 'student' and not private.library_scope_allows(v, v_campus, false)) then raise exception 'member not found' using errcode = 'P0404'; end if;
  v_out := jsonb_build_object('type', p_type, 'id', p_id, 'name', v_name, 'campus_id', v_campus,
    'loans', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'title', b.title, 'accession_no', l.accession_no, 'issued_on', l.issued_on, 'due_on', l.due_on, 'returned_on', l.returned_on, 'status', l.status, 'fine_paise', l.fine_paise, 'fine_status', l.fine_status, 'campus_id', l.campus_id) order by l.issued_on desc)
        from (select * from public.library_loans where tenant_id = p_tenant_id and ((p_type = 'student' and student_id = p_id) or (p_type = 'staff' and staff_id = p_id)) order by issued_on desc limit 50) l
        join public.library_books b on b.tenant_id = l.tenant_id and b.id = l.book_id where private.library_scope_allows(v, l.campus_id, false)), '[]'::jsonb),
    'reservations', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'title', b.title, 'status', r.status, 'reserved_at', r.reserved_at, 'expires_on', r.expires_on) order by r.reserved_at desc)
        from public.library_reservations r join public.library_books b on b.tenant_id = r.tenant_id and b.id = r.book_id
       where r.tenant_id = p_tenant_id and ((p_type = 'student' and r.student_id = p_id) or (p_type = 'staff' and r.staff_id = p_id)) and r.status in ('queued', 'ready_for_pickup') and private.library_scope_allows(v, r.campus_id, false)), '[]'::jsonb));
  return v_out;
end $$;
revoke all on function public.library_member_v1(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.library_member_v1(uuid, uuid, text, uuid) to service_role;

-- Fines: every loan with a fine, its dispute and collection state, for the fines desk.
create function public.library_fines_v1(p_tenant_id uuid, p_actor_id uuid, p_status text default 'pending', p_campus uuid default null, p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_total integer; v_items jsonb; v_sum bigint;
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff', 'accountant']);
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  with base as (
    select l.*, b.title, coalesce(s.full_name, sp.full_name) as borrower_name, s.admission_no,
           (select jsonb_build_object('id', d.id, 'status', d.status, 'reason', d.reason, 'created_at', d.created_at) from public.library_fine_disputes d where d.tenant_id = l.tenant_id and d.loan_id = l.id order by d.created_at desc limit 1) as dispute,
           (select jsonb_build_object('id', c.id, 'status', c.status, 'correlation_ref', c.correlation_ref, 'fee_request_id', c.fee_request_id, 'amount_paise', c.amount_paise, 'lease_expires_at', c.lease_expires_at) from public.library_fine_collections c where c.tenant_id = l.tenant_id and c.loan_id = l.id order by c.created_at desc limit 1) as collection
      from public.library_loans l join public.library_books b on b.tenant_id = l.tenant_id and b.id = l.book_id
      left join public.students s on s.tenant_id = l.tenant_id and s.id = l.student_id left join public.staff_profiles sp on sp.tenant_id = l.tenant_id and sp.id = l.staff_id
     where l.tenant_id = p_tenant_id and l.fine_paise > 0 and (p_status is null or l.fine_status = p_status) and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus))
  select (select count(*) from base), coalesce((select sum(fine_paise) from base), 0),
         coalesce((select jsonb_agg(to_jsonb(q) order by q.due_on desc, q.id) from (select id, campus_id, student_id, staff_id, borrower_type, borrower_name, admission_no, title, accession_no, due_on, returned_on, status, fine_paise, fine_status, fine_waiver_reason, dispute, collection
                 from base order by due_on desc, id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) q), '[]'::jsonb)
    into v_total, v_sum, v_items;
  return jsonb_build_object('total', v_total, 'sum_paise', v_sum, 'items', v_items);
end $$;
revoke all on function public.library_fines_v1(uuid, uuid, text, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.library_fines_v1(uuid, uuid, text, uuid, integer, integer) to service_role;

-- Digital resources. Office: every digital title with its licence standing and recent use. Borrowers: only what they may open today.
create function public.library_digital_v1(p_tenant_id uuid, p_actor_id uuid, p_campus uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v jsonb; v_mine jsonb; v_type text; v_office boolean; v_self uuid[] := '{}'; v_today date := current_date;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  v_office := private.library_office(v_role);
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  if not v_office then
    v_type := case when v_role = 'teacher' then 'staff' else 'student' end;
    v_self := private.library_self_campuses(p_tenant_id, p_actor_id);
  end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(x order by x->>'title') from (
    select jsonb_build_object('book_id', b.id, 'title', b.title, 'author', b.author, 'campus_id', b.campus_id, 'category', b.category,
      'licenses', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'license_reference', d.license_reference, 'starts_on', d.starts_on, 'ends_on', d.ends_on, 'active', d.active, 'max_accesses_per_user_day', d.max_accesses_per_user_day, 'allowed_borrower_types', d.allowed_borrower_types,
          'state', case when not d.active then 'inactive' when d.starts_on > v_today then 'not_started' when d.ends_on is not null and d.ends_on < v_today then 'expired' else 'valid' end,
          'accesses_30d', (select count(*) from public.library_digital_access_logs a where a.tenant_id = d.tenant_id and a.license_id = d.id and a.accessed_at > now() - interval '30 days')) order by d.starts_on desc)
          from public.library_digital_licenses d where d.tenant_id = b.tenant_id and d.book_id = b.id
           and (v_office or (d.active and d.starts_on <= v_today and (d.ends_on is null or d.ends_on >= v_today) and v_type = any(d.allowed_borrower_types)))), '[]'::jsonb),
      'has_resource', b.digital_storage_key is not null) as x
      from public.library_books b
     where b.tenant_id = p_tenant_id and (b.digital_storage_key is not null or exists (select 1 from public.library_digital_licenses d where d.tenant_id = b.tenant_id and d.book_id = b.id))
       and (case when v_office then private.library_scope_allows(v, b.campus_id, false) and (p_campus is null or b.campus_id = p_campus)
                 else (b.campus_id is null or b.campus_id = any(v_self)) and b.digital_storage_key is not null
                      and exists (select 1 from public.library_digital_licenses d where d.tenant_id = b.tenant_id and d.book_id = b.id and d.active and d.starts_on <= v_today and (d.ends_on is null or d.ends_on >= v_today) and v_type = any(d.allowed_borrower_types)) end)
     limit 300) q), '[]'::jsonb));
end $$;
revoke all on function public.library_digital_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_digital_v1(uuid, uuid, uuid) to service_role;

-- Reports. One function, several kinds, one shape: { kind, from, to, rows, totals }. Always campus-filtered; a campus filter narrows further.
create function public.library_report_v1(p_tenant_id uuid, p_actor_id uuid, p_kind text, p_from date default null, p_to date default null, p_campus uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_from date := coalesce(p_from, current_date - 30); v_to date := coalesce(p_to, current_date); v_rows jsonb; v_tot jsonb;
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff', 'accountant']);
  if v_to < v_from or v_to - v_from > 800 then raise exception 'choose a valid date range (up to about two years)' using errcode = '22023'; end if;
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  if p_kind = 'circulation' then
    select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'issued', d.issued, 'returned', d.returned) order by d.day), '[]'::jsonb) into v_rows from (
      select g.day::date as day, (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.issued_on = g.day::date and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus)) as issued,
             (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.returned_on = g.day::date and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus)) as returned
        from generate_series(v_from, v_to, interval '1 day') g(day)) d;
    v_tot := jsonb_build_object('issued', (select coalesce(sum((x->>'issued')::int), 0) from jsonb_array_elements(v_rows) x), 'returned', (select coalesce(sum((x->>'returned')::int), 0) from jsonb_array_elements(v_rows) x));
  elsif p_kind = 'overdue' then
    select coalesce(jsonb_agg(x order by (x->>'days_overdue')::int desc), '[]'::jsonb) into v_rows from (
      select jsonb_build_object('loan_id', l.id, 'title', b.title, 'accession_no', l.accession_no, 'borrower', coalesce(s.full_name, sp.full_name), 'admission_no', s.admission_no, 'due_on', l.due_on, 'days_overdue', current_date - l.due_on, 'campus_id', l.campus_id) as x
        from public.library_loans l join public.library_books b on b.tenant_id = l.tenant_id and b.id = l.book_id left join public.students s on s.tenant_id = l.tenant_id and s.id = l.student_id left join public.staff_profiles sp on sp.tenant_id = l.tenant_id and sp.id = l.staff_id
       where l.tenant_id = p_tenant_id and l.status = 'issued' and l.due_on < v_to and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus) order by l.due_on limit 500) q;
    v_tot := jsonb_build_object('count', jsonb_array_length(v_rows),
      'ageing', jsonb_build_object('d1_7', (select count(*) from jsonb_array_elements(v_rows) x where (x->>'days_overdue')::int between 1 and 7), 'd8_30', (select count(*) from jsonb_array_elements(v_rows) x where (x->>'days_overdue')::int between 8 and 30), 'd31_plus', (select count(*) from jsonb_array_elements(v_rows) x where (x->>'days_overdue')::int > 30)));
  elsif p_kind = 'fines' then
    select coalesce(jsonb_agg(x order by x->>'month'), '[]'::jsonb) into v_rows from (
      select jsonb_build_object('month', to_char(date_trunc('month', h.created_at), 'YYYY-MM'),
        'assessed_paise', coalesce(sum(h.amount_paise) filter (where h.action in ('fine.assessed', 'fine.replacement')), 0), 'paid_paise', coalesce(sum(h.amount_paise) filter (where h.action = 'fine.paid'), 0), 'waived_paise', coalesce(sum(h.amount_paise) filter (where h.action = 'fine.waived'), 0)) as x
        from public.library_fine_history h join public.library_loans l on l.tenant_id = h.tenant_id and l.id = h.loan_id
       where h.tenant_id = p_tenant_id and h.created_at::date between v_from and v_to and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus) group by date_trunc('month', h.created_at)) q;
    v_tot := jsonb_build_object('assessed_paise', (select coalesce(sum((x->>'assessed_paise')::bigint), 0) from jsonb_array_elements(v_rows) x), 'paid_paise', (select coalesce(sum((x->>'paid_paise')::bigint), 0) from jsonb_array_elements(v_rows) x),
      'waived_paise', (select coalesce(sum((x->>'waived_paise')::bigint), 0) from jsonb_array_elements(v_rows) x),
      'outstanding_paise', (select coalesce(sum(l.fine_paise), 0) from public.library_loans l where l.tenant_id = p_tenant_id and l.fine_status = 'pending' and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus)));
  elsif p_kind = 'popular' then
    select coalesce(jsonb_agg(x order by (x->>'loans')::int desc, x->>'title'), '[]'::jsonb) into v_rows from (
      select jsonb_build_object('book_id', b.id, 'title', b.title, 'author', b.author, 'category', b.category, 'loans', count(*), 'campus_id', b.campus_id) as x
        from public.library_loans l join public.library_books b on b.tenant_id = l.tenant_id and b.id = l.book_id
       where l.tenant_id = p_tenant_id and l.issued_on between v_from and v_to and private.library_scope_allows(v, l.campus_id, false) and (p_campus is null or l.campus_id = p_campus) group by b.id order by count(*) desc, b.title limit 20) q;
    v_tot := jsonb_build_object('titles', jsonb_array_length(v_rows));
  elsif p_kind = 'collection' then
    select coalesce(jsonb_agg(x order by x->>'category'), '[]'::jsonb) into v_rows from (
      select jsonb_build_object('category', b.category, 'titles', count(*), 'copies', coalesce(sum(b.total_copies), 0), 'available', coalesce(sum(b.available_copies), 0)) as x
        from public.library_books b where b.tenant_id = p_tenant_id and private.library_scope_allows(v, b.campus_id, false) and (p_campus is null or b.campus_id = p_campus) group by b.category) q;
    v_tot := jsonb_build_object('titles', (select coalesce(sum((x->>'titles')::int), 0) from jsonb_array_elements(v_rows) x), 'copies', (select coalesce(sum((x->>'copies')::int), 0) from jsonb_array_elements(v_rows) x),
      'by_status', coalesce((select jsonb_object_agg(s.status, s.n) from (select c.status, count(*)::integer n from public.library_copies c where c.tenant_id = p_tenant_id and private.library_scope_allows(v, c.campus_id, false) and (p_campus is null or c.campus_id = p_campus) group by c.status) s), '{}'::jsonb));
  elsif p_kind = 'campus' then
    select coalesce(jsonb_agg(x order by x->>'code'), '[]'::jsonb) into v_rows from (
      select jsonb_build_object('campus_id', c.id, 'code', c.code, 'name', c.name,
        'titles', (select count(*) from public.library_books b where b.tenant_id = p_tenant_id and b.campus_id = c.id),
        'copies', (select count(*) from public.library_copies k where k.tenant_id = p_tenant_id and k.campus_id = c.id and k.status <> 'retired'),
        'loans_in_range', (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.campus_id = c.id and l.issued_on between v_from and v_to),
        'overdue', (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.campus_id = c.id and l.status = 'issued' and l.due_on < current_date),
        'fines_pending_paise', coalesce((select sum(l.fine_paise) from public.library_loans l where l.tenant_id = p_tenant_id and l.campus_id = c.id and l.fine_status = 'pending'), 0)) as x
        from public.campuses c where c.tenant_id = p_tenant_id and c.status <> 'closed' and private.library_scope_allows(v, c.id, false) and (p_campus is null or c.id = p_campus)) q;
    v_tot := jsonb_build_object('campuses', jsonb_array_length(v_rows));
  else
    raise exception 'unknown report' using errcode = '22023';
  end if;
  return jsonb_build_object('kind', p_kind, 'from', v_from, 'to', v_to, 'campus_filter', p_campus, 'rows', v_rows, 'totals', v_tot);
end $$;
revoke all on function public.library_report_v1(uuid, uuid, text, date, date, uuid) from public, anon, authenticated;
grant execute on function public.library_report_v1(uuid, uuid, text, date, date, uuid) to service_role;

-- Audit trail: the library's own entries, newest first. A campus-scoped person sees entries about records of their campuses only.
create function private.library_audit_campus(p_tenant uuid, p_type text, p_id text) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare v_kind text;
begin
  if p_id is null or p_id !~ '^[0-9a-fA-F-]{36}$' then return array[null::uuid]; end if;
  v_kind := case p_type when 'library_books' then 'book' when 'library_copies' then 'copy' when 'library_loans' then 'loan' when 'library_reservations' then 'reservation' when 'library_acquisition_requests' then 'acquisition'
                        when 'library_digital_licenses' then 'license' when 'library_fine_disputes' then 'dispute' when 'library_fine_collections' then 'collection' when 'library_stock_discrepancies' then 'discrepancy' else null end;
  if v_kind is null then return array[null::uuid]; end if;
  return coalesce(private.library_campuses_of(v_kind, p_tenant, p_id::uuid), array[null::uuid]);
end $$;
revoke all on function private.library_audit_campus(uuid, text, text) from public, anon, authenticated;

create function public.library_audit_list_v1(p_tenant_id uuid, p_actor_id uuid, p_filters jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_limit integer := greatest(least(coalesce(nullif(p_filters->>'limit', '')::integer, 50), 200), 1); v_off integer := greatest(coalesce(nullif(p_filters->>'offset', '')::integer, 0), 0);
  v_action text := nullif(btrim(p_filters->>'action'), ''); v_from date := nullif(p_filters->>'from', '')::date; v_to date := nullif(p_filters->>'to', '')::date; v_total integer; v_items jsonb;
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  with base as (
    select a.* from public.dpdp_audit_logs a
     where a.tenant_id = p_tenant_id and a.action like 'library.%' and coalesce((a.metadata->>'companion')::boolean, false) = false
       and (v_action is null or a.action like replace(replace(v_action, '%', ''), '_', '') || '%') and (v_from is null or a.created_at::date >= v_from) and (v_to is null or a.created_at::date <= v_to)
       and (v->>'mode' = 'school_wide' or private.library_scope_allows(v, (private.library_audit_campus(a.tenant_id, a.resource_type, a.resource_id))[1], false)))
  select (select count(*) from base), coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc, q.id) from (
            select b.id, b.created_at, b.actor_user_id, b.actor_role, b.action, b.resource_type, b.resource_id, b.metadata from base b order by b.created_at desc, b.id limit v_limit offset v_off) q), '[]'::jsonb)
    into v_total, v_items;
  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;
revoke all on function public.library_audit_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.library_audit_list_v1(uuid, uuid, jsonb) to service_role;

-- A book's detail page: the book, its copy counts, licences, queue length and whether the person already holds or waits for it.
create function public.library_book_detail_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v jsonb; v_b public.library_books%rowtype; v_self uuid[] := '{}';
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  v := private.campus_scope_state(p_tenant_id, p_actor_id);
  select * into v_b from public.library_books where tenant_id = p_tenant_id and id = p_book_id;
  if not found then raise exception 'book not found' using errcode = 'P0404'; end if;
  if v->>'mode' = 'self_only' then v_self := private.library_self_campuses(p_tenant_id, p_actor_id);
    if not (v_b.campus_id is null or v_b.campus_id = any(v_self)) then raise exception 'book not found' using errcode = 'P0404'; end if;
  elsif not private.library_scope_allows(v, v_b.campus_id, false) then raise exception 'book not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('book', to_jsonb(v_b) - 'digital_storage_key' - 'next_copy_seq' || jsonb_build_object('has_digital_resource', v_b.digital_storage_key is not null),
    'campus', (select jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name) from public.campuses c where c.tenant_id = p_tenant_id and c.id = v_b.campus_id),
    'copies_by_status', coalesce((select jsonb_object_agg(s.status, s.n) from (select c.status, count(*)::integer n from public.library_copies c where c.tenant_id = p_tenant_id and c.book_id = p_book_id group by c.status) s), '{}'::jsonb),
    'queue_length', (select count(*) from public.library_reservations r where r.tenant_id = p_tenant_id and r.book_id = p_book_id and r.status = 'queued'),
    'active_loans', (select count(*) from public.library_loans l where l.tenant_id = p_tenant_id and l.book_id = p_book_id and l.status = 'issued'));
end $$;
revoke all on function public.library_book_detail_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_book_detail_v1(uuid, uuid, uuid) to service_role;

-- Digital access follows the campus rule too (Module 28). Same function as before with one added check, so its grants stay as they were.
create or replace function public.library_digital_access_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_book public.library_books%rowtype; v_type text; v_borrower uuid; v_l public.library_digital_licenses%rowtype; v_used integer; v_today timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc'; v_seen boolean := false;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  if not private.library_adapter_up(p_tenant_id, 'storage') then raise exception 'private storage adapter is unavailable' using errcode = 'P0503'; end if;
  select * into v_book from public.library_books where tenant_id = p_tenant_id and id = p_book_id and category = 'digital';
  if not found or v_book.digital_storage_key is null then raise exception 'digital resource not found' using errcode = 'P0404'; end if;
  -- the caller reads as themselves: a student as the student, a teacher as staff. Parents and office roles have no digital borrower identity.
  if v_role = 'student' then
    select id into v_borrower from public.students where tenant_id = p_tenant_id and user_id = p_actor_id and status::text = 'active' limit 1; v_type := 'student';
  elsif v_role = 'teacher' then
    select id into v_borrower from public.staff_profiles where tenant_id = p_tenant_id and user_id = p_actor_id limit 1; v_type := 'staff';
  end if;
  if v_borrower is null then raise exception 'caller is not an eligible digital borrower' using errcode = '42501'; end if;
  -- Module 28: a resource catalogued at a campus is for that campus's readers (school-level resources are for everyone)
  perform private.library_borrower_campus_check(p_tenant_id, v_book.campus_id, case when v_type = 'student' then v_borrower end, case when v_type = 'staff' then v_borrower end);
  -- lock candidate licences in id order; per-user daily limit is evaluated while holding the licence lock so concurrent opens cannot both pass
  for v_l in select * from public.library_digital_licenses where tenant_id = p_tenant_id and book_id = p_book_id and active and starts_on <= current_date and (ends_on is null or ends_on >= current_date)
               and v_type = any(allowed_borrower_types) order by id for update loop
    v_seen := true;
    select count(*) into v_used from public.library_digital_access_logs where tenant_id = p_tenant_id and license_id = v_l.id and user_id = p_actor_id and accessed_at >= v_today;
    if v_used < v_l.max_accesses_per_user_day then
      insert into public.library_digital_access_logs (tenant_id, license_id, book_id, user_id, borrower_type, borrower_id) values (p_tenant_id, v_l.id, p_book_id, p_actor_id, v_type, v_borrower);
      return jsonb_build_object('book_id', p_book_id, 'license_id', v_l.id, 'storage_key', v_book.digital_storage_key, 'storage_adapter', case when private.library_adapter_up(p_tenant_id, 'storage') then 'available' else 'unavailable' end);
    end if;
  end loop;
  if v_seen then raise exception 'daily access limit reached' using errcode = 'P0409'; end if;
  raise exception 'no valid licence for this resource' using errcode = 'P0409';
end $$;

-- Who the signed-in person may borrow for: themself (a student or a teacher) or the children the guardian-access contract verifies (a parent). Names are
-- only for the borrower picker; the verification itself is library_my_borrowers_v1's.
create function public.library_me_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_mine jsonb;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  v_mine := public.library_my_borrowers_v1(p_tenant_id, p_actor_id);
  return jsonb_build_object('role', v_role,
    'students', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'class_label', s.class_label, 'admission_no', s.admission_no) order by s.full_name)
                            from public.students s where s.tenant_id = p_tenant_id and s.id in (select x::uuid from jsonb_array_elements_text(coalesce(v_mine->'student_ids', '[]'::jsonb)) x)), '[]'::jsonb),
    'staff', (select jsonb_build_object('id', sp.id, 'name', sp.full_name) from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = nullif(v_mine->>'staff_id', '')::uuid));
end $$;
revoke all on function public.library_me_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_me_v1(uuid, uuid) to service_role;
