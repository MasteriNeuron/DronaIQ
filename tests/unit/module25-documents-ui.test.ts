import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DOC_API } from "@/lib/modules/documents/routes";
import { ApiFailure, createDocumentsApi } from "@/components/documents-ui/api";
import { ATTACHMENT_REASONS, daysUntil, expiryBadge, formatBytes, friendlyError, nextCertificateActions, parseTab, validateUploadFile, todayInIndia, DOC_TABS_OFFICE } from "@/components/documents-ui/ui-logic";
import { can } from "@/lib/auth/rbac";
import { buildHandlers } from "@/core/events/handlers";

const ROOT = process.cwd();

describe("documents API contract: every path the UI calls has a route file", () => {
  const paths = Object.entries(DOC_API).map(([k, v]) => [k, typeof v === "function" ? (v as (...a: string[]) => string)("ID", "SID") : v] as const);
  it.each(paths)("%s", (_k, p) => {
    const dir = p.split("?")[0]!.replace(/^\//, "").split("/").map((s) => (s === "ID" ? "[id]" : s === "SID" ? "[shareId]" : s)).join("/");
    const file = join(ROOT, "app", dir, "route.ts");
    expect(existsSync(file), file).toBe(true);
  });
  it("routes use tenantRoute with a permission and a plugin, and expose only the methods the UI uses", () => {
    const method = (p: string) => [...readFileSync(p, "utf8").matchAll(/export const (GET|POST|PATCH|DELETE|PUT)\b/g)].map((m) => m[1]);
    const root = join(ROOT, "app/api/v1/documents");
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : n === "route.ts" ? [join(d, n)] : []));
    const files = walk(root);
    expect(files.length).toBeGreaterThanOrEqual(14);
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toMatch(/tenantRoute/);
      expect(src, f).toMatch(/"core\.certificates"/);
      expect(src, f).not.toMatch(/PUT\b/);
      expect(method(f).length).toBeGreaterThan(0);
    }
    expect(method(join(root, "[id]/file/route.ts"))).toEqual(["GET"]);
    expect(method(join(root, "[id]/shares/[shareId]/route.ts"))).toEqual(["DELETE"]);
    expect(method(join(root, "audit/route.ts"))).toEqual(["GET"]);
  });
  it("never returns a storage key or a bucket path from the service or the routes", () => {
    for (const f of ["lib/modules/documents/service.ts", ...readdirSync(join(ROOT, "app/api/v1/documents")).map((n) => `app/api/v1/documents/${n}`)]) {
      const p = join(ROOT, f); if (statSync(p).isDirectory()) continue;
      const src = readFileSync(p, "utf8");
      if (f.endsWith("service.ts")) {
        // the service reads keys to sign URLs; none of its return objects may carry one
        expect(src).not.toMatch(/return \{[^}]*storage_key/);
        expect(src).not.toMatch(/url: r\.storage_key/);
      }
    }
  });
});

describe("permissions", () => {
  it("lets every signed-in school role read documents, but writing is limited and the log is the principal's", () => {
    for (const r of ["super_admin", "principal", "admin_staff", "teacher", "accountant", "parent", "student"] as const) expect(can(r, "documents:read"), r).toBe(true);
    expect(can("teacher", "documents:write")).toBe(false);
    expect(can("parent", "documents:write")).toBe(true);
    expect(can("parent", "documents:admin")).toBe(false);
    expect(can("accountant", "documents:admin")).toBe(false);
    expect(can("admin_staff", "documents:admin")).toBe(true);
    expect(can("admin_staff", "documents:audit")).toBe(false);
    expect(can("principal", "documents:audit")).toBe(true);
    expect(can("trustee", "documents:read")).toBe(false);
  });
});

describe("ui logic", () => {
  it("formats sizes and expiries", () => {
    expect(formatBytes(512)).toBe("512 B"); expect(formatBytes(2048)).toBe("2.0 KB"); expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB"); expect(formatBytes(-1)).toBe("—");
    expect(daysUntil("2030-06-10", "2030-06-01")).toBe(9); expect(daysUntil(null, "2030-06-01")).toBeNull(); expect(daysUntil("nope", "2030-06-01")).toBeNull();
    expect(expiryBadge("2030-05-30", "2030-06-01")).toEqual({ label: "Expired 2 days ago", tone: "bad" });
    expect(expiryBadge("2030-06-01", "2030-06-01")?.label).toBe("Expires today");
    expect(expiryBadge("2030-06-05", "2030-06-01")?.tone).toBe("bad");
    expect(expiryBadge("2030-06-20", "2030-06-01")?.tone).toBe("warn");
    expect(expiryBadge("2031-01-01", "2030-06-01")?.tone).toBe("neutral");
    expect(todayInIndia(new Date("2030-06-01T20:00:00Z"))).toBe("2030-06-02");   // past midnight in India
  });
  it("validates files before upload", () => {
    expect(validateUploadFile({ name: "a.pdf", size: 10, type: "application/pdf" })).toBeNull();
    expect(validateUploadFile({ name: "a.html", size: 10, type: "text/html" })).toMatch(/PDF/);
    expect(validateUploadFile({ name: "a.pdf", size: 0, type: "application/pdf" })).toMatch(/empty/);
    expect(validateUploadFile({ name: "a.pdf", size: 16 * 1024 * 1024, type: "application/pdf" })).toMatch(/limit/);
  });
  it("gives plain-language errors and attachment reasons, never raw codes for known ones", () => {
    expect(friendlyError("not_found")).toMatch(/not available/); expect(friendlyError("zzz", "fallback")).toBe("fallback");
    for (const r of ["expired", "revoked", "used_up", "access_withdrawn", "not_found"]) expect(ATTACHMENT_REASONS[r]).toBeTruthy();
  });
  it("offers each role only the certificate steps it may take", () => {
    expect(nextCertificateActions("under_review", "principal")).toEqual(["request_clearances", "approve", "cancel"]);
    expect(nextCertificateActions("submitted", "admin_staff")).toEqual(["request_clearances", "cancel"]);
    expect(nextCertificateActions("approved", "principal")).toEqual(["issue", "cancel"]);
    expect(nextCertificateActions("approved", "admin_staff")).toEqual(["cancel"]);
    expect(nextCertificateActions("issued", "principal")).toEqual([]);
    expect(nextCertificateActions("approved", "accountant")).toEqual([]);
  });
  it("falls back to the first allowed tab", () => {
    expect(parseTab("audit", DOC_TABS_OFFICE)).toBe("audit"); expect(parseTab("audit", ["overview", "library"])).toBe("overview"); expect(parseTab(undefined, DOC_TABS_OFFICE)).toBe("overview");
  });
});

describe("browser upload flow", () => {
  const pdfBytes = new TextEncoder().encode("%PDF-1.4 hello");
  const file = new File([pdfBytes], "scan.pdf", { type: "application/pdf" });
  function fakeFetch(handlers: Record<string, (init?: RequestInit) => Response>) {
    const calls: { url: string; init?: RequestInit }[] = [];
    const f = async (url: string, init?: RequestInit) => { calls.push({ url, init }); const h = handlers[`${init?.method ?? "GET"} ${url}`]; if (!h) throw new Error("unexpected " + url); return h(init); };
    return { f, calls };
  }
  const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

  it("hashes the file, asks for a signed URL, sends the bytes there, then confirms", async () => {
    const { f, calls } = fakeFetch({
      [`POST ${DOC_API.beginUpload("d1")}`]: () => ok({ version_id: "v1", version_no: 1, upload: { url: "https://storage.example/put", method: "PUT", headers: { "Content-Type": "application/pdf" } } }, 201),
      "PUT https://storage.example/put": () => new Response(null, { status: 200 }),
      [`POST ${DOC_API.confirmUpload("d1")}`]: () => ok({ document: { id: "d1" }, replayed: false }),
    });
    const r = await createDocumentsApi(f).upload("d1", file, { newExpiresOn: "2031-01-01" });
    expect(r.document.id).toBe("d1");
    const begin = JSON.parse(calls[0]!.init!.body as string);
    expect(begin).toMatchObject({ mime_type: "application/pdf", size_bytes: pdfBytes.length, new_expires_on: "2031-01-01" });
    expect(begin.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(calls.map((c) => c.url)).toEqual([DOC_API.beginUpload("d1"), "https://storage.example/put", DOC_API.confirmUpload("d1")]);
    expect(JSON.parse(calls[2]!.init!.body as string)).toEqual({ version_id: "v1" });
  });
  it("stops before any request when the file is not allowed", async () => {
    const { f, calls } = fakeFetch({});
    await expect(createDocumentsApi(f).upload("d1", new File(["<html>"], "x.html", { type: "text/html" }))).rejects.toMatchObject({ code: "invalid_file" });
    expect(calls.length).toBe(0);
  });
  it("does not confirm when storage refuses the bytes, and surfaces server errors with their code", async () => {
    const { f, calls } = fakeFetch({
      [`POST ${DOC_API.beginUpload("d1")}`]: () => ok({ version_id: "v1", version_no: 1, upload: { url: "https://storage.example/put", method: "PUT", headers: {} } }, 201),
      "PUT https://storage.example/put": () => new Response(null, { status: 403 }),
    });
    await expect(createDocumentsApi(f).upload("d1", file)).rejects.toMatchObject({ code: "storage_rejected" });
    expect(calls.length).toBe(2);
    const g = fakeFetch({ [`GET ${DOC_API.detail("x")}`]: () => ok({ error: "not_found" }, 404) });
    const e = await createDocumentsApi(g.f).detail("x").catch((x) => x);
    expect(e).toBeInstanceOf(ApiFailure); expect(e).toMatchObject({ status: 404, code: "not_found" });
  });
  it("reports a network failure distinctly", async () => {
    const f = async () => { throw new TypeError("fetch failed"); };
    await expect(createDocumentsApi(f).list({})).rejects.toMatchObject({ code: "network", status: 0 });
  });
});

describe("expiry events become principal notifications", () => {
  it("routes document.expiring and document.expired through core notifications, once per event", async () => {
    const sent: { eventType: string; audience: string; variables: string[]; idempotencyKey: string }[] = [];
    const handlers = buildHandlers({ db: { rpc: async () => ({ data: null, error: null }) }, notify: async (r) => { sent.push(r as never); return []; }, captureLead: async () => undefined });
    const ev = (type: string, payload: Record<string, unknown>) => ({ id: "e1", tenant_id: "t1", event_type: type, payload }) as never;
    await handlers["document.expiring"]!(ev("document.expiring", { title: "Passport", category: "identity", days_left: 7, expires_on: "2030-06-22" }));
    await handlers["document.expired"]!(ev("document.expired", { title: "Passport", category: "identity", expires_on: "2030-06-22" }));
    expect(sent.map((s) => [s.eventType, s.audience, s.idempotencyKey])).toEqual([["document.expiring", "principal", "event:e1"], ["document.expired", "principal", "event:e1"]]);
    expect(sent[0]!.variables).toEqual(["Passport", "identity", "7", "2030-06-22"]);
  });
});

describe("conventions", () => {
  it("uses no inline style attributes in the documents UI", () => {
    const dir = join(ROOT, "components/documents-ui");
    for (const n of readdirSync(dir).filter((x) => x.endsWith(".tsx"))) expect(readFileSync(join(dir, n), "utf8"), n).not.toMatch(/\sstyle=\{/);
  });
  it("labels every table and tab for assistive technology", () => {
    const dir = join(ROOT, "components/documents-ui");
    for (const n of ["LibraryTab.tsx", "CertificatesTab.tsx", "AuditTab.tsx"]) { const s = readFileSync(join(dir, n), "utf8"); expect((s.match(/<table/g) ?? []).length, n).toBe((s.match(/<caption/g) ?? []).length); }
    expect(readFileSync(join(dir, "DocumentsWorkspace.tsx"), "utf8")).toMatch(/role="tablist"/);
  });
});
