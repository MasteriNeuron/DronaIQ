/**
 * Guessed-ID sweep: a principal limited to the main campus uses another campus's student ID on every per-student read, and on the guardian actions that take the student in the request body.
 * Real route handlers, permission gate and SQL on PGlite (multi-campus fixture); only sign-in is replaced. All data is synthetic.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createDb } from "./harness";
import { seedMulticampus, T, U } from "./multicampus-fixture";
import { setHttpDb, httpReq, hit, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { POST as link } from "@/app/api/v1/family/guardians/links/route";
import { POST as openCase } from "@/app/api/v1/family/guardians/cases/route";
import { POST as consentRequest } from "@/app/api/v1/family/guardians/consent-requests/route";
import { POST as consentOffline } from "@/app/api/v1/family/guardians/consents/offline/route";
import { POST as custody } from "@/app/api/v1/family/guardians/custody-orders/route";
import { POST as participation } from "@/app/api/v1/activities/events/[id]/participations/route";
import { POST as eventConsent } from "@/app/api/v1/activities/events/[id]/consents/route";
import { POST as housePoints } from "@/app/api/v1/activities/houses/points/route";
import { POST as reservation } from "@/app/api/v1/library/reservations/route";
import { POST as member } from "@/app/api/v1/family/guardians/households/[id]/members/route";

let db: PGlite;
const A = T.A;
const GUARDIAN = "c0000000-0000-4000-8000-0000000000a1";
const ROOT = join(process.cwd(), "app/api/v1");
const routes = (readdirSync(ROOT, { recursive: true }) as string[]).map((p) => p.replaceAll("\\", "/"))
  .filter((p) => /students\/\[(id|studentId)\](\/[a-z-]+)*\/route\.ts$/.test(p) && /export const GET/.test(readFileSync(join(ROOT, p), "utf8")))
  .filter((p) => !p.startsWith("medical/parent/"));
let st: (n: number) => string;

const read = async (route: string, student: string) => {
  const mod = await import(/* @vite-ignore */ join(ROOT, route));
  const path = `/api/v1/${route.replace("/route.ts", "").replace(/\[(id|studentId)\]/, student)}`;
  return hit(mod.GET as never, httpReq("GET", path, { user: U.cpMain, tenant: A }), { params: Promise.resolve({ id: student, studentId: student }) } as never) as Promise<{ status: number; text: string }>;
};

beforeAll(async () => {
  db = await createDb(); setHttpDb(db); ({ stu: st } = await seedMulticampus(db)); await seedEntitlements(db, [A]);
  await db.exec(`insert into public.guardians (id, tenant_id, full_name, phone) values ('${GUARDIAN}', '${A}', 'Synthetic Guardian', '+919000000000')`);
}, 300_000);

describe("another campus's student ID on per-student reads", () => {
  it.each(routes)("%s", async (route) => {
    const other = await read(route, st(14));
    // refused, or an answer that carries nothing about that student
    if (other.status === 200) expect(other.text).not.toContain("Synthetic 14");
    else expect([402, 403, 404, 422, 400]).toContain(other.status);
  });
});

describe("guardian actions naming a student in the body", () => {
  const body = (student: string) => ({
    link: { student_id: student, guardian_id: GUARDIAN, relationship: "mother" },
    case: { kind: "custody_dispute", student_id: student, summary: "Synthetic dispute summary" },
    consent: { student_id: student, purpose: "field_trip", idempotency_key: "synthetic-key-0001" },
    offline: { student_id: student, guardian_id: GUARDIAN, purpose: "field_trip", decision: "granted", evidence_ref: `${A}/synthetic/evidence.pdf` },
    custody: { student_id: student, order_kind: "court_order", order_ref: "SYN/1", issued_by: "Synthetic Court", effective_from: "2026-04-01", summary: "Synthetic order summary" },
  });
  const cases = [["link", link, "family/guardians/links"], ["case", openCase, "family/guardians/cases"], ["consent", consentRequest, "family/guardians/consent-requests"], ["offline", consentOffline, "family/guardians/consents/offline"], ["custody", custody, "family/guardians/custody-orders"]] as const;
  it.each(cases)("%s for another campus is not found", async (name, handler, path) => {
    const r = (await hit(handler as never, httpReq("POST", `/api/v1/${path}`, { user: U.cpMain, tenant: A }, body(st(14))[name]), { params: Promise.resolve({}) } as never)) as { status: number; text: string };
    expect({ status: r.status, text: r.text.slice(0, 120) }).toMatchObject({ status: 404 });
  });
  it.each(cases)("%s for their own campus is not refused as out of scope", async (name, handler, path) => {
    const r = (await hit(handler as never, httpReq("POST", `/api/v1/${path}`, { user: U.cpMain, tenant: A }, body(st(1))[name]), { params: Promise.resolve({}) } as never)) as { status: number; text: string };
    expect(r.status, r.text).not.toBe(404);
  });
});

describe("other writes that name a student in the body", () => {
  const OTHER = "e0000000-0000-4000-8000-0000000000e1";
  const writes = [
    ["event participation", participation, "activities/events/x/participations", (s: string) => ({ student_id: s })],
    ["event award", participation, "activities/events/x/participations", (s: string) => ({ student_id: s, position_awarded: "first" })],
    ["event consent", eventConsent, "activities/events/x/consents", (s: string) => ({ student_id: s, action: "granted" })],
    ["house points", housePoints, "activities/houses/points", (s: string) => ({ academic_session_id: OTHER, house_id: OTHER, student_id: s, points: 5, reason: "Synthetic points", category: "sports" })],
    ["library reservation", reservation, "library/reservations", (s: string) => ({ book_id: OTHER, borrower_type: "student", student_id: s })],
    ["household member", member, "family/guardians/households/x/members", (s: string) => ({ student_id: s })],
  ] as const;
  beforeAll(async () => {
    // a real open event, so an in-scope request is answered by the event rules rather than "not found"
    await db.exec("set session_replication_role = replica");
    await db.exec(`insert into public.school_events (id, tenant_id, academic_session_id, title, event_type, starts_on, ends_on, status, approval_status, approval_basis)
      values ('${OTHER}', '${A}', '${OTHER}', 'Synthetic event', 'competition', current_date + 10, current_date + 10, 'registration_open', 'approved', 'legacy_unverified')`);
    await db.exec("set session_replication_role = origin");
  });
  const send = async (handler: unknown, path: string, body: unknown) =>
    (await hit(handler as never, httpReq("POST", `/api/v1/${path.replace("/x/", `/${OTHER}/`)}`, { user: U.cpMain, tenant: A }, body), { params: Promise.resolve({ id: OTHER }) } as never)) as { status: number; text: string };
  it.each(writes)("%s: another campus's student is out of scope before anything is written", async (_n, handler, path, body) => {
    const r = await send(handler, path, body(st(14)));
    expect({ status: r.status, text: r.text }).toEqual({ status: 404, text: '{"error":"not_found"}' });
  });
  it.each(writes)("%s: their own campus's student gets past the campus check", async (_n, handler, path, body) => {
    const r = await send(handler, path, body(st(1)));
    expect(r.text).not.toBe('{"error":"not_found"}');
  });
});
