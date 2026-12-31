-- A book created with fewer available copies than its total gets the difference recorded as `missing` copies.
-- The comment on the trigger says those copies are "reported", but no discrepancy was written, so nobody was ever told.
-- The trigger now writes one `legacy_copies_created` discrepancy for the book (the library can review and acknowledge it),
-- and books that already have unreported missing copies get one too.
create or replace function private.library_seed_copies_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare i integer; v_missing integer := 0;
begin
  for i in 1..new.total_copies loop
    insert into public.library_copies (tenant_id, book_id, accession_no, status, shelf_location)
    values (new.tenant_id, new.id, private.library_next_accession(new.tenant_id, new.id), case when i <= new.available_copies then 'available' else 'missing' end, new.shelf_location);
    if i > new.available_copies then v_missing := v_missing + 1; end if;
  end loop;
  if v_missing > 0 then
    insert into public.library_stock_discrepancies (tenant_id, book_id, kind, subject_key, details)
    values (new.tenant_id, new.id, 'legacy_copies_created', v_missing::text || ':' || (new.total_copies - v_missing)::text,
            jsonb_build_object('created', v_missing, 'recorded_total', new.total_copies, 'note', 'copies not recorded as available were added as missing; find them or retire them'))
    on conflict do nothing;
  end if;
  return null;
end $$;

insert into public.library_stock_discrepancies (tenant_id, book_id, kind, subject_key, details)
select c.tenant_id, c.book_id, 'legacy_copies_created', count(*)::text || ':' || (b.total_copies - count(*))::text,
       jsonb_build_object('created', count(*), 'recorded_total', b.total_copies, 'note', 'copies not recorded as available were added as missing; find them or retire them')
  from public.library_copies c
  join public.library_books b on b.tenant_id = c.tenant_id and b.id = c.book_id
 where c.status = 'missing'
   and not exists (select 1 from public.library_stock_discrepancies d where d.tenant_id = c.tenant_id and d.book_id = c.book_id and d.kind = 'legacy_copies_created')
 group by c.tenant_id, c.book_id, b.total_copies
on conflict do nothing;
