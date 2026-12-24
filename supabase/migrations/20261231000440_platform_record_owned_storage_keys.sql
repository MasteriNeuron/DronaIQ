-- The general media read route signs any private key of the caller's school for any media staff member. Migration 000390 excluded Module 25 documents only,
-- so certificates, library files, card photographs, HR, recruitment and other record attachments could still be opened there, past their own module's access
-- checks and logs. This widens the same function (name and grants unchanged) to every column that holds a record's private file. Website media
-- (site_assets, campus_media) stays readable. Recovery: re-run the body from 20261231000390.
create or replace function public.docs_storage_key_managed_v1(p_tenant_id uuid, p_storage_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.document_versions x where x.tenant_id = p_tenant_id and x.storage_key = p_storage_key)
      or exists (select 1 from public.certificate_vault_artifacts x where x.tenant_id = p_tenant_id and x.storage_key = p_storage_key)
      or exists (select 1 from public.library_books x where x.tenant_id = p_tenant_id and x.digital_storage_key = p_storage_key)
      or exists (select 1 from public.campus_credentials x where x.tenant_id = p_tenant_id and x.photo_storage_key = p_storage_key)
      or exists (select 1 from public.hr_employee_documents x where x.tenant_id = p_tenant_id and x.storage_key = p_storage_key)
      or exists (select 1 from public.rec_candidate_documents x where x.tenant_id = p_tenant_id and x.storage_key = p_storage_key)
      or exists (select 1 from public.job_applications x where x.tenant_id = p_tenant_id and x.resume_storage_key = p_storage_key)
      or exists (select 1 from public.staff_leave_requests x where x.tenant_id = p_tenant_id and x.attachment_storage_key = p_storage_key)
      or exists (select 1 from public.student_scholarships x where x.tenant_id = p_tenant_id and x.supporting_doc_storage_key = p_storage_key)
      or exists (select 1 from public.ai_grading_jobs x where x.tenant_id = p_tenant_id and x.submission_storage_key = p_storage_key)
      or exists (select 1 from public.transport_documents x where x.tenant_id = p_tenant_id and x.file_key = p_storage_key)
      or exists (select 1 from public.gate_visitors x where x.tenant_id = p_tenant_id and x.photo_storage_key = p_storage_key)
      or exists (select 1 from public.alumni_profiles x where x.tenant_id = p_tenant_id and x.photo_storage_key = p_storage_key)
      or exists (select 1 from public.lost_found_items x where x.tenant_id = p_tenant_id and x.photo_storage_key = p_storage_key)
      or exists (select 1 from public.school_knowledge_docs x where x.tenant_id = p_tenant_id and x.source_storage_key = p_storage_key)
      or exists (select 1 from public.asset_maintenance_logs x where x.tenant_id = p_tenant_id and x.attachment_storage_key = p_storage_key)
      or exists (select 1 from public.vendor_invoices x where x.tenant_id = p_tenant_id and x.attachment_storage_key = p_storage_key)
      or exists (select 1 from public.vendor_quotations x where x.tenant_id = p_tenant_id and x.attachment_storage_key = p_storage_key);
$$;
