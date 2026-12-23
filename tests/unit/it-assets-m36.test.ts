import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ZodError } from "zod";
import { ApiError } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createItAssetsService } from "@/lib/modules/it-assets/service";
vi.mock("server-only", () => ({}));

/** The IT assets service and its routes, with the database replaced by a recorder. A pass proves request shapes, session-supplied identity, the refusal mapping and route guards, not database rules (those are proved against the real migration elsewhere). */
const U = "11111111-1111-4111-8111-111111111111", T = "22222222-2222-4222-8222-222222222222", ID = "33333333-3333-4333-8333-333333333333", ID2 = "44444444-4444-4444-8444-444444444444";
const actor = { tenantId: T, userId: U };
function rec(data: unknown = { ok: true }) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const db: Rpc = { rpc: (fn, args = {}) => { calls.push({ fn, args }); return Promise.resolve({ data, error: null }); } };
  return { db, calls, svc: createItAssetsService(db) };
}
const asset = { campus_id: ID, asset_tag: "LAP-001", name: "Synthetic laptop", type: "laptop" };
const assignBody = { kind: "staff", staff_id: ID2, issue_condition: "good", idempotency_key: "assign-key-0001" };

describe("identity comes from the session, never from the request", () => {
  it("every call carries the session's school and person; a body cannot name another school, person or actor", async () => {
    const { svc, calls } = rec();
    await svc.createAsset(actor, asset); await svc.assets(actor, {});
    expect(calls[0]).toMatchObject({ fn: "itm_asset_create_v1", args: { p_tenant_id: T, p_actor_id: U } });
    expect(calls[1]).toMatchObject({ fn: "itm_assets_v1", args: { p_tenant_id: T, p_actor_id: U } });
    for (const run of [
      () => svc.createAsset(actor, { ...asset, tenant_id: ID }), () => svc.createAsset(actor, { ...asset, created_by: ID2 }), () => svc.assign(actor, ID, { ...assignBody, assigned_by: ID2 }),
      () => svc.assignDuty(actor, { user_id: ID, role: "technician", granted_by: ID2 }), () => svc.verifyTicket(actor, ID, { verified_by: ID2 }),
      () => svc.decideRetire(actor, ID, { approve: true, retired_by: ID2 }), () => svc.dispose(actor, ID, { wipe_status: "confirmed", wipe_ref: "WIPE-1", method: "recycler", wipe_by: ID2 }),
    ]) await expect((async () => run())()).rejects.toThrow();
    expect(calls).toHaveLength(2);
  });
});

describe("shapes are validated before the database is reached", () => {
  it("refuses bad bodies, ids and values", async () => {
    const { svc, calls } = rec();
    const bad: Array<() => Promise<unknown>> = [
      () => svc.createAsset(actor, { ...asset, type: "toaster" }), () => svc.createAsset(actor, { ...asset, asset_tag: "bad tag!" }), () => svc.createAsset(actor, { ...asset, type: "other" }),
      () => svc.createAsset(actor, { ...asset, serial_no: "x" }), () => svc.createAsset(actor, { ...asset, campus_id: "nope" }), () => svc.createAsset(actor, { ...asset, purchase_date: "last week" }),
      () => svc.createAsset(actor, { ...asset, lifecycle: "disposed" }), () => svc.createAsset(actor, { ...asset, password: "x" }), () => svc.updateAsset(actor, ID, { serial_no: "ABC123" }), () => svc.updateAsset(actor, ID, { asset_tag: "NEW-1" }),
      () => svc.updateAsset(actor, ID, { location_id: ID2 }), () => svc.correctAsset(actor, ID, { field: "name", value: "x", reason: "because of a typo" }), () => svc.correctAsset(actor, ID, { field: "serial_no", value: "ABC123", reason: "x" }),
      () => svc.transition(actor, ID, { to: "retired" }), () => svc.transition(actor, ID, { to: "disposed" }), () => svc.transition(actor, ID, { to: "assigned" }),
      () => svc.assign(actor, ID, { ...assignBody, idempotency_key: "short" }), () => svc.assign(actor, ID, { ...assignBody, staff_id: undefined }), () => svc.assign(actor, ID, { ...assignBody, kind: "room" }), () => svc.assign(actor, ID, { ...assignBody, kind: "pet" }),
      () => svc.assign(actor, ID, { ...assignBody, accessories: Array.from({ length: 20 }, () => "charger") }), () => svc.transfer(actor, ID, { ...assignBody }), () => svc.returnDevice(actor, ID, { return_condition: "shiny" }),
      () => svc.dispose(actor, ID, { wipe_status: "securely_erased", method: "recycler" }), () => svc.dispose(actor, ID, { wipe_status: "confirmed" }), () => svc.assignDuty(actor, { user_id: ID, role: "principal" }),
      () => svc.saveLicence(actor, { software_id: ID, licence_type: "per_device", seats: 2, secret_ref: "ABCDE-12345-FGHIJ-67890" }), () => svc.saveLicence(actor, { software_id: ID, licence_type: "per_device", seats: 2, secret_ref: "Has Spaces" }),
      () => svc.saveLicence(actor, { licence_type: "site" }), () => svc.saveLicence(actor, { software_id: ID, licence_type: "per_device", key: "ABCDE-12345" }), () => svc.saveLicence(actor, { software_id: ID, licence_type: "per_device", licence_key: "x" }),
      () => svc.recordInstall(actor, ID, {}), () => svc.createTicket(actor, { title: "ab", idempotency_key: "ticket-key-0001" }), () => svc.createTicket(actor, { title: "Screen broken", idempotency_key: "short" }),
      () => svc.createTicket(actor, { title: "Screen broken", idempotency_key: "ticket-key-0001", priority: "whenever" }), () => svc.progressTicket(actor, ID, { status: "verified" }), () => svc.progressTicket(actor, ID, { status: "closed" }),
      () => svc.verifyTicket(actor, ID, { vendor_rating: 9 }), () => svc.saveContract(actor, { campus_id: ID, kind: "amc" }), () => svc.saveContract(actor, { campus_id: ID, kind: "lifetime", starts_on: "2026-01-01", ends_on: "2026-12-31" }),
      () => svc.setPosture(actor, ID, { encryption: "yes" }), () => svc.setPosture(actor, ID, { verified: true }), () => svc.setPosture(actor, ID, { compliance: "secure", source: "provider" }),
      () => svc.reportIncident(actor, ID, { kind: "misplaced" }), () => svc.resolveIncident(actor, ID, { status: "open" }), () => svc.requestRevocation(actor, ID, { reason: "x" }), () => svc.decideRevocation(actor, ID, { actioned: true }),
      () => svc.createAudit(actor, { campus_id: ID, name: "ab" }), () => svc.verifyAuditItem(actor, ID, { result: "location_mismatch" }), () => svc.verifyAuditItem(actor, ID, { result: "serial_mismatch" }), () => svc.resolveAuditItem(actor, ID, { resolution: "x" }),
      () => svc.saveRoom(actor, { location_id: ID, kind: "gym" }), () => svc.addReadiness(actor, ID, { display_ok: true }), () => svc.linkDocument(actor, { ref_type: "student", ref_id: ID, document_id: ID2, kind: "invoice" }),
      () => svc.documents(actor, { ref_type: "asset" }), () => svc.assets(actor, { limit: "9999" }), () => svc.tickets(actor, { mine: "maybe" }), () => svc.report(actor, { campus_id: "nope" }), () => svc.auditTrail(actor, { limit: "9999" }),
      () => svc.saveSettings(actor, { allow_student_assignment: "yes" }), () => svc.saveSettings(actor, { allow_student_assignment: true, extra: 1 }),
    ];
    for (const run of bad) await expect((async () => run())()).rejects.toBeInstanceOf(ZodError);
    expect(calls).toHaveLength(0);
  });
  it("accepts well-formed requests and sends only declared fields", async () => {
    const { svc, calls } = rec();
    await svc.updateAsset(actor, ID, { name: "Renamed laptop", expected_version: 3 });
    await svc.assign(actor, ID, assignBody);
    await svc.dispose(actor, ID, { wipe_status: "confirmed", wipe_ref: "WIPE-JOB-2291", method: "recycler" });
    await svc.saveLicence(actor, { software_id: ID, licence_type: "per_device", seats: 3, secret_ref: "vault/m36/office-suite" });
    await svc.tickets(actor, { mine: "true", status: "open" });
    expect(calls[0]).toMatchObject({ fn: "itm_asset_update_v1", args: { p_asset_id: ID, p: { name: "Renamed laptop" }, p_expected_version: 3 } });
    expect((calls[0]!.args as { p: Record<string, unknown> }).p).not.toHaveProperty("expected_version");
    expect(calls[1]).toMatchObject({ fn: "itm_assign_v1", args: { p_asset_id: ID, p: { kind: "staff", staff_id: ID2 } } });
    expect(calls[2]).toMatchObject({ fn: "itm_dispose_v1", args: { p: { wipe_status: "confirmed", wipe_ref: "WIPE-JOB-2291" } } });
    expect(calls[3]).toMatchObject({ fn: "itm_licence_save_v1", args: { p: { secret_ref: "vault/m36/office-suite" } } });
    expect(calls[4]).toMatchObject({ fn: "itm_tickets_v1", args: { p: { mine: true, status: "open" } } });
  });
});

describe("a refused decision is one plain 403 that says nothing about why", () => {
  it("maps denied to 403 without echoing the reason, for assignment, transfer, retirement, disposal, verification, revocation and audit approval", async () => {
    const { svc } = rec({ denied: "self_approval" });
    for (const run of [
      () => svc.assign(actor, ID, assignBody), () => svc.transfer(actor, ID, { ...assignBody, reason: "Teacher changed class" }), () => svc.decideRetire(actor, ID, { approve: true }),
      () => svc.dispose(actor, ID, { wipe_status: "not_confirmed", method: "recycler" }), () => svc.verifyTicket(actor, ID, {}), () => svc.decideRevocation(actor, ID, { actioned: true, note: "Done elsewhere" }),
      () => svc.approveAudit(actor, ID), () => svc.transition(actor, ID, { to: "available" }), () => svc.resolveIncident(actor, ID, { status: "closed", note: "Recovered", lift_restriction: true }), () => svc.assignDuty(actor, { user_id: ID2, role: "it_admin" }),
    ]) {
      const e = await (async () => run())().then(() => null, (x) => x);
      expect(e).toBeInstanceOf(ApiError); expect((e as ApiError).status).toBe(403); expect(String((e as ApiError).message)).not.toMatch(/self|approval|restricted|conflict|denied/i);
    }
  });
  it("passes an ordinary result through", async () => {
    const { svc } = rec({ id: ID, lifecycle: "available" });
    expect(await svc.asset(actor, ID)).toEqual({ id: ID, lifecycle: "available" });
  });
});

describe("no secret leaks through the service layer", () => {
  it("the source has no logging, no direct tables, no provider or vendor calls and no key handling", () => {
    for (const f of ["service.ts", "http.ts", "schemas.ts"]) {
      const src = readFileSync(join(process.cwd(), "lib", "modules", "it-assets", f), "utf8");
      expect(src, f).not.toMatch(/console\.|fetch\(|\.from\(|process\.env|sendgrid|twilio|msg91|smtp|intune|jamf|workspace_one/i);
    }
  });
  it("there is no password, unlock code, licence key or token field in any request shape", () => {
    const src = readFileSync(join(process.cwd(), "lib", "modules", "it-assets", "schemas.ts"), "utf8").replace(/\/\*\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(src).not.toMatch(/\b(password|passcode|unlock_code|pin_code|activation_key|licen[sc]e_key|api_key|token)\s*:/i);
    expect(src).toMatch(/secret_ref/);
  });
});

describe("every IT assets route is behind a signed-in school member and takes nothing from the caller's identity", () => {
  const files: string[] = [];
  (function walk(d: string) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n === "route.ts") files.push(p); } })(join(process.cwd(), "app", "api", "v1", "it-assets"));
  it("has the routes, each wrapped in tenantRoute with the gate and no direct database access", () => {
    expect(files.length).toBeGreaterThanOrEqual(55);
    let handlers = 0;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const exported = src.match(/^export const (GET|POST|PATCH|PUT|DELETE) = /gm) ?? [];
      const wrapped = src.match(/tenantRoute(<[^>]*>)?\(IT_PERM, PLUGIN,/g) ?? [];
      expect(exported.length, f).toBe(wrapped.length); handlers += exported.length;
      expect(src, f).not.toMatch(/createAdminClient|from\(|\.rpc\(|tenant_id|tenantId:|userId:/);
    }
    expect(handlers).toBeGreaterThanOrEqual(70);
  });
  it("there is no public QR route, bulk export or download route, and no unauthenticated route", () => {
    const rel = files.map((f) => f.slice(join(process.cwd(), "app", "api", "v1").length));
    for (const f of rel) expect(f).not.toMatch(/export|download|public|qr|barcode/i);
  });
  it("the cron route refuses an unauthenticated call", async () => {
    vi.stubEnv("CRON_SECRET", "test-cron-secret-value-0001");
    const { GET } = await import("@/app/api/cron/it-assets/route");
    expect((await GET(new Request("http://localhost/api/cron/it-assets"))).status).toBe(401);
    expect((await GET(new Request("http://localhost/api/cron/it-assets", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
  });
});
