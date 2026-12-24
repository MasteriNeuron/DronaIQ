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
