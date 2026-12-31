-- Module 15 final security patch: guardian reads of transport_notices follow Module 4 for the TRANSPORT category.
--
-- Defect: migration 015003 moved five legacy transport policies onto private.transport_guardian_can_read(), but transport_notices_select
-- (migration 042) still trusted private.is_guardian_of(). Without Module 4 that is only "a link exists"; with Module 4 it is the 'basic'
-- category. A guardian whose link is revoked, suspended or disputed, who is under a custody order, or who has a category_block on
-- 'transport' could therefore still read route notices by querying the table directly (the parent summary RPC was already correct).
--
-- This policy uses the SAME decision as the other legacy transport tables (015003), so the table fails closed for guardians while
-- Module 4 is absent, and follows verification, suspension, dispute, custody and category_block[transport] when it is present.
-- Staff access, the assignment and expiry clauses, and the route/school-wide notice semantics are unchanged.
-- Idempotent and independent of the order in which Module 4 is applied.

drop policy if exists transport_notices_select on public.transport_notices;
create policy transport_notices_select on public.transport_notices for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
      or (
        expires_at > now()
        and exists (
          select 1 from public.student_transport_assignments a
          where a.tenant_id = transport_notices.tenant_id
            and (transport_notices.route_id is null or a.route_id = transport_notices.route_id)
            and a.status = 'active' and a.effective_from <= current_date
            and (a.effective_to is null or a.effective_to >= current_date)
            and private.transport_guardian_can_read(a.tenant_id, a.student_id)
        )
      )
    )
  );
