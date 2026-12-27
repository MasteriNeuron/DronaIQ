import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { isPermission, PERMISSIONS, RBAC_MATRIX, ROLES, can } from "@/lib/auth/rbac";
import { CORE_PLUGINS, createPluginRegistry } from "@/lib/plugins/registry";
import { isValidStorageKey } from "@/lib/modules/homework/engine";
import { attachmentSchema } from "@/lib/modules/announcements/schemas";
import { audienceAllows } from "@/lib/modules/calendar/service";
import { escapeHtml, renderCertificateTemplate, validateTcClearance, computeCertificateHash, verifyCertificateHash } from "@/lib/modules/certificates/engine";

const ROOT = join(process.cwd(), "app", "api", "v1");
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : p.endsWith("route.ts") ? [p] : []; });
const routes = walk(ROOT).map((p) => ({ rel: relative(ROOT, p).replace(/\\/g, "/"), src: readFileSync(p, "utf8") }));

/** The only v1 routes that may run without a tenant permission, and why. */
const PUBLIC = new Set([
  "verify/certificate/[code]/route.ts", // public QR verification: rate-limited, non-PII
  "invitations/accept/route.ts", // the caller has no membership yet; they present a single-use token
  "calendar/export.ics/route.ts", // signed-in members through tenantRoute, or a hashed feed token
  "payments/webhooks/[provider]/route.ts", // gateway callback: authenticated by HMAC signature, never by a cookie
  "comms/webhooks/[provider]/route.ts", // provider callback: raw-body HMAC verified before tenant-scoped updates
  "recruitment/hiring/offers/respond/route.ts", // candidate offer response: no account; a single-use 256-bit token (stored hashed) is the credential, per-IP rate limited, tenant derived from the token
  "chatbot/public/ask/route.ts", // the public website assistant: no login by design, so it is rate limited and can only ever read public-audience material
  // Aira on school websites: no login by design. The school comes from the site slug (Parent AI add-on only), writes must
  // be same-origin, and every call is rate limited per IP, per visitor and per school; only public-audience material is read.
  "aira/public/ask/route.ts", "aira/public/report/route.ts", "aira/public/appeal/route.ts", "aira/public/handover/route.ts",
]);

/** Platform-admin API routes: no school membership, so no tenantRoute. Each must open with the platform-admin check. */
const PLATFORM = new Set([
  "hq/billing/overview/route.ts",
  "hq/billing/config/route.ts",
  "hq/billing/plans/route.ts",
  "hq/billing/plans/[planKey]/route.ts",
  "hq/billing/trials/route.ts",
  "hq/seo/indexnow/route.ts",
  "hq/media/upload-url/route.ts", // the DronaIQ team uploading a school's website photos while setting it up
  "hq/schools/[tenantId]/offboarding/route.ts", "hq/schools/[tenantId]/offboarding/export/route.ts", // M35: HQ archives a school
  "hq/schools/[tenantId]/site-media/route.ts", // HQ adds a school website photo (private until the principal approves)
  "hq/trusts/route.ts", "hq/trusts/[trustId]/owners/route.ts", // Module 28: DronaIQ staff create a trust and add owners
]);

/** Trust (group) routes: the caller has no school membership. Each uses trustRoute, which needs a session; the database checks trust membership. */
const TRUST = (rel: string) => rel === "trust/route.ts" || rel.startsWith("trust/[trustId]/");

describe("every /api/v1 route is behind the canonical wrapper", () => {
  it("finds the routes", () => expect(routes.length).toBeGreaterThanOrEqual(80));

  it("uses tenantRoute for every handler, except the documented public ones", () => {
    for (const r of routes) {
      if (PUBLIC.has(r.rel) || PLATFORM.has(r.rel)) continue;
      if (TRUST(r.rel)) {
        const hs = [...r.src.matchAll(/export const (GET|POST|PUT|PATCH|DELETE) = trustRoute/g)];
        expect(hs.length, r.rel).toBeGreaterThan(0);
        expect(r.src, r.rel).not.toMatch(/export async function|tenantRoute|createAdminClient/);
        continue;
      }
      const handlers = [...r.src.matchAll(/export (?:async function|const) (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]);
      expect(handlers.length, r.rel).toBeGreaterThan(0);
      for (const h of handlers) expect(r.src, `${r.rel} ${h}`).toMatch(new RegExp(`export const ${h} = tenantRoute`));
      expect(r.src, r.rel).not.toMatch(/export async function (GET|POST|PUT|PATCH|DELETE)/);
    }
  });

  it("never resolves a caller by hand: no parallel context, no own membership lookup, no tenant from the request", () => {
    for (const r of routes) {
      expect(r.src, r.rel).not.toMatch(/parallel\/context|requireMemberContext|requireManageContext|requirePrincipalContext/);
      if (r.rel !== "invitations/accept/route.ts") expect(r.src, r.rel).not.toMatch(/tenant_memberships/);
      expect(r.src, r.rel).not.toMatch(/searchParams\.get\("tenant_id"\)|body\.tenant_id|\.tenant_id\b.*readJson/);
    }
  });

  it("declares a known permission and a registered plugin on every wrapper", () => {
    const reg = createPluginRegistry({ requireEntitlement: async () => undefined });
    let seen = 0;
    for (const r of routes) {
      for (const m of r.src.matchAll(/tenantRoute(?:<[^>]*>)?\(\s*(\[[^\]]*\]|"[^"]+"),\s*"([^"]+)"/g)) {
        seen++;
        for (const perm of m[1]!.match(/"([^"]+)"/g)!.map((x) => x.slice(1, -1))) expect(isPermission(perm), `${r.rel}: ${perm}`).toBe(true);
        const plugin = reg.get(m[2]!);
        expect(plugin, `${r.rel}: ${m[2]}`).toBeDefined();
        if (m[2] === "transport_compliance") {
          expect(r.rel, m[2]).toMatch(/^transport\//);
          expect(plugin!.tier, m[2]).toBe("addon");
        } else if (m[2] === "aira_assistant") {
          // Aira is a separately billed service (migration 048): its own routes check the add-on itself.
          expect(r.rel, m[2]).toMatch(/^aira\//);
          expect(plugin!.tier, m[2]).toBe("addon");
        } else {
          expect(plugin!.tier, m[2]).toBe("core");
        }
      }
    }
    expect(seen).toBeGreaterThan(90);
  });

  it("keeps the public routes safe: rate limited, hashed token, no tenant input", () => {
    const verify = routes.find((r) => r.rel === "verify/certificate/[code]/route.ts")!.src;
    expect(verify).toMatch(/create(?:CertificateVerify)?RateLimiter/);
    expect(verify).not.toMatch(/dronaiq-public-verify-fallback/);
    const ics = routes.find((r) => r.rel === "calendar/export.ics/route.ts")!.src;
    expect(ics).toMatch(/createRateLimiter/);
    expect(ics).toMatch(/tenantRoute\("calendar:read"/);
  });
  it("keeps the candidate offer-response route safe: rate limited and token-only", () => {
    const src = routes.find((r) => r.rel === "recruitment/hiring/offers/respond/route.ts")!.src;
    expect(src).toMatch(/limiter\.hit/);
    expect(src).toMatch(/respondByToken/);
    expect(src).not.toMatch(/tenantId|x-tenant-id|tenant_id/);
  });

  it("keeps the public school assistant locked to the public audience", () => {
    const route = routes.find((r) => r.rel === "chatbot/public/ask/route.ts")!.src;
    expect(route).toMatch(/createRateLimiter/);
    expect(route).toMatch(/429/);
    expect(route).toMatch(/askPublic\(/);
    expect(route).not.toMatch(/askAuthenticated|ctx\.|tenant_memberships|getAuthenticatedUser/);
    const svc = readFileSync(join(process.cwd(), "lib", "modules", "chatbot", "service.ts"), "utf8");
    const publicFn = svc.slice(svc.indexOf("async askPublic"), svc.indexOf("async askAuthenticated"));
    expect(publicFn).toMatch(/role: "public"/);
    expect(publicFn).toMatch(/loadCandidateChunks\(tenantId, "public"\)/);
    expect(publicFn).toMatch(/selectToolsForQuestion\(parsed\.question, "public"\)/);
    expect(publicFn).not.toMatch(/studentContext|resolveAuthenticatedStudentScope/);
  });
});

describe("RBAC for the calendar, certificates, timetable, homework, exams and promotion modules", () => {
  it("only declares permissions that exist, and each plugin manifest only claims real ones", () => {
    for (const r of ROLES) for (const p of RBAC_MATRIX[r]) expect(PERMISSIONS).toContain(p);
    for (const m of CORE_PLUGINS) for (const p of m.permissions) expect(isPermission(p), `${m.key}:${p}`).toBe(true);
    for (const k of ["core.calendar", "core.announcements", "core.certificates", "core.timetable", "core.homework", "core.exams", "core.promotion"]) {
      expect(CORE_PLUGINS.map((p) => p.key)).toContain(k);
    }
  });
  it("makes irreversible decisions principal-only", () => {
    for (const p of ["certificates:approve", "exams:publish", "promotion:execute"] as const) {
      expect(can("principal", p), p).toBe(true);
      expect(can("super_admin", p), p).toBe(true);
      for (const r of ["admin_staff", "teacher", "accountant", "trustee", "parent", "student"]) expect(can(r, p), `${r} ${p}`).toBe(false);
    }
  });
  it("lets teachers run their classroom and nothing school-wide", () => {
    for (const p of ["homework:manage", "exams:marks_enter", "exams:marks_read", "timetable:read", "calendar:read"] as const) expect(can("teacher", p), p).toBe(true);
    for (const p of ["timetable:manage", "calendar:manage", "announcements:manage", "certificates:manage", "exams:manage", "exams:publish", "promotion:read"] as const) expect(can("teacher", p), p).toBe(false);
  });
  it("keeps parents and students to reading, and only students submit homework", () => {
    for (const r of ["parent", "student"]) {
      for (const p of ["homework:manage", "exams:marks_read", "exams:marks_enter", "exams:manage", "certificates:manage", "timetable:manage", "calendar:manage"] as const) expect(can(r, p), `${r} ${p}`).toBe(false);
      for (const p of ["report_cards:read", "homework:read", "calendar:read", "announcements:read", "timetable:read"] as const) expect(can(r, p), `${r} ${p}`).toBe(true);
    }
    expect(can("student", "homework:submit")).toBe(true);
    expect(can("parent", "homework:submit")).toBe(false);
    expect(can("accountant", "report_cards:read")).toBe(false);
  });
});

describe("storage keys (path traversal and URL checks)", () => {
  it("accepts plain relative object keys", () => {
    for (const k of ["tenants/abc/homework/1.pdf", "uploads/a b.png", "x/y/z.jpg"]) expect(isValidStorageKey(k), k).toBe(true);
  });
  it("refuses URLs, schemes, absolute paths, traversal (also encoded), backslashes and control characters", () => {
    for (const k of ["https://evil.example/x", "javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "//evil.example/x", "/etc/passwd", "\\\\server\\share",
      "a/../b", "../secret", "a/%2e%2e/b", "a/%252e%252e/b", "a\\b", "a\u0000b", "a\nb", "ab", "a/./b", "%zz/bad", "x".repeat(501)]) {
      expect(isValidStorageKey(k), JSON.stringify(k)).toBe(false);
    }
  });
  it("applies the same rule to announcement attachments", () => {
    const att = (storage_key: string) => attachmentSchema.safeParse({ name: "f", storage_key, mime_type: "application/pdf", size_bytes: 10 }).success;
    expect(att("tenants/a/circular.pdf")).toBe(true);
    for (const k of ["javascript:alert(1)", "//evil.example/x", "a/%2e%2e/b", "https://evil.example/x", "/abs"]) expect(att(k), k).toBe(false);
  });
});

describe("calendar audiences", () => {
  it("shows each viewer only their own audience; the public feed carries only 'all'", () => {
    expect(audienceAllows("principal", "staff")).toBe(true);
    expect(audienceAllows("parent", "parents")).toBe(true);
    expect(audienceAllows("parent", "staff")).toBe(false);
    expect(audienceAllows("parent", "students")).toBe(false);
    expect(audienceAllows("student", "students")).toBe(true);
    expect(audienceAllows("student", "parents")).toBe(false);
    expect(audienceAllows("teacher", "staff")).toBe(true);
    expect(audienceAllows("teacher", "parents")).toBe(false);
    expect(audienceAllows("public", "all")).toBe(true);
    for (const a of ["staff", "students", "parents"]) expect(audienceAllows("public", a), a).toBe(false);
  });
});

describe("certificate engine", () => {
  it("escapes every interpolated value (no stored XSS)", () => {
    expect(escapeHtml(`<script>alert("x")</script>&'`)).toBe("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;&#39;");
    const html = renderCertificateTemplate("<p>{{student_name}} / {{admission_no}} / {{reason_for_leaving}}</p>", {
      student_name: `<img src=x onerror=alert(1)>`, admission_no: `"><svg onload=1>`, class_label: "1", academic_year: "2026-27", issue_date: "d", serial_no: "s", reason_for_leaving: "<b>x</b>",
    });
    expect(html).not.toMatch(/<img|<svg|<b>/);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
  it("lets only a principal override a missing no-dues clearance on a TC", () => {
    expect(validateTcClearance("tc", {}, "admin_staff")).toMatchObject({ ok: false });
    expect(validateTcClearance("tc", { override_reason: "Fees waived by management" }, "admin_staff")).toMatchObject({ ok: false });
    expect(validateTcClearance("tc", { override_reason: "ok" }, "principal")).toMatchObject({ ok: false }); // reason too short
    expect(validateTcClearance("tc", { override_reason: "Fees waived by management" }, "principal")).toEqual({ ok: true });
    expect(validateTcClearance("tc", { fee_cleared: true }, "admin_staff")).toEqual({ ok: true });
    expect(validateTcClearance("bonafide", {}, "admin_staff")).toEqual({ ok: true });
  });
  it("detects any change to the certified payload", () => {
    const input = { tenant_id: "t", serial_no: "TC/2026-27/0001", certificate_type: "tc" as const, academic_year_label: "2026-27",
      recipient_snapshot_json: { full_name: "A", admission_no: "1", class_label: "5", academic_year: "2026-27" } };
    const sha = computeCertificateHash(input);
    expect(verifyCertificateHash({ ...input, payload_sha256: sha })).toBe(true);
    expect(verifyCertificateHash({ ...input, serial_no: "TC/2026-27/0002", payload_sha256: sha })).toBe(false);
    expect(verifyCertificateHash({ ...input, recipient_snapshot_json: { ...input.recipient_snapshot_json, full_name: "B" }, payload_sha256: sha })).toBe(false);
    expect(verifyCertificateHash({ ...input, payload_sha256: null })).toBe(false);
  });
});

import { validateCertificateTemplate, DEFAULT_CERTIFICATE_TEMPLATES } from "@/lib/modules/certificates/engine";
describe("certificate templates", () => {
  it("accepts the built-in templates and rejects script, handlers, links and unknown placeholders", () => {
    for (const t of Object.values(DEFAULT_CERTIFICATE_TEMPLATES)) expect(validateCertificateTemplate(t), t).toEqual([]);
    for (const bad of ["<script>alert(1)</script>", '<p onclick="x()">{{student_name}}</p>', '<a href="javascript:x">{{student_name}}</a>', "<img src=x onerror=1>",
      "<p>{{secret}}</p>", "<!-- c --><p>x</p>", "<iframe src=x></iframe>", '<p style="x">{{student_name}}</p>']) {
      expect(validateCertificateTemplate(bad).length, bad).toBeGreaterThan(0);
    }
  });
});

describe("institutional AI routes", () => {
  const ai = routes.filter((r) => r.rel.startsWith("ai/") || r.rel === "chatbot/feedback/route.ts");
  it("exposes exactly the intended endpoints", () => {
    expect(ai.map((r) => r.rel).sort()).toEqual([
      "ai/brief/generate/route.ts", "ai/knowledge/sync-announcements/route.ts", "ai/mis/query/route.ts", "ai/orchestrate/route.ts", "ai/proposals/[id]/route.ts",
      "ai/proposals/route.ts", "ai/providers/[key]/enable/route.ts", "ai/providers/[key]/route.ts", "ai/providers/[key]/test/route.ts", "ai/providers/route.ts", "ai/quota/route.ts", "ai/tasks/[id]/route.ts", "ai/tasks/route.ts", "ai/usage/route.ts", "chatbot/feedback/route.ts",
    ]);
  });
  it("gates each one by an ai:* (or chatbot) permission and its plugin, never by a body field", () => {
    for (const r of ai) {
      expect(r.src, r.rel).toMatch(/tenantRoute(?:<[^>]*>)?\(\s*"(ai:[a-z_]+|chatbot:ask)",\s*"(core\.ai_orchestrator|core\.chatbot)"/);
      expect(r.src, r.rel).not.toMatch(/tenant_id|user_id|student_id|role\b.*readJson|body\.role/);
    }
  });
  it("has no route that publishes, pays, marks or sends on the AI's behalf", () => {
    for (const r of ai) expect(r.src, r.rel).not.toMatch(/publish|release|sendCircular|markAttendance|enterMarks|payments\./);
  });
  it("hands governance (usage, quota) to the principal only and approval to the office", () => {
    for (const p of ["ai:governance", "ai:brief", "ai:knowledge_sync"] as const) expect(ROLES.filter((r) => can(r, p)).includes("teacher"), p).toBe(false);
    expect(ROLES.filter((r) => can(r, "ai:governance")).sort()).toEqual(["principal", "super_admin"]);
  });
});

describe("operational intelligence routes", () => {
  const ops = routes.filter((r) => r.rel.startsWith("ops-intelligence/"));
  it("exposes exactly the intended endpoints", () => {
    expect(ops.map((r) => r.rel).sort()).toEqual([
      "ops-intelligence/alerts/[id]/route.ts", "ops-intelligence/alerts/route.ts", "ops-intelligence/rules/[ruleId]/route.ts", "ops-intelligence/rules/route.ts",
      "ops-intelligence/runs/route.ts", "ops-intelligence/scan/route.ts", "ops-intelligence/summary/route.ts",
    ]);
  });
  it("gates each one by an ops:* permission and the ops plugin, with writes behind the manage permissions", () => {
    for (const r of ops) {
      expect(r.src, r.rel).toMatch(/tenantRoute(?:<[^>]*>)?\(\s*"ops:[a-z_]+",\s*"core\.ops_intelligence"/);
      expect(r.src, r.rel).not.toMatch(/tenant_id|user_id|student_id|body\.role/);
    }
    const write = (rel: string) => ops.find((r) => r.rel === rel)!.src;
    expect(write("ops-intelligence/scan/route.ts")).toMatch(/"ops:scan"/);
    expect(write("ops-intelligence/alerts/[id]/route.ts")).toMatch(/PATCH[\s\S]*"ops:alerts_manage"/);
    expect(write("ops-intelligence/rules/[ruleId]/route.ts")).toMatch(/PATCH[\s\S]*"ops:rules_manage"/);
  });
  it("keeps trustees read-only and teachers, parents and students out", () => {
    for (const role of ["teacher", "parent", "student", "accountant"] as const) for (const p of ["ops:read", "ops:scan", "ops:alerts_manage", "ops:rules_manage"] as const) expect(can(role, p), `${role} ${p}`).toBe(false);
    expect(can("trustee", "ops:read")).toBe(true);
    for (const p of ["ops:scan", "ops:alerts_manage", "ops:rules_manage"] as const) expect(can("trustee", p), p).toBe(false);
  });
});

describe("platform subscription billing routes", () => {
  const billing = routes.filter((r) => r.rel.startsWith("billing/"));
  it("exposes exactly the intended school endpoints, each behind billing permissions and the billing plugin", () => {
    expect(billing.map((r) => r.rel).sort()).toEqual(["billing/checkout/order/route.ts", "billing/checkout/verify/route.ts", "billing/orders/[id]/route.ts", "billing/plans/route.ts", "billing/subscription/cancel/route.ts", "billing/subscription/route.ts"]);
    for (const r of billing) {
      expect(r.src, r.rel).toMatch(/tenantRoute(?:<[^>]*>)?\(\s*"billing:(read|manage)",\s*"core\.billing"/);
      expect(r.src, r.rel).not.toMatch(/tenant_id|body\.|amount_paise|student|fee_payments|student_invoices/);
    }
    for (const w of ["billing/checkout/order/route.ts", "billing/checkout/verify/route.ts", "billing/subscription/cancel/route.ts"]) expect(billing.find((r) => r.rel === w)!.src, w).toMatch(/"billing:manage"/);
  });
  it("keeps the platform HQ route behind a named HQ permission and nothing else", () => {
    for (const rel of PLATFORM) { const r = routes.find((x) => x.rel === rel)!; expect(r.src, rel).toMatch(/await requireHqPermissionApi\("hq:[a-z_.]+"\)/); expect(r.src, rel).not.toMatch(/tenant_memberships|x-tenant-id/); }
  });
  it("is for the principal and super admin only", () => {
    for (const p of ["billing:read", "billing:manage"] as const) expect(ROLES.filter((r) => can(r, p)).sort(), p).toEqual(["principal", "super_admin"]);
  });
});
