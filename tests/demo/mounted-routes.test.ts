import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ZodError } from "zod";
import { can, ROLES } from "@/lib/auth/rbac";
import { buildPublicSiteProps, canServePublicSite, publicEnquiryInput, publicSiteConfig, selectPublicHolidays, selectPublicNotices, type AnnouncementRow, type CalendarRow } from "@/lib/public-site/data";
import { isPrintType, mapFeeReceipt, mapPayslip, mapReportCard, mayPrint, PRINT_TYPES, printHref, type PrintRelation } from "@/lib/print/documents";
import { newDemoPassword, parseSeedArgs } from "@/lib/demo/cli";
import { readSeedEnv } from "../../scripts/seed-env";
import { PRINCIPAL_NAV } from "@/components/portal-nav/principalNav";
import { PARENT_NAV } from "@/components/portal-nav/parentNav";
import { schoolNext } from "@/lib/auth/routing";

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const NOW = new Date("2026-12-07T06:00:00Z");
const TA = "11111111-1111-4111-8111-111111111111";
const TB = "22222222-2222-4222-8222-222222222222";
const ann = (o: Partial<AnnouncementRow>): AnnouncementRow => ({ id: "a", title: "T", body: "B", category: null, status: "published", audience_roles: ["public"], publish_at: "2026-12-01T00:00:00Z", expires_at: null, ...o });
const cal = (o: Partial<CalendarRow>): CalendarRow => ({ id: "c", title: "H", event_type: "holiday", starts_on: "2026-12-20", ends_on: "2026-12-20", is_school_closed: true, audience: "all", ...o });

describe("the public microsite reads only what a stranger may see", () => {
  it("drops drafts, scheduled, expired, archived and every notice not marked public", () => {
    const rows = [ann({ id: "ok" }), ann({ id: "draft", status: "draft" }), ann({ id: "sched", status: "scheduled" }), ann({ id: "future", publish_at: "2026-12-09T00:00:00Z" }), ann({ id: "expired", expires_at: "2026-12-06T00:00:00Z" }),
      ann({ id: "archived", status: "archived" }), ann({ id: "all", audience_roles: ["all"] }), ann({ id: "parents", audience_roles: ["parent", "student"] }), ann({ id: "staff", audience_roles: ["teacher", "admin_staff"] }), ann({ id: "none", audience_roles: null }), ann({ id: "mixed", audience_roles: ["all", "public"] })];
    expect(selectPublicNotices(rows, NOW, 50).map((n) => n.id).sort()).toEqual(["mixed", "ok"]);
  });

  it("only exposes same-tenant, registry-confirmed public attachment keys as download URLs", () => {
    const row = ann({
      attachments_json: [
        { name: "Circular 1.pdf", storage_key: `tenants/${TA}/public/circular 1.pdf` },
        { name: "Private.pdf", storage_key: `tenants/${TA}/private/private.pdf` },
        { name: "Other school.pdf", storage_key: `tenants/${TB}/public/notice.pdf` },
      ],
    });
    const [notice] = selectPublicNotices([row], NOW, 6, {
      tenantId: TA,
      publicStorageBaseUrl: "https://media.example.test",
      allowedAttachmentKeys: new Set([`tenants/${TA}/public/circular 1.pdf`, `tenants/${TA}/private/private.pdf`, `tenants/${TB}/public/notice.pdf`]),
    });
    expect(notice?.attachments).toEqual([{
      name: "Circular 1.pdf",
      href: `https://media.example.test/tenants/${TA}/public/circular%201.pdf`,
    }]);
  });

  it("shows only upcoming holidays for everyone, newest first limit applied", () => {
    const rows = [cal({ id: "past", ends_on: "2026-12-01", starts_on: "2026-12-01" }), cal({ id: "exam", event_type: "exam" }), cal({ id: "staff", audience: "staff" }), cal({ id: "b", starts_on: "2026-12-25", ends_on: "2026-12-25" }), cal({ id: "a" }), cal({ id: "ongoing", starts_on: "2026-12-06", ends_on: "2026-12-08" })];
    expect(selectPublicHolidays(rows, "2026-12-07", 10).map((h) => h.id)).toEqual(["ongoing", "a", "b"]);
    expect(selectPublicHolidays(rows, "2026-12-07", 1)).toHaveLength(1);
  });

  it("serves an unknown, suspended or foreign-host school as not found, and platform-host slugs only for demos", () => {
    const t = (o: Record<string, unknown> = {}) => ({ id: "t1", status: "active", brandConfig: {}, ...o });
    expect(canServePublicSite(t({ status: "suspended" }), "t1")).toBe(false);
    expect(canServePublicSite(t(), "t2")).toBe(false);          // the host belongs to another school
    expect(canServePublicSite(t(), "t1")).toBe(true);
    expect(canServePublicSite(t(), null)).toBe(true);           // platform host: every live school is public at dronaiq.in/s/<slug>
    expect(canServePublicSite(t({ brandConfig: { demo: true } }), null)).toBe(true);
    expect(canServePublicSite(t({ status: "suspended", brandConfig: { demo: true } }), null)).toBe(false);
  });

  it("builds the profile from approved fields only and ignores everything else in the brand config", () => {
    const p = buildPublicSiteProps({ slug: "x-school", name: "X School", board: "CBSE", city: "Lucknow", state: "UP", admissionsOpen: true, academicSession: "2026-27",
      brandConfig: { secret_api_key: "sk_live_123", razorpay: { key: "k" }, contact: { address: "1 Road", phone: "0522-1", email: "o@x.in", private_note: "x" }, public_site: { tagline: "Hello" } } });
    expect(p.profile).toMatchObject({ schoolName: "X School", tenantSlug: "x-school", tagline: "Hello", address: "1 Road", phone: "0522-1", admissionsOpen: true });
    expect(JSON.stringify(p)).not.toMatch(/sk_live|razorpay|private_note/);
    const bad = buildPublicSiteProps({ slug: "x-school", name: "X", board: "CBSE", city: null, state: null, admissionsOpen: false, academicSession: null, brandConfig: { public_site: { tagline: "ok", internal_budget: 1 } } });
    expect(bad.profile.tagline).toBeNull();                     // an invalid public_site block is ignored as a whole
    expect(publicSiteConfig.safeParse({ unknown: 1 }).success).toBe(false);
  });

  it("validates inquiries strictly: the school is never taken from the body", () => {
    const ok = { studentName: "Aarav", targetClass: "8", guardianName: "Rakesh Sharma", phone: "+91 98765-43210" };
    expect(publicEnquiryInput.parse(ok).phone).toBe("+919876543210");
    for (const bad of [{ ...ok, phone: "12345" }, { ...ok, studentName: "A" }, { ...ok, tenant_id: "other" }, { ...ok, website: "http://spam" }, { ...ok, email: "nope" }]) expect(() => publicEnquiryInput.parse(bad)).toThrow(ZodError);
  });

  it("wires the routes safely", () => {
    const aurora = src("app/sites/[tenantSlug]/aurora/page.tsx"), loader = src("lib/public-site/load.ts"), api = src("app/api/public/[tenantSlug]/enquiry/route.ts");
    expect(aurora).toMatch(/params: Promise<\{ tenantSlug: string \}>/);
    expect(aurora).toMatch(/await params/);
    expect(loader).toMatch(/notFound\(\)/);
    expect(loader).toMatch(/\.eq\("status", "published"\)/);
    expect(loader).toMatch(/\.contains\("audience_roles", \["public"\]\)/);
    expect(loader).not.toMatch(/staff_only|students_parents|school_knowledge/);
    expect(api).toMatch(/isSameOriginWrite/); expect(api).toMatch(/limiter\.check/); expect(api).toMatch(/findServablePublicTenant/); expect(api).toMatch(/requirePlugin\(tenant\.id, "admission_crm"\)/);
    expect(api).not.toMatch(/d\.tenant|body\.tenant|tenant_id:\s*d\./);
    expect(src("app/sites/[tenantSlug]/aurora/AuroraMicrosite.tsx")).toMatch(/\/api\/public\/\$\{encodeURIComponent\(tenantSlug\)\}\/enquiry/);
    expect(src("app/demo/school/page.tsx")).toMatch(/nalanda-demo/);
    expect(src("app/demo/school/page.tsx")).toContain('design="nalanda-editorial"');
  });
});

describe("the AI knowledge base admin page", () => {
  it("is for the school office only, resolved on the server", () => {
    const page = src("app/portal/principal/knowledge/page.tsx");
    expect(page).toMatch(/getServerPortalSession/); expect(page).toMatch(/redirect\(/); expect(page).toMatch(/sessionCan\(session, "chatbot:admin"\)/);
    expect(page).toMatch(/schoolName=\{session\.schoolName\}/);
    expect(page).not.toMatch(/searchParams|params\b/);           // nothing from the URL decides the school or the permission
    const allowed = ROLES.filter((r) => can(r, "chatbot:admin")).sort();
    expect(allowed).toEqual(["admin_staff", "principal", "super_admin"]);
    for (const r of ["teacher", "parent", "student", "accountant", "trustee"] as const) expect(can(r, "chatbot:admin"), r).toBe(false);
  });
  it("is linked from the principal navigation and the post-login redirect allows it", () => {
    const links = PRINCIPAL_NAV.flatMap((g) => g.items.map((i) => i.href));
    expect(links).toContain("/portal/principal/knowledge");
    expect(schoolNext("/portal/principal/knowledge")).toBe("/portal/principal/knowledge");
    expect(src("app/portal/principal/PrincipalDashboardClient.tsx")).toMatch(/PRINCIPAL_NAV/);
  });
});

describe("print previews", () => {
  const none: PrintRelation = { guardianOfStudent: false, isTheStudent: false, isTheStaffMember: false, teachesSection: false };
  const rel = (o: Partial<PrintRelation>): PrintRelation => ({ ...none, ...o });

  it("knows its four document types and nothing else", () => {
    expect([...PRINT_TYPES]).toEqual(["fee-receipt", "report-card", "transfer-certificate", "payslip"]);
    expect(isPrintType("fee-receipt")).toBe(true); expect(isPrintType("../etc")).toBe(false); expect(isPrintType("admin")).toBe(false);
    expect(printHref("report-card", "a b")).toBe("/portal/print/report-card/a%20b");
  });

  it("fee receipts: the school's money staff, the child's own guardian, the student; nobody else", () => {
    const m = (role: string, r = none) => mayPrint("fee-receipt", role, r, { status: "succeeded" });
    for (const role of ["super_admin", "principal", "admin_staff", "accountant"]) expect(m(role), role).toBe(true);
    expect(m("parent")).toBe(false); expect(m("parent", rel({ guardianOfStudent: true }))).toBe(true);
    expect(m("student", rel({ isTheStudent: true }))).toBe(true); expect(m("student")).toBe(false);
    expect(m("teacher", rel({ guardianOfStudent: true }))).toBe(false); expect(m("trustee")).toBe(false);
  });

  it("report cards: published only, and a teacher only for their own section", () => {
    const m = (role: string, r = none, status = "published") => mayPrint("report-card", role, r, { status });
    expect(m("principal", none, "draft")).toBe(false); expect(m("parent", rel({ guardianOfStudent: true }), "draft")).toBe(false);
    expect(m("principal")).toBe(true); expect(m("teacher")).toBe(false); expect(m("teacher", rel({ teachesSection: true }))).toBe(true);
    expect(m("parent")).toBe(false); expect(m("parent", rel({ guardianOfStudent: true }))).toBe(true); expect(m("student", rel({ isTheStudent: true }))).toBe(true);
    expect(m("accountant")).toBe(false);
  });

  it("transfer certificates: issued only, for the office or the child's guardian (not the student, not a teacher)", () => {
    const m = (role: string, r = none, status = "issued") => mayPrint("transfer-certificate", role, r, { status });
    expect(m("principal", none, "pending_approval")).toBe(false); expect(m("principal")).toBe(true); expect(m("admin_staff")).toBe(true);
    expect(m("parent", rel({ guardianOfStudent: true }))).toBe(true); expect(m("parent")).toBe(false);
    expect(m("student", rel({ isTheStudent: true }))).toBe(false); expect(m("teacher")).toBe(false);
  });

  it("payslips: payroll roles, or the staff member themselves once it is approved; never another teacher or the front office", () => {
    const m = (role: string, r = none, status = "approved") => mayPrint("payslip", role, r, { status });
    for (const role of ["super_admin", "principal", "accountant"]) expect(m(role), role).toBe(true);
    expect(m("admin_staff")).toBe(false); expect(m("teacher")).toBe(false);
    expect(m("teacher", rel({ isTheStaffMember: true }))).toBe(true); expect(m("teacher", rel({ isTheStaffMember: true }), "draft")).toBe(false);
  });

  it("the loader pins every query to the signed-in school and reads ownership from the database", () => {
    const loader = src("lib/print/load.ts");
    const from = (loader.match(/\.from\("/g) ?? []).length, pinned = (loader.match(/\.eq\("tenant_id", T\)/g) ?? []).length;
    expect(from).toBeGreaterThan(10);
    expect(pinned).toBe(from);
    expect(loader).toMatch(/s\.tenantId/); expect(loader).not.toMatch(/searchParams|headers\(\)/);
    expect(loader).not.toMatch(/bank_account|pan_number|aadhaar/i);
    const page = src("app/portal/print/[type]/[id]/page.tsx");
    expect(page).toMatch(/params: Promise<\{ type: string; id: string \}>/); expect(page).toMatch(/await params/);
    expect(page).toMatch(/if \(!isPrintType\(type\)\) notFound\(\)/); expect(page).toMatch(/if \(!doc\) notFound\(\)/); expect(page).toMatch(/redirect\(/);
  });

  it("maps real rows to the templates without personal contact data", () => {
    const t = { name: "School", brandConfig: { contact: { address: "Lucknow", phone: "0522-1" } } };
    const r = mapFeeReceipt(t, { payment: { id: "abcdef12-0000-0000-0000-000000000000", amount_paise: 1_300_000, method: "upi_qr", status: "succeeded", provider_txn_id: "TX1", received_at: null, created_at: "2026-12-01T00:00:00Z" },
      student: { full_name: "Aarav Sharma", admission_no: "NPA/1", class_label: "Class 8" }, invoices: [{ invoice_no: "I1", period_label: "Term 1", amount_paise: 1_300_000 }], balanceDuePaise: 0, academicSession: "2026-27" });
    expect(r).toMatchObject({ receiptNo: "RCT-ABCDEF12", totalPaidPaise: 1_300_000, paymentMethod: "upi_qr", status: "succeeded" });
    expect(r.guardianPhone).toBeUndefined();
    const c = mapReportCard(t, { card: { id: "c", status: "published", verification_code: "V1", published_at: null, overall_pct: 80, overall_grade: "A2", result_status: "pass", snapshot_json: { total_obtained: 200, total_max: 250, subjects: [{ subject_id: "s1", total_marks: 40, max_marks: 50, grade: "A1", attendance_flag: "present" }] } },
      student: { full_name: "Aarav Sharma", admission_no: "N" }, className: "Class 8", sectionName: "A", termName: "Unit Test 1", academicSession: "2026-27", subjectNames: { s1: "Maths" } });
    expect(c.subjects[0]).toMatchObject({ subjectName: "Maths", marksObtained: 40, maxMarks: 50 }); expect(c.overall.resultStatus).toBe("pass");
    const p = mapPayslip(t, { slip: { id: "p", working_days: 26, paid_days: 26, lop_days: 0, earnings_json: { basic_paise: 3_000_000, hra_paise: 600_000 }, deductions_json: { employee_pf_paise: 360_000 }, gross_paise: 3_600_000, total_deductions_paise: 360_000, net_pay_paise: 3_240_000 },
      run: { pay_year: 2026, pay_month: 11, status: "approved" }, staff: { full_name: "Teacher", employee_code: "T1", designation: null, department: null, joining_date: null } });
    expect(p.salaryMonthLabel).toBe("November 2026"); expect(p.netPayPaise).toBe(3_240_000);
    expect(p.employee.bankAccountMasked).toBeUndefined(); expect(p.employee.panMasked).toBeUndefined();
  });

  it("links to the print preview from the parent's report card list", () => {
    expect(src("app/portal/parent/AcademicProgressSection.tsx")).toMatch(/\/portal\/print\/report-card\/\$\{rc\.id\}/);
  });
});

describe("the demo seeder's command line", () => {
  it("writes nothing without the confirmation flag and refuses any other school", () => {
    expect(parseSeedArgs([])).toEqual({ confirmed: false, runOpsScan: false, slug: "nalanda-demo" });
    expect(parseSeedArgs(["--confirm-demo-seed", "--run-ops-scan"])).toEqual({ confirmed: true, runOpsScan: true, slug: "nalanda-demo" });
    expect(() => parseSeedArgs(["--confirm-demo-seed", "--slug=real-school"])).toThrow(/only the clearly marked demo/);
    expect(() => parseSeedArgs(["--wipe"])).toThrow(/Unknown option/);
  });
  it("reads secrets from the environment only and never hardcodes them", () => {
    expect(readSeedEnv({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" })).toEqual({ url: "https://x.supabase.co", serviceKey: "k" });
    expect(readSeedEnv({ SUPABASE_URL: "https://y.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" }).url).toBe("https://y.supabase.co");
    expect(() => readSeedEnv({})).toThrow(/\.env\.local/);
    expect(newDemoPassword()).not.toBe(newDemoPassword());
    const script = src("scripts/seed-demo-school.ts") + src("lib/demo/nalanda.ts") + src("lib/demo/runSeed.ts");
    expect(script).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}|sb_secret|service_role_key\s*=\s*["']/i);
    expect(src("scripts/seed-demo-school.ts")).toMatch(/--confirm-demo-seed/);
  });
});

describe("principal and parent pages are mounted and gated on the server", () => {
  const gated: Array<[string, string, string]> = [
    ["app/portal/principal/knowledge/page.tsx", "chatbot:admin", "/portal/principal/knowledge"],
    ["app/portal/principal/operations/page.tsx", "ops:read", "/portal/principal/operations"],
    ["app/portal/principal/ai/page.tsx", "ai:brief", "/portal/principal/ai"],
  ];
  it.each(gated)("%s needs %s and sends a signed-out visitor to sign in", (file, perm, href) => {
    const page = src(file);
    expect(page).toMatch(/getServerPortalSession/); expect(page).toMatch(/redirect\(/); expect(page).toContain(`"${perm}"`);
    expect(page).not.toMatch(/searchParams|params\b/);
    expect(PRINCIPAL_NAV.flatMap((g) => g.items.map((i) => i.href))).toContain(href);
    expect(schoolNext(href)).toBe(href);
  });

  describe("school transport operations", () => {
    it("guards principal and parent pages and exposes transport navigation", () => {
      const principal = src("app/portal/principal/transport/page.tsx");
      const parent = src("app/portal/parent/transport/page.tsx");
      expect(principal).toMatch(/getServerPortalSession/);
      expect(principal).toMatch(/sessionCan\(session, "transport:read"\)/);
      expect(principal).toMatch(/sessionCan\(session, "transport:manage"\)/);
      expect(principal).toMatch(/redirect\(/);
      expect(parent).toMatch(/session\.role !== "parent"/);
      expect(parent).toMatch(/sessionCan\(session, "transport:parent_read"\)/);
      expect(parent).toMatch(/redirect\(/);
      expect(PRINCIPAL_NAV.flatMap((group) => group.items.map((item) => item.href))).toContain("/portal/principal/transport");
      expect(PARENT_NAV.flatMap((group) => group.items.map((item) => item.href))).toContain("/portal/parent/transport");
      expect(schoolNext("/portal/principal/transport")).toBe("/portal/principal/transport");
      expect(schoolNext("/portal/parent/transport")).toBe("/portal/parent/transport");
    });

    it("keeps transport permissions limited to school office roles and linked parents", () => {
      expect(ROLES.filter((role) => can(role, "transport:read")).sort()).toEqual(["admin_staff", "principal", "super_admin"]);
      expect(ROLES.filter((role) => can(role, "transport:manage")).sort()).toEqual(["admin_staff", "principal", "super_admin"]);
      expect(ROLES.filter((role) => can(role, "transport:parent_read"))).toEqual(["parent"]);
      for (const role of ["teacher", "trustee", "accountant", "student"] as const) {
        expect(can(role, "transport:read"), role).toBe(false);
        expect(can(role, "transport:manage"), role).toBe(false);
      }
    });

    it("routes every read and mutation through tenant RBAC and the entitlement dependency", () => {
      const apiPaths = [
        "app/api/v1/transport/routes/route.ts",
        "app/api/v1/transport/routes/[id]/route.ts",
        "app/api/v1/transport/routes/[id]/stops/route.ts",
        "app/api/v1/transport/assignments/route.ts",
        "app/api/v1/transport/trips/route.ts",
        "app/api/v1/transport/trips/[id]/route.ts",
        "app/api/v1/transport/trips/[id]/boarding/route.ts",
        "app/api/v1/transport/notices/route.ts",
        "app/api/v1/transport/parent/summary/route.ts",
      ];
      for (const path of apiPaths) {
        const source = src(path);
        expect(source, path).toMatch(/tenantRoute/);
        expect(source, path).toMatch(/transport_compliance/);
        expect(source, path).not.toMatch(/body\.tenant_id|searchParams\.get\("tenant_id"\)/);
      }
      expect(src("lib/plugins/keys.ts")).toContain('"transport_compliance"');
    });
  });
  it("only reaches the permissions the right roles hold", () => {
    expect(ROLES.filter((r) => can(r, "ai:brief")).sort()).toEqual(["admin_staff", "principal", "super_admin"]);
    expect(can("trustee", "ops:read")).toBe(true); expect(can("trustee", "ops:scan")).toBe(false);
  });
  it("the parent fee page serves parents only and is in the parent navigation", () => {
    const page = src("app/portal/parent/fees/page.tsx");
    expect(page).toMatch(/session\.role !== "parent"/); expect(page).toMatch(/redirect\(/);
    expect(src("components/portal-nav/parentNav.tsx")).toContain('"/portal/parent/fees"');
    expect(schoolNext("/portal/parent/fees")).toBe("/portal/parent/fees");
  });
});

describe("the hydrogen UI kits keep their promises", () => {
  const kits = ["chatbot-admin", "public-site", "print", "ops-intelligence", "ai-workspace", "parent-fees", "transport-ui"];
  const files = kits.flatMap((k) => readdirSync(join(process.cwd(), "components", k)).filter((f) => /\.tsx?$/.test(f)).map((f) => `components/${k}/${f}`));
  it("has no inline styles and no any", () => {
    expect(files.length).toBeGreaterThan(60);
    for (const f of files) { const t = src(f); expect(t, f).not.toMatch(/style=\{\{/); expect(t, f).not.toMatch(/:\s*any\b|\bas any\b|<any>/); }
  });
  it("hands focus back when a dialog closes, and never calls an unscored campus healthy", () => {
    expect(src("components/public-site/PublicSiteHeader.tsx")).toMatch(/menuButtonRef\.current\?\.focus\(\)/);
    expect(src("components/public-site/PublicSchoolMicrosite.tsx")).toMatch(/opener\?\.focus\(\)/);
    expect(src("components/chatbot-admin/KnowledgeBaseAdminStudio.tsx")).not.toMatch(/animate-pulse(?! motion-reduce:animate-none)/);
    expect(src("components/ops-intelligence/OpsHealthScoreCard.tsx")).toMatch(/insufficient_data/);
  });
});
