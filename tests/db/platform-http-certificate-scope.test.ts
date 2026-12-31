/**
 * Student certificates over HTTP stay inside the caller's campuses: lists, reads, decisions by guessed id and batches.
 * Real route handlers, permission gate and SQL on PGlite (multi-campus fixture); only sign-in is replaced. All data is synthetic.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { seedMulticampus, T, U } from "./multicampus-fixture";
import { setHttpDb, httpReq, hit, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { GET as certList, POST as certCreate } from "@/app/api/v1/certificates/route";
import { POST as revoke } from "@/app/api/v1/certificates/[id]/revoke/route";
import { POST as reject } from "@/app/api/v1/certificates/[id]/reject/route";
import { POST as duplicate } from "@/app/api/v1/certificates/[id]/duplicate/route";
import { POST as batch } from "@/app/api/v1/certificates/batch/route";
import { GET as logs } from "@/app/api/v1/certificates/[id]/verification-logs/route";
import { GET as reqList } from "@/app/api/v1/certificates/requests/route";
import { GET as reqGet } from "@/app/api/v1/certificates/requests/[id]/route";
import { POST as transition } from "@/app/api/v1/certificates/requests/[id]/transition/route";

let db: PGlite; let st: (n: number) => string;
const A = T.A;
const ids: Record<string, string> = {};
const ask = async (h: unknown, method: string, path: string, user: string, body?: unknown, params: Record<string, string> = {}) =>
  hit(h as never, httpReq(method, path, { user, tenant: A }, body), { params: Promise.resolve(params) } as never) as Promise<{ status: number; json: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any
const count = async () => Number((await db.query<{ n: number }>(`select count(*)::int n from public.issued_certificates`)).rows[0]!.n);

beforeAll(async () => {
  db = await createDb(); setHttpDb(db); const fx = await seedMulticampus(db); st = fx.stu; await seedEntitlements(db, [A]);
  for (const n of [1, 14]) {
    await db.exec("set session_replication_role = replica");
    ids[`cert${n}`] = (await db.query<{ id: string }>(`insert into public.issued_certificates (tenant_id, certificate_type, academic_year_label, student_ref_id, recipient_snapshot_json, rendered_body, status, drafted_by)
      values ('${A}', 'bonafide', '2026-27', '${st(n)}', '{}', 'synthetic', 'pending_approval', '${U.pA}') returning id`)).rows[0]!.id;
    ids[`req${n}`] = (await db.query<{ id: string }>(`insert into public.certificate_requests (tenant_id, idempotency_key, type_code, category, academic_year_label, subject_type, student_id, requested_by_user_id, requested_by_role)
      values ('${A}', 'syn-${n}', 'bonafide', 'student', '2026-27', 'student', '${st(n)}', '${U.pA}', 'principal') returning id`)).rows[0]!.id;
    await db.exec("set session_replication_role = origin");
  }
}, 300_000);

describe("a main-campus principal and north-campus certificates", () => {
  it("lists only their own campus's certificates and requests; a school-wide principal lists both", async () => {
    const got = async (h: unknown, path: string, user: string) => ((await ask(h, "GET", path, user)).json.items as Array<{ id: string }>).map((x) => x.id).sort();
    expect(await got(certList, "/api/v1/certificates", U.cpMain)).toEqual([ids.cert1]);
    expect(await got(certList, "/api/v1/certificates", U.pA)).toEqual([ids.cert1, ids.cert14].sort());
    expect(await got(reqList, "/api/v1/certificates/requests", U.cpMain)).toEqual([ids.req1]);
    expect(await got(reqList, "/api/v1/certificates/requests", U.pA)).toEqual([ids.req1, ids.req14].sort());
  });
  it("cannot read or decide them by guessed id", async () => {
    const c = ids.cert14!, r = ids.req14!;
    expect((await ask(reqGet, "GET", `/api/v1/certificates/requests/${r}`, U.cpMain, undefined, { id: r })).status).toBe(404);
    expect((await ask(reqGet, "GET", `/api/v1/certificates/requests/${ids.req1}`, U.cpMain, undefined, { id: ids.req1! })).status).toBe(200);
    expect((await ask(transition, "POST", `/api/v1/certificates/requests/${r}/transition`, U.cpMain, { to_status: "submitted" }, { id: r })).status).toBe(404);
    expect((await ask(logs, "GET", `/api/v1/certificates/${c}/verification-logs`, U.cpMain, undefined, { id: c })).status).toBe(404);
    for (const [h, path, body] of [[revoke, "revoke", { revoked_reason: "synthetic" }], [reject, "reject", { rejection_reason: "synthetic" }], [duplicate, "duplicate", {}]] as const) {
      expect((await ask(h, "POST", `/api/v1/certificates/${c}/${path}`, U.cpMain, body, { id: c })).status).toBe(404);
    }
    expect((await db.query<{ status: string }>(`select status from public.issued_certificates where id = '${c}'`)).rows[0]!.status).toBe("pending_approval");
  });
  it("cannot draft or batch-issue for another campus; one outsider in a batch issues nothing", async () => {
    const before = await count();
    const snap = { full_name: "Synthetic", class_label: "Class 1", admission_no: "A-1", academic_year: "2026-27" };
    expect((await ask(certCreate, "POST", "/api/v1/certificates", U.cpMain, { certificate_type: "bonafide", academic_year_label: "2026-27", student_ref_id: st(14), recipient_snapshot_json: snap })).status).toBe(404);
    expect((await ask(batch, "POST", "/api/v1/certificates/batch", U.cpMain, { certificate_type: "bonafide", academic_year_label: "2026-27", items: [{ student_ref_id: st(1), recipient_snapshot_json: snap }, { student_ref_id: st(14), recipient_snapshot_json: snap }] })).status).toBe(404);
    expect(await count()).toBe(before);
  });
});
