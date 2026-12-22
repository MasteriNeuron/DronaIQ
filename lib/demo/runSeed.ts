import type { Rpc } from "@/lib/db/rpc";
import { RpcError } from "@/lib/db/rpc";
import { createFinanceIntelligenceService } from "@/lib/modules/finance/intelligence-service";
import { createFinanceService } from "@/lib/modules/finance/service";
import { createOpsIntelligenceService } from "@/lib/modules/ops-intelligence/service";
import { provisionTenant } from "@/lib/provisioning/provision";
import { buildDemoPlan, DEMO_NAME, DEMO_PLUGINS, DEMO_SLUG, DEMO_USERS, demoId, GUARDIAN_OF_PARENT_USER, STUDENT_KEYS, TEACHER_STAFF_ID, type DemoUserKey, type Row } from "./nalanda";

/** The two things the seeder needs from a database: write rows by key, and call functions. Supabase and the test database both fit. */
export interface SeedDb {
  upsert(table: string, rows: Row[], onConflict: string): Promise<void>;
  /** Insert rows that are not there yet and leave existing ones exactly as they are (for records that must never be rewritten). */
  insertIgnore(table: string, rows: Row[], onConflict: string): Promise<void>;
  select(table: string, match: Row): Promise<Row[]>;
  rpc: Rpc["rpc"];
}
export interface SeedAuth { ensureUser(email: string, fullName: string): Promise<{ id: string; created: boolean }> }

export interface SeedOptions { db: SeedDb; auth: SeedAuth; now?: Date; runOpsScan?: boolean; log?: (line: string) => void }
export interface SeedResult { tenantId: string; users: Array<{ key: DemoUserKey; email: string; role: string; id: string; created: boolean }>; counts: Record<string, number>; opsScan: { state: string; score: number | null; alerts: number } | null }

const asRpc = (db: SeedDb): Rpc => ({ rpc: (fn, args) => db.rpc(fn, args) });
const isConflict = (e: unknown) => e instanceof RpcError && (e.code === "23505" || e.code === "P0409");

/**
 * Seeds Nalanda Public Academy (Demo). Safe to run again: every row has a fixed id, so a second run updates the same rows,
 * and it refuses to touch any school that is not flagged as the demo.
 */
export async function runDemoSeed(o: SeedOptions): Promise<SeedResult> {
  const { db, auth } = o, now = o.now ?? new Date(), log = o.log ?? (() => undefined);
  const existing = (await db.select("tenants", { slug: DEMO_SLUG }))[0];
  if (existing && (existing.brand_config as { demo?: boolean } | null)?.demo !== true) throw new Error(`A school with slug "${DEMO_SLUG}" exists but is not marked as a demo. Refusing to touch it.`);

  const users: SeedResult["users"] = [];
  for (const u of DEMO_USERS) { const r = await auth.ensureUser(u.email, u.name); users.push({ key: u.key, email: u.email, role: u.role, id: r.id, created: r.created }); }
  const uid = (k: DemoUserKey) => users.find((u) => u.key === k)!.id;
  const principalId = uid("principal");
  const plan = buildDemoPlan(now, principalId);

  if (!existing) {
    await provisionTenant(asRpc(db), { slug: DEMO_SLUG, name: DEMO_NAME, board: "CBSE", city: "Lucknow", state: "Uttar Pradesh", status: "active", plugins: [...DEMO_PLUGINS], planTier: "pro",
      contact: { address: (plan.brandConfig.contact as { address: string }).address, phone: "0522-4001234", email: "office@nalanda-demo.dronaiq.in" }, brandConfig: plan.brandConfig, principalName: "Dr. Meenakshi Verma" });
    log("created tenant");
  }
  await db.upsert("tenants", [{ slug: DEMO_SLUG, board: "CBSE", name: DEMO_NAME, city: "Lucknow", state: "Uttar Pradesh", status: "active", brand_config: plan.brandConfig }], "slug");
  const tenantId = String((await db.select("tenants", { slug: DEMO_SLUG }))[0]!.id);
  // schools made by an earlier run may lack a plugin; entitlements are refreshed so the demo always has what it advertises
  await db.upsert("tenant_entitlements", DEMO_PLUGINS.map((p) => ({ tenant_id: tenantId, plugin_key: p, enabled: true, plan_tier: "pro" })), "tenant_id,plugin_key");

  const T = (rows: Row[]) => rows.map((r) => ({ ...r, tenant_id: tenantId }));
  const counts: Record<string, number> = {};
  const put = async (table: string, rows: Row[], key = "id", mode: "upsert" | "ignore" = "upsert") => {
    if (!rows.length) return;
    await (mode === "upsert" ? db.upsert : db.insertIgnore).call(db, table, T(rows), key);
    counts[table] = rows.length;
  };

  await db.upsert("tenant_memberships", users.map((u) => ({ tenant_id: tenantId, user_id: u.id, role: u.role, status: "active" })), "tenant_id,user_id");

  const { academics: a, people: p, school: s, exams: e, fees: f, ops: x } = plan;
  await put("academic_sessions", a.sessions); await put("classes", a.classes); await put("sections", a.sections); await put("subjects", a.subjects); await put("class_subjects", a.classSubjects);
  await put("staff_profiles", p.staff.map((r) => (r.id === TEACHER_STAFF_ID ? { ...r, user_id: uid("teacher") } : r)));
  await put("teacher_assignments", p.teacherAssignments);
  await put("students", p.students.map((r) => (r.id === STUDENT_KEYS.aarav ? { ...r, user_id: uid("student") } : r)));
  await put("guardians", p.guardians.map((r) => (r.id === GUARDIAN_OF_PARENT_USER ? { ...r, user_id: uid("parent") } : r)));
  await put("student_guardians", p.studentGuardians); await put("student_enrollments", p.enrollments);
  await put("timetable_slots", s.slots); await put("attendance_sessions", s.attendanceSessions); await put("student_attendance_records", s.attendanceRecords);
  await put("homework_assignments", s.homework); await put("school_calendar_events", s.calendar); await put("school_announcements", s.announcements);
  await put("grading_scales", [e.gradingScale]); await put("exam_terms", e.terms); await put("exam_schedules", e.schedules);
  await put("exam_marks", e.marks, "id", "ignore"); await put("report_cards", e.reportCards);
  await put("fee_structures", f.structures); await put("student_invoices", f.invoices);
  await put("fee_payments", f.payments, "id", "ignore"); await put("fee_payment_allocations", f.allocations, "id", "ignore");
  await put("staff_leave_requests", x.leaves); await put("teacher_substitutions", x.substitutions);
  await put("inventory_items", x.items); await put("inventory_transactions", x.transactions, "id", "ignore");
  await put("library_books", x.books); await put("library_loans", x.loans);
  await put("fixed_assets", x.assets); await put("asset_maintenance_logs", x.maintenance, "id", "ignore"); await put("asset_custody_logs", x.custody, "id", "ignore");
  await put("gate_visitors", x.visitors); await put("student_gate_passes", x.passes); await put("infirmary_visits", x.infirmary, "id", "ignore");
  await put("school_knowledge_docs", plan.knowledge.map((k) => k.doc)); await put("school_knowledge_chunks", plan.knowledge.flatMap((k) => k.chunks));

  // accounts: chart of accounts, a financial year, opening and fee-collection entries, one budget, one vendor and a purchase order
  const ctx = { tenantId, userId: principalId, role: "principal" as never };
  const fin = createFinanceService(asRpc(db)), intel = createFinanceIntelligenceService(asRpc(db));
  const tolerate = async <T>(fn: () => Promise<T>): Promise<T | null> => { try { return await fn(); } catch (err) { if (isConflict(err)) return null; throw err; } };
  await tolerate(() => fin.years.create(ctx, { name: "FY 2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" }));
  await tolerate(() => fin.accounts.seedDefault(ctx));
  const accounts = ((await fin.accounts.list(ctx)) as { accounts: Array<{ id: string; account_code: string }> }).accounts;
  const byCode = new Map(accounts.map((c) => [c.account_code, c.id]));
  await tolerate(() => fin.journals.post(ctx, { entry_date: plan.today, narration: "Opening bank balance (demo)", source_type: "opening_balance", idempotency_key: "nalanda-demo-opening-bank", lines: [{ account_code: "1110", debit_paise: 250_000_000 }, { account_code: "3100", credit_paise: 250_000_000 }] }));
  counts.journals = 1;
  const expense = accounts.find((c) => c.account_code.startsWith("5"))?.id;
  const fy = ((await fin.years.list(ctx)) as Array<{ id: string }>)[0]?.id;
  if (fy && expense) {
    const budgets = ((await intel.budgets.list(ctx)) as Array<{ name: string }>);
    if (!budgets.some((b) => b.name === "Operations budget 2026-27")) await intel.budgets.create(ctx, { financial_year_id: fy, name: "Operations budget 2026-27", lines: [{ coa_account_id: expense, category_label: "Classroom supplies", allocated_paise: 40_000_000 }] });
    await tolerate(() => intel.vendors.create(ctx, { vendor_code: "NPA-V001", name: "Hazratganj Stationers", contact_name: "Counter sales", payment_terms_days: 30 }));
    const vendorId = (((await intel.vendors.list(ctx)) as unknown as { data: { items: Array<{ id: string; vendor_code: string }> } }).data.items.find((v) => v.vendor_code === "NPA-V001"))?.id;
    const pos = (await intel.purchaseOrders.list(ctx)) as { items?: unknown[] } | unknown[];
    const hasPo = (Array.isArray(pos) ? pos : (pos.items ?? [])).length > 0;
    if (vendorId) await tolerate(() => intel.vendors.update(ctx, vendorId, { is_approved: true }));
    // The demo school buys one direct order; it has not adopted the three-quotation rule, so the demo starts with it off.
    if (vendorId && !hasPo) await intel.procurementControls.setMinQuotations(ctx, { min_quotations: 0 });
    if (vendorId && !hasPo) await intel.purchaseOrders.create(ctx, { financial_year_id: fy, vendor_id: vendorId, lines: [{ item_name: "A4 paper (500 sheets)", ordered_qty: 100, unit: "ream", unit_price_paise: 32_000 }, { item_name: "Whiteboard markers", ordered_qty: 200, unit: "pcs", unit_price_paise: 3_500 }] });
    counts.purchase_orders = 1;
  }
  void byCode; void demoId;

  let opsScan: SeedResult["opsScan"] = null;
  if (o.runOpsScan) {
    const ops = createOpsIntelligenceService(asRpc(db), { now: () => now });
    const r = await ops.runScan({ tenantId, userId: principalId, role: "principal" });
    const snap = r.snapshot as { health_state: string; overall_score: number | null };
    opsScan = { state: snap.health_state, score: snap.overall_score, alerts: r.alerts.created + r.alerts.updated };
  }
  return { tenantId, users, counts, opsScan };
}
