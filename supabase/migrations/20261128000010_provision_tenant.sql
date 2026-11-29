-- DronaIQ Phase 2 / 010 — One-shot, atomic tenant provisioning.
-- Everything below happens in a single transaction: a failure leaves no half-built school behind.

create function public.provision_tenant(p_payload jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_page      jsonb;
  v_block     jsonb;
  v_page_id   uuid;
  v_t         jsonb := p_payload -> 'tenant';
  v_actor     jsonb := coalesce(p_payload -> 'actor', '{}'::jsonb);
begin
  if v_t is null then
    raise exception 'tenant is required' using errcode = '22023';
  end if;

  insert into public.tenants (slug, custom_domain, custom_domain_verified_at, institution_type, board, name, city, state,
                              student_band, status, theme_id, brand_config)
  values (
    v_t ->> 'slug', v_t ->> 'custom_domain', null,
    coalesce((v_t ->> 'institution_type')::public.institution_type, 'k12_school'),
    (v_t ->> 'board')::public.education_board, v_t ->> 'name', v_t ->> 'city', v_t ->> 'state', v_t ->> 'student_band',
    coalesce((v_t ->> 'status')::public.tenant_status, 'trial'),
    coalesce((v_t ->> 'theme_id')::public.theme_id, 'evergreen-heritage'),
    coalesce(v_t -> 'brand_config', '{}'::jsonb))
  returning id into v_tenant_id;

  insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier, config, valid_until)
  select v_tenant_id, e.plugin_key, coalesce(e.enabled, true), coalesce(e.plan_tier, 'trial'::public.plan_tier),
         coalesce(e.config, '{}'::jsonb), e.valid_until
  from jsonb_to_recordset(coalesce(p_payload -> 'entitlements', '[]'::jsonb))
       as e(plugin_key text, enabled boolean, plan_tier public.plan_tier, config jsonb, valid_until timestamptz);

  -- Site-wide blocks (header, footer).
  for v_block in select * from jsonb_array_elements(coalesce(p_payload -> 'global_blocks', '[]'::jsonb)) loop
    insert into public.site_blocks (tenant_id, page_id, block_type, variant, position, enabled, content)
    values (v_tenant_id, null, v_block ->> 'block_type', v_block ->> 'variant',
            coalesce((v_block ->> 'position')::int, 0), coalesce((v_block ->> 'enabled')::boolean, true),
            coalesce(v_block -> 'content', '{}'::jsonb));
  end loop;

  for v_page in select * from jsonb_array_elements(coalesce(p_payload -> 'pages', '[]'::jsonb)) loop
    insert into public.site_pages (tenant_id, slug, title, seo, status, show_in_nav, sort_order)
    values (v_tenant_id, v_page ->> 'slug', v_page ->> 'title', coalesce(v_page -> 'seo', '{}'::jsonb),
            coalesce((v_page ->> 'status')::public.site_page_status, 'published'),
            coalesce((v_page ->> 'show_in_nav')::boolean, false), coalesce((v_page ->> 'sort_order')::int, 0))
    returning id into v_page_id;

    for v_block in select * from jsonb_array_elements(coalesce(v_page -> 'blocks', '[]'::jsonb)) loop
      insert into public.site_blocks (tenant_id, page_id, block_type, variant, position, enabled, content)
      values (v_tenant_id, v_page_id, v_block ->> 'block_type', v_block ->> 'variant',
              coalesce((v_block ->> 'position')::int, 0), coalesce((v_block ->> 'enabled')::boolean, true),
              coalesce(v_block -> 'content', '{}'::jsonb));
    end loop;
  end loop;

  insert into public.cbse_disclosures (tenant_id, section, item_key, label, value, document_url, self_attested,
                                       issued_on, expiry_date, display_order)
  select v_tenant_id, d.section, d.item_key, d.label, d.value, d.document_url, coalesce(d.self_attested, false),
         d.issued_on, d.expiry_date, coalesce(d.display_order, 0)
  from jsonb_to_recordset(coalesce(p_payload -> 'disclosures', '[]'::jsonb))
       as d(section public.cbse_section, item_key text, label text, value text, document_url text,
            self_attested boolean, issued_on date, expiry_date timestamptz, display_order int);

  insert into public.campus_media (tenant_id, storage_key, kind, album, caption, alt_text, contains_students,
                                   parental_consent_verified, consent_verified_at, is_public, sort_order)
  select v_tenant_id, 'tenants/' || v_tenant_id::text || '/' || m.file, coalesce(m.kind, 'image'::public.media_kind),
         m.album, m.caption, coalesce(m.alt_text, ''), coalesce(m.contains_students, true),
         coalesce(m.parental_consent_verified, false),
         case when coalesce(m.parental_consent_verified, false) then now() end,
         coalesce(m.is_public, false), coalesce(m.sort_order, 0)
  from jsonb_to_recordset(coalesce(p_payload -> 'media', '[]'::jsonb))
       as m(file text, kind public.media_kind, album text, caption text, alt_text text, contains_students boolean,
            parental_consent_verified boolean, is_public boolean, sort_order int);

  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, ip_hash, metadata)
  values (v_tenant_id, nullif(v_actor ->> 'user_id', '')::uuid, coalesce(v_actor ->> 'role', 'system'),
          'tenant.provisioned', 'tenant', v_tenant_id::text, p_payload ->> 'ip_hash',
          jsonb_build_object('slug', v_t ->> 'slug', 'theme_id', coalesce(v_t ->> 'theme_id', 'evergreen-heritage'),
                             'pages', jsonb_array_length(coalesce(p_payload -> 'pages', '[]'::jsonb))));

  return v_tenant_id;
end $$;
revoke all on function public.provision_tenant(jsonb) from public, anon, authenticated;
grant execute on function public.provision_tenant(jsonb) to service_role;
