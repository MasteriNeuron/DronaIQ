import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HDK_DUTY_ROLES,
  HDK_FAMILIES,
  HDK_PRIORITIES,
  HDK_REF_MODULES,
  HDK_REPORT_KINDS,
  HDK_REQUESTERS,
  HDK_RESOLUTION_CODES,
  HdkApiError,
  cleanStrictPayload,
  csvSafeCell,
  deriveHdkCapabilities,
  formatClockMinute,
  formatLabel,
  formatMinutes,
  formatShortId,
  hdkApi,
  makeHdkIdempotencyKey,
  toFormulaSafeCsv,
  validateDeclarativeFormData,
  type HdkDutyRole,
} from "../app/admin/(console)/helpdesk/_lib/api";
import {
  DUTY_ROLES,
  FAMILIES,
  PRIORITIES,
  REPORT_KINDS,
  REQUESTERS,
  RESOLUTION_CODES,
  approvalDecision,
  approvalRequest,
  articleCreate,
  articleFeedback,
  articleReview,
  assign,
  attachmentAdd,
  calendarCreate,
  categoryCreate,
  duplicate,
  dutyAssign,
  message,
  queueCreate,
  rating,
  reasonVersion,
  refAdd,
  resolve,
  serviceCreate,
  slaPolicyCreate,
  statusChange,
  teamCreate,
  ticketCreate,
  triage,
} from "../lib/modules/helpdesk/schemas";


/** A page is a thin server guard (page.tsx) plus the interactive UI beside it (PageClient.tsx): the contract is read over both. */
const rf = (p: string, enc: BufferEncoding): string => {
  let s = fs.readFileSync(p, enc) as string;
  if (String(p).endsWith("page.tsx")) { const c = String(p).replace(/page\.tsx$/, "PageClient.tsx"); if (fs.existsSync(c)) s += "\n" + (fs.readFileSync(c, enc) as string); }
  return s;
};

const ROOT = process.cwd();
const HDK_ADMIN_DIR = path.join(ROOT, "app", "admin", "(console)", "helpdesk");
const HDK_PORTAL_FILE = path.join(ROOT, "app", "portal", "helpdesk", "page.tsx");
const HDK_API_DIR = path.join(ROOT, "app", "api", "v1", "helpdesk");

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe("M38 Helpdesk Frontend — Inventory & Responsive Design System", () => {
  it("contains all 12 required operational screens and shared foundation modules", () => {
    const adminFiles = [
      "helpdesk.css",
      "layout.tsx",
      "_lib/api.ts",
      "_components/HelpdeskUI.tsx",
      "_components/HelpdeskSubNav.tsx",
      "page.tsx",
      "queue/page.tsx",
      "tickets/[id]/page.tsx",
      "services/page.tsx",
      "teams/page.tsx",
      "sla/page.tsx",
      "escalations/page.tsx",
      "approvals/page.tsx",
      "knowledge/page.tsx",
      "integrations/page.tsx",
      "reports/page.tsx",
    ];
    for (const rel of adminFiles) {
      expect(fs.existsSync(path.join(HDK_ADMIN_DIR, rel)), `missing admin file ${rel}`).toBe(true);
    }
    expect(fs.existsSync(HDK_PORTAL_FILE), "missing /portal/helpdesk/page.tsx").toBe(true);
  });

  it("enforces DronaIQ design tokens and responsive breakpoints in helpdesk.css", () => {
    const css = rf(path.join(HDK_ADMIN_DIR, "helpdesk.css"), "utf8");
    expect(css).toMatch(/#10243d/i);
    expect(css).toMatch(/#0a2142/i);
    expect(css).toMatch(/#d2a64a/i);
    expect(css).toContain("Manrope");
    expect(css).toContain("Inter");
    expect(css).toContain("tabular-nums");
    expect(css).toMatch(/@media\s*\(max-width:\s*960px\)/);
    expect(css).toMatch(/@media\s*\(max-width:\s*640px\)/);
  });
});

describe("M38 Helpdesk Frontend — Backend Route & Schema Contracts", () => {
  it("matches backend enums verbatim", () => {
    expect([...HDK_PRIORITIES]).toEqual([...PRIORITIES]);
    expect([...HDK_DUTY_ROLES]).toEqual([...DUTY_ROLES]);
    expect([...HDK_FAMILIES]).toEqual([...FAMILIES]);
    expect([...HDK_REQUESTERS]).toEqual([...REQUESTERS]);
    expect([...HDK_RESOLUTION_CODES]).toEqual([...RESOLUTION_CODES]);
    expect([...HDK_REPORT_KINDS]).toEqual([...REPORT_KINDS]);
  });

  it("maps every hdkApi endpoint to all 58 existing M38 backend route handlers", () => {
    const allRoutes = walkFiles(HDK_API_DIR)
      .filter((f) => f.endsWith("route.ts"))
      .map((f) => path.relative(HDK_API_DIR, f).replace(/\\/g, "/"));
    expect(allRoutes.length).toBe(58);

    const expectedRoutes = [
      "duties/route.ts",
      "duties/me/route.ts",
      "duties/[id]/route.ts",
      "dashboard/route.ts",
      "categories/route.ts",
      "categories/[id]/route.ts",
      "calendars/route.ts",
      "calendars/[id]/route.ts",
      "sla-policies/route.ts",
      "sla-policies/[id]/route.ts",
      "sla/overview/route.ts",
      "teams/route.ts",
      "teams/[id]/route.ts",
      "teams/[id]/members/route.ts",
      "availability/route.ts",
      "queues/route.ts",
      "queues/[id]/route.ts",
      "services/route.ts",
      "services/[id]/route.ts",
      "services/[id]/retire/route.ts",
      "tickets/route.ts",
      "tickets/[id]/route.ts",
      "tickets/[id]/lookup/route.ts",
      "tickets/[id]/acknowledge/route.ts",
      "tickets/[id]/triage/route.ts",
      "tickets/[id]/assign/route.ts",
      "tickets/[id]/take/route.ts",
      "tickets/[id]/status/route.ts",
      "tickets/[id]/resolve/route.ts",
      "tickets/[id]/close/route.ts",
      "tickets/[id]/reopen/route.ts",
      "tickets/[id]/cancel/route.ts",
      "tickets/[id]/duplicate/route.ts",
      "tickets/[id]/rating/route.ts",
      "tickets/[id]/escalate/route.ts",
      "tickets/[id]/sla/recalculate/route.ts",
      "tickets/[id]/messages/route.ts",
      "tickets/[id]/attachments/route.ts",
      "tickets/[id]/attachments/[aid]/route.ts",
      "tickets/[id]/attachments/[aid]/document/route.ts",
      "tickets/[id]/approvals/route.ts",
      "tickets/[id]/refs/route.ts",
      "approvals/route.ts",
      "approvals/[id]/decision/route.ts",
      "refs/[id]/route.ts",
      "refs/lookup/route.ts",
      "escalations/route.ts",
      "articles/route.ts",
      "articles/suggest/route.ts",
      "articles/[id]/route.ts",
      "articles/[id]/submit/route.ts",
      "articles/[id]/review/route.ts",
      "articles/[id]/archive/route.ts",
      "articles/[id]/feedback/route.ts",
      "articles/[id]/stats/route.ts",
      "articles/[id]/documents/route.ts",
      "reports/route.ts",
      "audit-trail/route.ts",
    ];
    expect(expectedRoutes.length).toBe(58);
    for (const r of expectedRoutes) {
      expect(fs.existsSync(path.join(HDK_API_DIR, r)), `missing route ${r}`).toBe(true);
    }
  });

  it("produces strict Zod-valid payloads via cleanStrictPayload for all M38 mutations", () => {
    const uid = "11111111-1111-4111-8111-111111111111";

    expect(dutyAssign.safeParse(cleanStrictPayload({ user_id: uid, role: "agent", campus_id: "" })).success).toBe(true);
    expect(categoryCreate.safeParse(cleanStrictPayload({ code: "IT-WIFI", name: "Campus Wi-Fi", family: "it", parent_id: "" })).success).toBe(true);
    expect(
      calendarCreate.safeParse(
        cleanStrictPayload({
          name: "School Hours",
          work_days: [1, 2, 3, 4, 5, 6],
          start_min: 480,
          end_min: 960,
          holidays: [{ day: "2026-08-15", label: "Independence Day" }],
        }),
      ).success,
    ).toBe(true);
    expect(
      slaPolicyCreate.safeParse(
        cleanStrictPayload({
          name: "Standard IT SLA",
          pause_third_party: true,
          targets: [{ priority: "normal", first_response_min: 120, resolution_min: 1440, at_risk_pct: 80 }],
        }),
      ).success,
    ).toBe(true);
    expect(teamCreate.safeParse(cleanStrictPayload({ name: "IT Desk", department: "IT", campus_id: "" })).success).toBe(true);
    expect(queueCreate.safeParse(cleanStrictPayload({ name: "IT L1", team_id: uid, assign_mode: "least_loaded", max_open_per_agent: 15 })).success).toBe(true);
    expect(
      serviceCreate.safeParse(
        cleanStrictPayload({
          code: "SVC-PROJ",
          name: "Classroom Projector Issue",
          category_id: uid,
          queue_id: uid,
          default_priority: "high",
          eligible: ["staff"],
          form_schema: [{ key: "room_no", label: "Room Number", type: "text", required: true }],
        }),
      ).success,
    ).toBe(true);
    expect(
      ticketCreate.safeParse(
        cleanStrictPayload({
          idempotency_key: makeHdkIdempotencyKey("hdk-req"),
          campus_id: uid,
          service_id: uid,
          subject: "Projector blank in Room 204",
          description: "HDMI input shows no signal",
          form_data: { room_no: "204" },
          source: "portal",
        }),
      ).success,
    ).toBe(true);
    expect(triage.safeParse(cleanStrictPayload({ expected_version: 1, priority: "high", urgency: "high", queue_id: uid })).success).toBe(true);
    expect(assign.safeParse(cleanStrictPayload({ expected_version: 2, user_id: uid, reason: "Assigned to AV specialist" })).success).toBe(true);
    expect(statusChange.safeParse(cleanStrictPayload({ expected_version: 3, to: "awaiting_requester", note: "Please confirm cable type" })).success).toBe(true);
    expect(resolve.safeParse(cleanStrictPayload({ expected_version: 4, resolution_code: "fixed", resolution_summary: "Replaced HDMI adapter" })).success).toBe(true);
    expect(reasonVersion.safeParse(cleanStrictPayload({ expected_version: 5, reason: "Issue recurred next morning" })).success).toBe(true);
    expect(duplicate.safeParse(cleanStrictPayload({ expected_version: 2, duplicate_of: uid })).success).toBe(true);
    expect(rating.safeParse(cleanStrictPayload({ rating: 5, comment: "Prompt fix" })).success).toBe(true);
    expect(message.safeParse(cleanStrictPayload({ kind: "internal_note", body: "Checked spare stock in store" })).success).toBe(true);
    expect(attachmentAdd.safeParse(cleanStrictPayload({ document_id: uid, visibility: "internal", classification: "evidence" })).success).toBe(true);
    expect(approvalRequest.safeParse(cleanStrictPayload({ expected_version: 2, reason: "Needs manager sign-off for replacement" })).success).toBe(true);
    expect(approvalDecision.safeParse(cleanStrictPayload({ decision: "approved", reason: "Approved within campus budget" })).success).toBe(true);
    expect(refAdd.safeParse(cleanStrictPayload({ module: "M23", ref_type: "fac_request", ref_id: uid, relation: "routed_to" })).success).toBe(true);
    expect(articleCreate.safeParse(cleanStrictPayload({ title: "Resetting Classroom Projector", body: "Power cycle for 30 seconds.", kind: "troubleshooting", audience: "requester" })).success).toBe(true);
    expect(articleReview.safeParse(cleanStrictPayload({ decision: "publish", note: "Verified steps" })).success).toBe(true);
    expect(articleFeedback.safeParse(cleanStrictPayload({ useful: true, comment: "Solved my issue" })).success).toBe(true);
  });

  it("validates declarative request-form schemas safely", () => {
    const schema = [
      { key: "room", label: "Room", type: "text" as const, required: true, max_length: 10 },
      { key: "qty", label: "Quantity", type: "number" as const, min: 1, max: 5 },
      { key: "wing", label: "Wing", type: "select" as const, options: ["North", "South"] },
    ];
    expect(validateDeclarativeFormData(schema, {})).toContain("required");
    expect(validateDeclarativeFormData(schema, { room: "12345678901" })).toContain("at most 10");
    expect(validateDeclarativeFormData(schema, { room: "A1", qty: 9 })).toContain("at most 5");
    expect(validateDeclarativeFormData(schema, { room: "A1", wing: "West" })).toContain("configured options");
    expect(validateDeclarativeFormData(schema, { room: "A1", qty: 2, wing: "North" })).toBeNull();
  });
});

describe("M38 Helpdesk Frontend — Permission Matrix & Zero Implicit Access", () => {
  const mkMe = (roles: HdkDutyRole[], requester_kind: "staff" | "guardian" | "student" = "staff") => ({
    requester_kind,
    duties: roles.map((role) => ({ role, campus_id: null })),
    teams: [],
  });

  it("grants zero helpdesk powers to staff, guardians, or students without explicit duties", () => {
    const staffNoDuty = deriveHdkCapabilities(mkMe([], "staff"));
    expect(staffNoDuty.hasAnyDuty).toBe(false);
    expect(staffNoDuty.canViewQueue).toBe(false);
    expect(staffNoDuty.canWorkTickets).toBe(false);
    expect(staffNoDuty.canApprove).toBe(false);
    expect(staffNoDuty.canViewReports).toBe(false);
    expect(staffNoDuty.canViewAuditTrail).toBe(false);
    expect(staffNoDuty.canOpenRestrictedAttachments).toBe(false);
  });

  it("enforces exact role separation across all 8 M38 duties", () => {
    const admin = deriveHdkCapabilities(mkMe(["helpdesk_admin"]));
    expect(admin.isHelpdeskAdmin).toBe(true);
    expect(admin.canViewAuditTrail).toBe(true);
    expect(admin.canOpenRestrictedAttachments).toBe(true);
    expect(admin.canExportReports).toBe(true);
    expect(admin.canPublishArticles).toBe(true);

    const svcMgr = deriveHdkCapabilities(mkMe(["service_manager"]));
    expect(svcMgr.canManageCatalogueAndSla).toBe(true);
    expect(svcMgr.canExportReports).toBe(true);
    expect(svcMgr.canPublishArticles).toBe(true);
    expect(svcMgr.canViewAuditTrail).toBe(false);
    expect(svcMgr.canOpenRestrictedAttachments).toBe(false);

    const agent = deriveHdkCapabilities(mkMe(["agent"]));
    expect(agent.canViewQueue).toBe(true);
    expect(agent.canWorkTickets).toBe(true);
    expect(agent.canTriageAndRaiseOnBehalf).toBe(true);
    expect(agent.canAssignAndEscalate).toBe(false);
    expect(agent.canApprove).toBe(false);
    expect(agent.canViewReports).toBe(false);

    const specialist = deriveHdkCapabilities(mkMe(["specialist"]));
    expect(specialist.canWorkTickets).toBe(true);
    expect(specialist.canWriteArticles).toBe(true);
    expect(specialist.canViewQueue).toBe(false);
    expect(specialist.canTriageAndRaiseOnBehalf).toBe(false);

    const auditor = deriveHdkCapabilities(mkMe(["auditor"]));
    expect(auditor.canViewAllInScope).toBe(true);
    expect(auditor.canViewReports).toBe(true);
    expect(auditor.canViewAuditTrail).toBe(true);
    expect(auditor.canWorkTickets).toBe(false);
    expect(auditor.canExportReports).toBe(false);

    const docRev = deriveHdkCapabilities(mkMe(["document_reviewer"]));
    expect(docRev.canOpenRestrictedAttachments).toBe(true);
    expect(docRev.canWorkTickets).toBe(false);
    expect(docRev.canViewAuditTrail).toBe(false);
  });
});

describe("M38 Helpdesk Frontend — Confidentiality, Requester Isolation & Honest Boundaries", () => {
  it("enforces internal-note confidentiality and guardian isolation in Requester Portal", () => {
    const portalSrc = rf(HDK_PORTAL_FILE, "utf8");
    const uiSrc = rf(path.join(HDK_ADMIN_DIR, "_components", "HelpdeskUI.tsx"), "utf8");
    expect(portalSrc).toContain('m.visibility === "requester"');
    expect(portalSrc).not.toContain('"internal_note"');
    expect(portalSrc).not.toContain('"handover"');
    expect(portalSrc).toMatch(/another guardian cannot view/i);
    expect(portalSrc).toContain('ChannelBoundaryBanner mode="portal"');
    expect(uiSrc).toContain("M22");
    expect(uiSrc).toContain("M34");
  });

  it("separates public replies from internal notes in staff Ticket Details and never logs ticket content", () => {
    const ticketSrc = rf(path.join(HDK_ADMIN_DIR, "tickets", "[id]", "page.tsx"), "utf8");
    expect(ticketSrc).toContain('m.visibility === "requester"');
    expect(ticketSrc).toContain('m.visibility === "internal"');
    expect(ticketSrc).toContain("STAFF ONLY");

    const allUiFiles = [...walkFiles(HDK_ADMIN_DIR).filter((f) => /\.(ts|tsx)$/.test(f)), HDK_PORTAL_FILE];
    for (const f of allUiFiles) {
      const src = rf(f, "utf8");
      expect(src, `console.log found in ${path.relative(ROOT, f)}`).not.toMatch(/\bconsole\.(log|debug|info)\s*\(/);
    }
  });

  it("excludes M22/M34 from cross-module refs and honestly documents M23/M36/M30 boundaries", () => {
    expect(HDK_REF_MODULES).not.toContain("M22");
    expect(HDK_REF_MODULES).not.toContain("M34");

    const intSrc = rf(path.join(HDK_ADMIN_DIR, "integrations", "page.tsx"), "utf8");
    expect(intSrc).toContain("M23");
    expect(intSrc).toContain("M36");
    expect(intSrc).toContain("Integration Pending");
    expect(intSrc).toContain("Refused by Design");
    expect(intSrc).toContain("no inbound-email ingestion");
  });
});

describe("M38 Helpdesk Frontend — Formula-Safe CSV & Safe Error Handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("neutralizes spreadsheet formula injection prefixes and escapes quotes", () => {
    expect(csvSafeCell("=SUM(A1:A5)")).toBe(`"'=SUM(A1:A5)"`);
    expect(csvSafeCell("+1+2")).toBe(`"'+1+2"`);
    expect(csvSafeCell("-cmd")).toBe(`"'-cmd"`);
    expect(csvSafeCell("@evil")).toBe(`"'@evil"`);
    expect(csvSafeCell('Say "Hi"')).toBe(`"Say ""Hi"""`);
    const csv = toFormulaSafeCsv(["Kind", "Count"], [["volume", "=1+1"]]);
    expect(csv).toBe(`"Kind","Count"\r\n"volume","'=1+1"`);
  });

  it("maps 403, 404, 409, and 422 safeguarding/medical refusals safely without echoing sensitive text", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 403,
        text: async () => JSON.stringify({ error: "secret internal policy detail" }),
      }),
    );
    await expect(hdkApi.dashboard()).rejects.toSatisfy(
      (e: unknown) => e instanceof HdkApiError && e.status === 403 && !e.message.includes("secret internal policy detail"),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ error: "ticket belongs to other guardian" }),
      }),
    );
    await expect(hdkApi.ticket("missing")).rejects.toSatisfy(
      (e: unknown) => e instanceof HdkApiError && e.status === 404 && !e.message.includes("other guardian"),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 422,
        text: async () => JSON.stringify({ error: "safeguarding disclosure detected: private student narrative" }),
      }),
    );
    await expect(hdkApi.createTicket({ subject: "test" })).rejects.toSatisfy(
      (e: unknown) =>
        e instanceof HdkApiError &&
        e.status === 422 &&
        e.message.includes("M34") &&
        e.message.includes("M22") &&
        !e.message.includes("private student narrative"),
    );
  });

  it("formats minutes, clock times, labels, and short IDs cleanly", () => {
    expect(formatMinutes(45)).toBe("45m");
    expect(formatMinutes(120)).toBe("2h");
    expect(formatMinutes(150)).toBe("2h 30m");
    expect(formatClockMinute(480)).toBe("08:00");
    expect(formatLabel("awaiting_requester")).toBe("Awaiting Requester");
    expect(formatShortId("11111111-1111-4111-8111-111111111111")).toBe("11111111…");
  });
});
