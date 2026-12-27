import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(process.cwd(), "supabase", "migrations");
const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
const sql = files.map((f) => readFileSync(join(DIR, f), "utf8")).join("\n");
// Strip comments so commented-out statements never count.
const code = sql.replace(/--.*$/gm, "");

const tables = [...code.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.(\w+)\s*\(([\s\S]*?)\n\);/gi)]
  .map((m) => ({ name: m[1]!, body: m[2]! }));

describe("migration source guard", () => {
  it("finds every table", () => {
    const expected = [
      "school_assistant_settings", "school_assistant_facts", "school_assistant_daily_stats", "chatbot_moderation_events", "chatbot_restrictions", "chatbot_handover_requests",
      "academic_sessions", "academic_wings", "bulk_import_jobs", "class_subjects", "classes", "guardians", "sections", "staff_profiles", "student_enrollments",
      "student_guardians", "subjects", "teacher_assignments", "tenant_invitations",
      "school_calendar_policies", "school_calendar_events", "school_announcements", "announcement_receipts", "certificate_sequences", "certificate_templates",
      "issued_certificates", "certificate_verification_logs", "bell_schedules", "timetable_slots", "teacher_substitutions", "homework_assignments",
      "homework_submissions", "grading_scales", "exam_terms", "exam_schedules", "exam_marks", "report_cards", "rpt_saved", "rpt_schedules", "rpt_subscriptions", "rpt_runs", "rpt_cache", "iam_events", "iam_member_state", "iam_extra_roles", "iam_access_grants", "iam_access_requests", "iam_policy", "iam_reviews", "iam_review_items", "iam_invite_campuses", "wf_definitions", "wf_versions", "wf_components", "wf_runs", "wf_run_steps", "wf_approvals", "wf_approval_assignees", "wf_delegations", "wf_sla_policies", "wf_tasks", "wf_schedules", "wf_policy", "wf_events", "wf_event_cursor", "int_connections", "int_credentials", "int_webhook_endpoints", "int_inbound_events", "int_subscriptions", "int_deliveries", "int_mappings", "int_sync_jobs", "int_sync_runs", "int_usage", "int_incidents", "int_events", "int_event_cursor", "hst_hostels", "hst_buildings", "hst_room_types", "hst_rooms", "hst_beds", "hst_staff", "hst_applications", "hst_allocations", "hst_transfers", "hst_leaves", "hst_rollcalls", "hst_rollcall_marks", "hst_incidents", "hst_incident_students", "hst_visitors", "hst_requests", "hst_events", "caf_facilities", "caf_counters", "caf_windows", "caf_closures", "caf_staff", "caf_categories", "caf_recipes", "caf_recipe_lines", "caf_items", "caf_variants", "caf_item_versions", "caf_menu_entries", "caf_productions", "caf_consumption", "caf_waste", "caf_plans", "caf_enrollments", "caf_meal_issues", "caf_shifts", "caf_orders", "caf_order_lines", "caf_refunds", "caf_documents", "caf_events", "alu_staff", "alu_attendance", "alu_consents", "alu_requests", "alu_groups", "alu_group_members", "alu_mentoring", "alu_mentorships", "alu_mentor_sessions", "alu_opportunities", "alu_signups", "alu_events", "alu_rsvps", "alu_campaigns", "alu_donors", "alu_pledges", "alu_contributions", "alu_documents", "alu_audit", "sp_duties", "sp_options", "sp_audit", "sup_profiles", "sup_participants", "sup_plans", "sup_plan_items", "sup_progress", "sup_accommodations", "sup_meetings", "sup_consents", "sup_referrals", "sup_tasks", "sup_documents", "sg_cases", "sg_entries", "sg_decisions", "sg_actions", "sg_access", "sg_documents", "sg_breakglass", "sg_acks", "sg_audit", "itm_duties", "itm_settings", "itm_assets", "itm_lifecycle", "itm_audit", "itm_assignments", "itm_relocations", "itm_inspections", "itm_room_profiles", "itm_readiness", "itm_tickets", "itm_ticket_events", "itm_contracts", "itm_vendor_reviews", "itm_software", "itm_licences", "itm_installs", "itm_posture", "itm_incidents", "itm_revocations", "itm_audit_campaigns", "itm_audit_items", "itm_documents", "cmp_frameworks", "cmp_duties", "cmp_audit", "cmp_versions", "cmp_standards", "cmp_std_reqs", "cmp_score_levels", "cmp_version_scopes", "cmp_adoptions", "cmp_obligations", "cmp_obligation_reqs", "cmp_obligation_history", "cmp_submissions", "cmp_evidence", "cmp_evidence_versions", "cmp_evidence_links", "cmp_evidence_reviews", "cmp_templates", "cmp_assessments", "cmp_schedules", "cmp_items", "cmp_item_history", "cmp_comments", "cmp_signoffs", "cmp_findings", "cmp_root_causes", "cmp_actions", "cmp_action_updates", "cmp_risks", "cmp_risk_versions", "cmp_risk_links", "hdk_duties", "hdk_audit", "hdk_counters", "hdk_categories", "hdk_calendars", "hdk_holidays", "hdk_sla_policies", "hdk_sla_targets", "hdk_teams", "hdk_team_members", "hdk_queues", "hdk_services", "hdk_service_campuses", "hdk_tickets", "hdk_events", "hdk_messages", "hdk_attachments", "hdk_assignments", "hdk_escalations", "hdk_sla_events", "hdk_approvals", "hdk_refs", "hdk_ratings", "hdk_articles", "hdk_article_versions", "hdk_article_docs", "hdk_article_feedback", "promotion_batches",
      "payment_gateway_orders", "payment_refunds", "pt_conversations", "pt_messages", "in_app_notifications",
      "curriculum_frameworks", "curriculum_chapters", "curriculum_topics", "competencies", "assessment_competency_mappings", "student_competency_evidence",
      "competency_progress_snapshots", "holistic_observations", "learning_gap_detections", "academic_interventions", "ai_grading_jobs", "ai_grading_suggestions", "teacher_approval_records",
      "financial_years", "accounting_periods", "chart_of_accounts", "accounting_rule_versions", "journal_entries", "journal_entry_lines", "bank_accounts",
      "bank_statement_imports", "bank_statement_lines", "reconciliation_matches",
      "budgets", "budget_lines", "budget_revisions", "budget_commitments", "vendors", "purchase_indents", "purchase_indent_lines", "vendor_quotations", "purchase_orders", "purchase_order_lines",
            "chatbot_messages", "chatbot_sessions", "event_activity_history", "event_approvals", "event_budget_lines", "event_certificate_issuances", "event_guardian_consents", "event_guests", "event_participations", "event_reminders", "event_resources", "event_support_requests", "house_memberships", "house_points_ledger", "infirmary_visits", "job_applications", "job_openings", "leave_policies", "library_books", "library_loans", "library_reservations", "payroll_runs", "payroll_slips", "school_clubs", "school_events", "school_houses", "school_knowledge_chunks", "school_knowledge_docs", "staff_leave_balances", "staff_leave_requests", "staff_salary_structures", "student_discipline_records", "student_health_profiles", "student_scholarships",
      "goods_receipt_notes", "goods_receipt_lines", "vendor_invoices", "invoice_matching_results", "cash_flow_forecasts", "financial_scenarios", "financial_anomalies",
      "ai_provider_configs", "ai_tenant_quotas", "ai_usage_logs", "ai_agent_tasks", "ai_action_proposals", "chatbot_feedback",
      "comms_broadcasts", "comms_channel_configs", "comms_delivery_logs", "comms_guardian_consents", "comms_templates",
      "ops_rule_configurations", "ops_scan_runs", "ops_health_snapshots", "ops_alerts",
      "platform_billing_config", "platform_plans", "platform_plan_prices", "tenant_subscriptions", "platform_subscription_orders", "platform_subscription_invoices", "platform_webhook_events", "platform_billing_audit",
      "gate_visitors", "student_gate_passes", "inventory_items", "inventory_transactions", "inventory_stock_audits", "fixed_assets", "asset_custody_logs", "asset_maintenance_logs",
      "med_designations", "med_profiles", "med_conditions", "med_contacts", "med_consents", "med_supplies", "med_batches", "med_medications", "med_administrations", "med_visits", "med_incidents", "med_incident_events", "med_notices", "med_documents", "med_immunizations", "med_screenings", "med_stock_movements", "wel_referrals", "wel_cases", "wel_case_notes", "wel_followups", "wel_case_events", "med_emergency_access", "med_access_log", "med_disclosures", "med_maintenance_runs",
      "fac_settings", "fac_teams", "fac_staff", "fac_vendor_users", "fac_locations", "fac_requests", "fac_checklists", "fac_schedules", "fac_inspections", "fac_work_orders", "fac_events", "fac_compliance", "fac_parts", "fac_costs", "fac_budgets", "fac_downtime", "fac_service_contracts", "fac_service_records", "fac_documents", "fac_runs",
      "admission_applications", "attendance_sessions", "student_attendance_records", "staff_attendance_records", "biometric_device_mappings",
      "admission_leads", "admission_stage_history", "adms_devices", "adms_pin_map", "apaar_records", "attendance_daily", "attendance_punches", "breach_incidents", "campus_media",
      "cbse_disclosures", "consent_events", "consent_notice_versions", "domain_events", "dpdp_audit_logs", "erasure_requests",
      "fee_collect_requests", "fee_payment_allocations", "fee_payments", "fee_structures", "message_logs", "notification_preferences",
      "platform_admins", "plugin_catalog", "pulse_digests", "site_blocks", "site_pages", "student_invoices", "students", "tally_connectors", "tally_ledger_map", "tally_sync_queue", "tenant_entitlements",
      "tenant_memberships", "tenant_wallets", "tenants",
      "student_transport_assignments", "transport_boarding_events", "transport_documents", "transport_notices", "transport_partners", "transport_routes", "transport_staff", "transport_stops", "transport_telemetry_daily", "transport_trips", "transport_vehicles", "upi_mandates", "wallet_ledger",
      "transport_zones", "transport_vehicle_specs", "transport_applications", "transport_gps_events", "transport_incidents", "transport_maintenance_logs", "transport_fuel_logs", "transport_charge_schedules", "transport_fee_clearance_snapshots", "transport_fee_clearance_history",
      "webhook_events", "whatsapp_accounts", "whatsapp_templates",
      "eklavya_conversations", "eklavya_tickets", "eklavya_blocklist",
      "exam_locks", "exam_mark_submissions", "exam_marks_history", "exam_mark_moderations", "exam_results_handoffs",
      "exam_components", "exam_sessions", "exam_session_versions", "exam_session_candidates",
      "exam_venues", "exam_session_rooms", "exam_seating_needs", "exam_seating_plans", "exam_seat_allocations", "exam_seat_overrides", "exam_invigilation_duties",
      "exam_questions", "exam_question_versions", "exam_question_answer_keys", "exam_question_outcomes", "exam_blueprints", "exam_blueprint_versions", "exam_papers", "exam_paper_revisions", "exam_paper_sets", "exam_paper_items",
      "exam_attendance_sheets", "exam_attendance", "exam_attendance_events", "exam_incidents", "exam_incident_events", "exam_malpractice_cases", "exam_malpractice_evidence", "exam_malpractice_events", "exam_rubrics", "exam_rubric_versions", "exam_rubric_evaluations", "exam_rubric_evaluation_revisions", "exam_reevaluation_policies", "exam_reevaluation_requests", "exam_reevaluation_events",
      "exam_supplementary_policies", "exam_supplementary_candidates", "exam_omr_templates", "exam_omr_batches", "exam_omr_sheets", "exam_omr_scores", "exam_board_export_profiles", "exam_board_exports", "exam_board_export_rows", "exam_external_adapters", "exam_adapter_requests", "exam_event_inbox", "exam_reeval_queue",
      "exam_eligibility_rules", "exam_candidate_registrations", "exam_registration_subjects", "exam_registration_events", "exam_eligibility_evaluations", "exam_eligibility_exceptions", "exam_admit_cards", "exam_admit_card_versions",
      "campus_credentials", "credential_scans", "alumni_profiles", "feedback_tickets", "feedback_ticket_events", "lost_found_items", "lost_found_claims", "classroom_links", "push_subscriptions",
      "inventory_locations", "inventory_stock_levels", "inventory_transfers", "inventory_adjustment_requests", "procurement_settings", "quotation_evaluations", "procurement_quotation_exceptions", "procurement_document_links", "asset_capitalizations",
      "membership_scopes", "campuses", "campus_code_aliases", "tenant_campus_settings", "student_campus_placements", "campus_change_requests", "multicampus_audit_events", "trusts", "trust_memberships", "trust_schools", "trust_access_grants", "trust_change_requests", "student_intake_links", "student_intake_submissions", "school_support_tickets", "school_support_messages",
      "certificate_type_configs", "certificate_template_versions", "certificate_serial_policies", "certificate_requests", "certificate_request_history",
      "certificate_no_dues_clearances", "certificate_serial_ledger", "certificate_approvals", "certificate_vault_artifacts", "certificate_download_logs",
      "certificate_signature_records", "certificate_issued_snapshots", "certificate_verification_tokens", "certificate_cancellations",
      "documents", "document_versions", "document_shares", "document_attachment_grants", "document_reminders", "document_requirements", "document_access_log",
      "comms_audit_events", "comms_template_versions", "comms_contact_points", "comms_preferences", "comms_quiet_hours", "comms_quotas", "comms_usage_daily", "comms_emergencies", "comms_outbox", "comms_campaigns", "comms_system_templates",
      ...["student_leave_requests", "lesson_plans", "reception_blocklist", "reception_pickup_handovers", "reception_visit_documents", "library_document_links","library_copies","library_borrowing_policies","library_adapters","library_circulation_history","library_renewal_requests","library_fine_history","library_fine_disputes","library_fine_collections","library_digital_licenses","library_digital_access_logs","library_stocktakes","library_stock_discrepancies","library_event_outbox","library_acquisition_requests","library_acquisition_items","library_acquisition_receipts"],
      "ext_duties", "ext_programmes", "ext_programme_versions", "ext_club_links", "ext_enrolments", "ext_sessions", "ext_staff_assignments", "ext_pickup_authorisations", "ext_attendance", "ext_pickup_events", "ext_billing_records", "ext_notifications", "ext_audit",
      "fam_contact_changes", "fam_contact_change_events", "fam_contact_outbox", "fam_settings", "fam_adapters", "fam_link_events", "fam_relationship_evidence", "fam_access_grants", "fam_custody_orders", "fam_custody_restrictions", "fam_households", "fam_household_members", "fam_student_relations", "fam_emergency_contacts", "fam_pickup_authorizations", "fam_cases", "fam_case_events", "fam_access_log", "fam_consent_notices", "fam_consent_requests", "fam_consents", "fam_consent_state", "fam_comm_prefs", "fam_dispatches", "fam_duplicate_candidates", "fam_merge_requests",
      "site_assets", "site_asset_references", "site_asset_history", "site_circular_publications", "site_disclosure_publications", "site_publication_settings", "site_page_revisions", "site_publication_history", "site_redirects", "site_form_submissions",
      "site_forms", "site_form_versions", "site_campaigns", "site_form_submission_data", "site_form_consents", "site_legacy_cutovers", "site_domains", "site_domain_events", "site_analytics_settings", "site_analytics_daily", "site_analytics_daily_totals", "site_analytics_visitors",
      "admission_applicant_access", "admission_application_counters", "admission_application_documents", "admission_application_guardians", "admission_application_history", "admission_application_submissions", "admission_approval_consumption", "admission_approvals", "admission_assessment_bookings", "admission_assessments", "admission_call_logs", "admission_comms_outbox", "admission_counsellors", "admission_document_requirements", "admission_fee_charges", "admission_followups", "admission_form_versions", "admission_handoffs", "admission_lead_assignments", "admission_lead_duplicates", "admission_lead_sources", "admission_merit_entries", "admission_merit_lists", "admission_merit_policies", "admission_offers", "admission_score_log", "admission_seat_matrix", "admission_settings", "admission_waitlist",
      "result_policy_versions", "result_handoff_ingestions", "result_batches", "result_student_records", "result_moderation_proposals", "result_approvals", "result_batch_history", "result_published_snapshots", "report_card_versions",
      "fee_heads", "fee_plan_installments", "fee_assignments", "fee_concession_policies", "fee_waiver_requests", "fee_adjustments", "fee_receipts", "fee_ledger_entries", "fee_reconciliation_runs", "fee_reconciliation_items",
      "cost_centres", "tax_codes", "finance_vouchers", "period_reopen_requests", "recurring_journal_templates", "finance_event_postings",
      "hr_statutory_policies", "hr_work_shifts", "hr_employee_records", "hr_employment_events", "hr_loans", "hr_loan_repayments", "hr_reimbursements", "hr_payroll_adjustments", "hr_fnf_settlements", "hr_employee_documents",
      "rec_settings", "rec_approvals", "rec_workforce_plans", "rec_requisitions", "rec_job_descriptions", "rec_application_forms", "rec_postings", "rec_candidates", "rec_candidate_consents", "rec_candidate_documents", "rec_candidate_access_log", "rec_candidate_tokens", "rec_applications", "rec_application_events", "rec_assessment_templates", "rec_assessments", "rec_scorecard_templates", "rec_interviews", "rec_interview_panel", "rec_scorecards", "rec_external_adapters", "rec_outbox", "rec_offers", "rec_verification_checks", "rec_references", "rec_joinings", "rec_joining_items", "rec_onboarding_handoffs", "rec_talent_pool", "rec_costs",
      "retention_policies", "school_offboarding", "school_offboarding_memberships", "school_offboarding_events", "school_offboarding_holds", "school_offboarding_approvals",
    ];
    expect(tables.map((t) => t.name).sort()).toEqual([...expected].sort());
  });

  it.each(tables.map((t) => t.name))("%s enables AND forces row level security", (name) => {
    expect(code).toMatch(new RegExp(`alter\\s+table\\s+public\\.${name}\\s+enable\\s+row\\s+level\\s+security`, "i"));
    expect(code).toMatch(new RegExp(`alter\\s+table\\s+public\\.${name}\\s+force\\s+row\\s+level\\s+security`, "i"));
  });

  it("tenant-scoped tables have tenant_id NOT NULL REFERENCES tenants and a tenant-leading index/PK", () => {
    const scoped = tables.filter((t) => !["tenants", "trusts", "trust_memberships", "trust_change_requests", "multicampus_audit_events", "comms_system_templates", "plugin_catalog", "platform_admins", "platform_billing_config", "platform_plans", "platform_plan_prices", "platform_webhook_events", "platform_billing_audit", "retention_policies", "eklavya_conversations", "eklavya_tickets", "eklavya_blocklist"].includes(t.name));
    expect(scoped.length).toBe(762);
    for (const t of scoped) {
      // the tenant reference is in the table, or added by a later migration (school_support_messages, migration 060)
      const laterFk = new RegExp(`alter\\s+table\\s+public\\.${t.name}\\s+add\\s+constraint\\s+\\w+\\s+foreign\\s+key\\s*\\(\\s*tenant_id\\s*\\)\\s+references\\s+public\\.tenants\\s*\\(\\s*id\\s*\\)`, "i");
      if (!laterFk.test(code)) expect(t.body, t.name).toMatch(/tenant_id\s+uuid\s+not\s+null\s+references\s+public\.tenants\s*\(id\)/i);
      else expect(t.body, t.name).toMatch(/tenant_id\s+uuid\s+not\s+null/i);
      const leadingIndex = new RegExp(`create\\s+(?:unique\\s+)?index\\s+\\w+\\s+on\\s+public\\.${t.name}\\s*\\(\\s*tenant_id\\b`, "i");
      const leadingPk = /primary\s+key\s*\(\s*tenant_id\b/i;
      const leadingUnique = /unique\s*\(\s*tenant_id\b/i;
      expect(leadingIndex.test(code) || leadingPk.test(t.body) || leadingUnique.test(t.body), t.name).toBe(true);
    }
  });

  it("never grants anything to anon or PUBLIC", () => {
    const grants = [...code.matchAll(/grant\s+[\s\S]*?;/gi)].map((m) => m[0]!.replace(/\s+/g, " "));
    for (const g of grants) {
      expect(g, g).not.toMatch(/\bto\b[^;]*\b(anon|public)\b/i);
    }
  });

  it("never grants write/dangerous privileges or ALL to authenticated", () => {
    const grants = [...code.matchAll(/grant\s+([\s\S]*?)\s+on\s+[\s\S]*?\bto\b([\s\S]*?);/gi)];
    for (const [full, privs, to] of grants) {
      if (!/\bauthenticated\b/i.test(to!)) continue;
      expect(privs, full).not.toMatch(/\b(all|insert|update|delete|truncate|trigger|references)\b/i);
    }
  });

  it("revokes all table privileges from anon/authenticated before granting", () => {
    for (const t of tables) {
      expect(code, t.name).toMatch(new RegExp(`revoke\\s+all\\s+on[^;]*public\\.${t.name}\\b[^;]*from[^;]*\\banon\\b[^;]*\\bauthenticated\\b`, "i"));
    }
  });

  it("keeps encrypted channel credentials completely unreadable to client roles", () => {
    expect(code).toMatch(/revoke\s+all\s+on\s+public\.comms_channel_configs\s+from\s+public,\s*anon,\s*authenticated/i);
    expect(code).not.toMatch(/grant\s+select[^;]*\bcomms_channel_configs\b[^;]*\bauthenticated\b/i);
    expect(code).not.toMatch(/create\s+policy\s+\w+\s+on\s+public\.comms_channel_configs/i);
  });

  it("every SECURITY DEFINER function pins search_path to '' and revokes EXECUTE from PUBLIC and anon", () => {
    const fns = [...code.matchAll(/create\s+(?:or\s+replace\s+)?function\s+([\w.]+)\s*\(([\s\S]*?)\)\s*returns[\s\S]*?\$\$[\s\S]*?\$\$;/gi)]
      .filter((m) => /security\s+definer/i.test(m[0]!));
    expect(fns.length).toBeGreaterThanOrEqual(80);
    for (const m of fns) {
      const name = m[1]!;
      expect(m[0], name).toMatch(/set\s+search_path\s*=\s*''/i);
      const revoke = new RegExp(`revoke\\s+all\\s+on\\s+function\\s+${name.replace(".", "\\.")}\\b[^;]*from[^;]*\\bpublic\\b[^;]*\\banon\\b`, "i");
      expect(code, name).toMatch(revoke);
    }
  });

  it("no function sets a non-empty search_path", () => {
    for (const m of code.matchAll(/set\s+search_path\s*=\s*([^\s]+)/gi)) expect(m[1]).toBe("''");
  });

  it("auth.uid() is always wrapped as (select auth.uid())", () => {
    // Applied migrations are never edited, so a function written with a bare auth.uid() and then redefined, wrapped,
    // by a later migration is fine: only its latest definition runs. Listed by file, function and the fixing file.
    const REDEFINED_LATER: Record<string, { fn: string; by: string }> = {
      "20261217000055_membership_designations.sql": { fn: "private.audit_membership_designation", by: "20261217000060_migration_guard_fixes.sql" },
    };
    for (const [file, { fn, by }] of Object.entries(REDEFINED_LATER)) {
      const fixed = readFileSync(join(DIR, by), "utf8").replace(/--.*$/gm, "");
      expect(fixed, by).toContain(`create or replace function ${fn}()`);
      expect(fixed, by).toContain("(select auth.uid())");
      expect(fixed.match(/auth\.uid\(\)/g)?.length, by).toBe((fixed.match(/\(select auth\.uid\(\)\)/g) ?? []).length);
      expect(files, file).toContain(file);
    }
    const bad = files.filter((f) => !(f in REDEFINED_LATER)).flatMap((f) => {
      const c = readFileSync(join(DIR, f), "utf8").replace(/--.*$/gm, "");
      return [...c.matchAll(/auth\.uid\(\)/gi)].filter((m) => !/\(\s*select\s+$/i.test(c.slice(Math.max(0, m.index! - 8), m.index!))).map(() => f);
    });
    expect(bad).toEqual([]);
    // the listed file has exactly one bare call, the one the later migration replaces
    const d055 = readFileSync(join(DIR, "20261217000055_membership_designations.sql"), "utf8").replace(/--.*$/gm, "");
    expect([...d055.matchAll(/auth\.uid\(\)/g)].filter((m) => !/\(\s*select\s+$/i.test(d055.slice(Math.max(0, m.index! - 8), m.index!)))).toHaveLength(1);
  });

  it("Phase 2 tables are never writable or truncatable by anon/authenticated", () => {
    const phase2 = ["site_pages", "site_blocks", "cbse_disclosures", "campus_media"];
    for (const t of phase2) {
      expect(code, t).not.toMatch(new RegExp(`grant[^;]*\\b(insert|update|delete|truncate|all)\\b[^;]*on[^;]*public\\.${t}\\b[^;]*to[^;]*\\b(anon|authenticated|public)\\b`, "i"));
    }
  });

  it("campus_media enforces DPDP consent and tenant-scoped keys in the schema itself", () => {
    expect(code).toMatch(/campus_media_public_requires_consent[\s\S]*not is_public or not contains_students or parental_consent_verified/i);
    expect(code).toMatch(/parental_consent_verified\s+boolean\s+not\s+null\s+default\s+false/i);
    expect(code).toMatch(/is_public\s+boolean\s+not\s+null\s+default\s+false/i);
    expect(code).toMatch(/campus_media_key_scoped/i);
  });

  it("audit log revokes writes from every role and uses guard triggers", () => {
    expect(code).toMatch(/revoke\s+all\s+on\s+public\.dpdp_audit_logs\s+from[^;]*service_role/i);
    expect(code).not.toMatch(/grant[^;]*\b(update|delete|truncate)\b[^;]*on\s+public\.dpdp_audit_logs/i);
    expect(code).toMatch(/before\s+update\s+on\s+public\.dpdp_audit_logs/i);
    expect(code).toMatch(/before\s+delete\s+on\s+public\.dpdp_audit_logs/i);
    expect(code).toMatch(/before\s+truncate\s+on\s+public\.dpdp_audit_logs/i);
  });
});
