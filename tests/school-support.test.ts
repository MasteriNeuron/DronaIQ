import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { can, navFor } from "@/lib/admin/roles";
import { NewTicket } from "@/lib/modules/school-support/service";

/** A school's helpdesk with the DronaIQ team (migration 059). */
const svc = readFileSync("lib/modules/school-support/service.ts", "utf8");
const actions = readFileSync("app/admin/(console)/support/actions.ts", "utf8");
const hq = readFileSync("app/hq/support/schools/actions.ts", "utf8");
const sql = readFileSync("supabase/migrations/20261217000059_school_support_tickets.sql", "utf8");

describe("who can raise tickets", () => {
  it("principal, office and accounts staff; not teachers or trustees", () => {
    for (const r of ["principal", "admin_staff", "accountant"] as const) expect(can(r, "support.use")).toBe(true);
    for (const r of ["teacher", "trustee"] as const) expect(can(r, "support.use")).toBe(false);
    expect(navFor("accountant").map((n) => n.label)).toContain("Help from DronaIQ");
  });
  it("only DronaIQ staff with the support right answer, from Founder HQ", () => {
    expect(hq.match(/await requireHqPermission\("hq:support\.reply"\)/g)?.length).toBe(2);
    expect(hq).not.toMatch(/requirePlatformAdmin\(\)/);
  });
});

describe("one school never sees another's tickets", () => {
  it("school actions take the school from the session", () => {
    expect(actions).not.toMatch(/f\.get\("tenant/);
    expect(actions.match(/tenantId: ctx\.tenantId/g)?.length).toBe(3);
  });
  it("school-side reads filter by school; messages are tied to their ticket's school", () => {
    expect(svc).toContain('if (tenantId) q = q.eq("tenant_id", tenantId);');
    expect(svc).toContain('.eq("tenant_id", tenantId).order("last_activity_at"');
    expect(sql).toContain("foreign key (tenant_id, ticket_id) references public.school_support_tickets (tenant_id, id)");
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).toContain("force row level security");
  });
});

describe("raising a ticket", () => {
  it("needs a subject, a category and a real description", () => {
    expect(NewTicket.safeParse({ subject: "Fees", category: "billing", body: "Receipts show the wrong session year." }).success).toBe(true);
    expect(NewTicket.safeParse({ subject: "Fees", category: "billing", body: "help" }).success).toBe(false);
    expect(NewTicket.safeParse({ subject: "Fees", category: "pricing", body: "Receipts show the wrong session year." }).success).toBe(false);
  });
  it("a closed ticket cannot be reopened by a reply", () => {
    expect(svc).toContain('if (!t || t.status === "closed") return false;');
  });
});
