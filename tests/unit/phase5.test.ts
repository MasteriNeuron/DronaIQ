import { describe, expect, it } from "vitest";
import { authenticateRequest, credentialEntityId, deriveCredential, resolveEntityId, signBody, verifyCredential } from "@/lib/security/integrationKeys";
import { parseAdmsQuery, parseAttlog, handshakeResponse, ACCEPTED_TABLES } from "@/modules/attendance-adms/protocol";
import { aggregateBatch, GpsBatch, GOVERNOR_LIMIT_KMPH } from "@/modules/transport/gps";
import { composeDigest, type PulseSnapshot } from "@/modules/principal-pulse/digest";
import { buildLedgerLookupXml, buildLedgerXml, buildVoucherXml, paiseToAmount, parseImportResponse, parseLedgerCollection, tallyDate, xmlEscape } from "../../packages/tally-connector/lib.mjs";

const MASTER = "m".repeat(40);
const T1 = "00000000-0000-4000-8000-0000000000a1", T2 = "00000000-0000-4000-8000-0000000000b1";
const D1 = "30000000-0000-4000-8000-000000000001";
const hdr = (o: Record<string, string> = {}) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });

describe("derived integration credentials", () => {
  const tok = deriveCredential(MASTER, "adms", T1, D1, 1);
  it("round-trips and is bound to scope, school, entity and key version", () => {
    expect(tok).toMatch(/^dq1\.[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
    expect(verifyCredential(MASTER, "adms", tok, T1, D1, 1)).toBe(true);
    expect(verifyCredential(MASTER, "gps", tok, T1, D1, 1)).toBe(false);   // other kind of integration
    expect(verifyCredential(MASTER, "adms", tok, T2, D1, 1)).toBe(false);  // other school
    expect(verifyCredential(MASTER, "adms", tok, T1, D1, 2)).toBe(false);  // rotated
    expect(verifyCredential(MASTER, "adms", tok, T1, "30000000-0000-4000-8000-000000000002", 1)).toBe(false);
    expect(verifyCredential("x".repeat(40), "adms", tok, T1, D1, 1)).toBe(false);
  });
  it("fails closed without a strong master secret and on malformed tokens", () => {
    expect(() => deriveCredential(undefined, "adms", T1, D1, 1)).toThrow();
    expect(() => deriveCredential("short", "adms", T1, D1, 1)).toThrow();
    expect(verifyCredential(undefined, "adms", tok, T1, D1, 1)).toBe(false);
    expect(verifyCredential(MASTER, "adms", null, T1, D1, 1)).toBe(false);
    expect(verifyCredential(MASTER, "adms", tok.slice(0, -1), T1, D1, 1)).toBe(false);
    expect(credentialEntityId("garbage")).toBeNull();
    expect(credentialEntityId(tok)).toBe(D1);
    expect(resolveEntityId(D1.toUpperCase(), null)).toBe(D1);
    expect(resolveEntityId("not-a-uuid", tok)).toBe(D1);
  });
  it("accepts a bearer/query token OR a fresh timestamped signature, never a stale or tampered one", () => {
    const base = { master: MASTER, scope: "adms" as const, tenantId: T1, entityId: D1, keyVersion: 1, rawBody: "body" };
    expect(authenticateRequest({ ...base, headers: hdr({ authorization: `Bearer ${tok}` }) })).toBe(true);
    expect(authenticateRequest({ ...base, headers: hdr(), url: new URL(`https://x.test/p?token=${tok}`) })).toBe(true);
    expect(authenticateRequest({ ...base, headers: hdr() })).toBe(false);
    const now = 1_800_000_000_000, ts = String(Math.floor(now / 1000));
    const sig = signBody(tok, ts, "body");
    expect(authenticateRequest({ ...base, nowMs: now, headers: hdr({ "x-dronaiq-timestamp": ts, "x-dronaiq-signature": sig }) })).toBe(true);
    expect(authenticateRequest({ ...base, rawBody: "bodY", nowMs: now, headers: hdr({ "x-dronaiq-timestamp": ts, "x-dronaiq-signature": sig }) })).toBe(false);
    expect(authenticateRequest({ ...base, nowMs: now + 10 * 60_000, headers: hdr({ "x-dronaiq-timestamp": ts, "x-dronaiq-signature": sig }) })).toBe(false);
    expect(authenticateRequest({ ...base, nowMs: now, headers: hdr({ "x-dronaiq-timestamp": ts, "x-dronaiq-signature": "0".repeat(64) }) })).toBe(false);
  });
});

describe("ADMS protocol", () => {
  it("parses the device query string safely", () => {
    const q = parseAdmsQuery(new URL("https://x.test/cdata?SN=ABCD123456&table=attlog&Stamp=99&pushver=2.4.1&options=all"));
    expect(q).toMatchObject({ serial: "ABCD123456", table: "ATTLOG", stamp: 99, pushVer: "2.4.1" });
    expect(parseAdmsQuery(new URL("https://x.test/cdata?SN=../etc/passwd")).serial).toBeNull();
    expect(parseAdmsQuery(new URL("https://x.test/cdata?SN=ABCD1234&Stamp=abc")).stamp).toBeNull();
  });
  it("the handshake tells the device to push attendance logs ONLY (no fingerprints, faces or user records)", () => {
    const r = handshakeResponse("ABCD123456", 42);
    expect(r).toContain("GET OPTION FROM: ABCD123456");
    expect(r).toContain("ATTLOGStamp=42");
    expect(r).toContain("TransFlag=TransData AttLog\n");
    expect(r).not.toMatch(/EnrollFP|ChgFP|UserPic|EnrollUser/);
    expect([...ACCEPTED_TABLES]).toEqual(["ATTLOG"]);
  });
  it("parses tab-separated ATTLOG lines into IST-offset timestamps, rejecting junk", () => {
    const body = ["101\t2026-11-28 09:15:02\t0\t1\t0\t0\t0", "102\t2026-11-28 15:30:00\t1\t15", "bad line", "103\t2026-13-45 99:00:00\t0\t1", "\t2026-11-28 09:00:00\t0\t1", "'; drop--\t2026-11-28 09:00:00\t0\t1", ""].join("\r\n");
    const r = parseAttlog(body);
    expect(r.punches).toEqual([
      { pin: "101", ts: "2026-11-28T09:15:02+05:30", status: 0, verify: 1 },
      { pin: "102", ts: "2026-11-28T15:30:00+05:30", status: 1, verify: 15 },
    ]);
    expect(r.rejected).toBe(4);
  });
  it("caps one push at 1000 lines", () => {
    const body = Array.from({ length: 1200 }, (_, i) => `${i + 1}\t2026-11-28 09:00:00\t0\t1`).join("\n");
    const r = parseAttlog(body);
    expect(r.punches).toHaveLength(1000);
    expect(r.rejected).toBe(200);
  });
});

describe("GPS partner batches", () => {
  const ev = (ts: string, speed: number, cctv?: boolean) => ({ ts, speed_kmph: speed, ...(cctv === undefined ? {} : { cctv_ok: cctv }) });
  it("aggregates per IST day, flags >40 km/h, and drops coordinates at the edge", () => {
    const parsed = GpsBatch.parse({ batch_id: "batch-0001", vehicle: "RJ14PA1234", events: [
      { ...ev("2026-11-28T00:30:00+05:30", 30, true), lat: 26.9, lng: 75.8 }, ev("2026-11-28T08:00:00+05:30", 41.5, false), ev("2026-11-29T00:10:00+05:30", 20),
    ] });
    expect(JSON.stringify(parsed)).not.toMatch(/lat|lng/);
    const days = aggregateBatch(parsed);
    expect(days.map((d) => d.day)).toEqual(["2026-11-28", "2026-11-29"]);
    expect(days[0]).toMatchObject({ gps: 2, cctv: 2, cctvOk: 1, overspeed: 1, maxSpeed: 41.5 });
    expect(days[1]).toMatchObject({ gps: 1, cctv: 0, overspeed: 0 });
    expect(GOVERNOR_LIMIT_KMPH).toBe(40);
  });
  it("a UTC-late event belongs to the next IST day", () => {
    const days = aggregateBatch(GpsBatch.parse({ batch_id: "batch-0002", vehicle: "RJ14PA1234", events: [ev("2026-11-28T19:00:00Z", 10)] }));
    expect(days[0]!.day).toBe("2026-11-29");
  });
  it("rejects malformed batches", () => {
    expect(GpsBatch.safeParse({ batch_id: "x", vehicle: "RJ14PA1234", events: [ev("2026-11-28T08:00:00+05:30", 10)] }).success).toBe(false);
    expect(GpsBatch.safeParse({ batch_id: "batch-0003", vehicle: "RJ14PA1234", events: [] }).success).toBe(false);
    expect(GpsBatch.safeParse({ batch_id: "batch-0003", vehicle: "RJ14PA1234", events: [ev("yesterday", 10)] }).success).toBe(false);
    expect(GpsBatch.safeParse({ batch_id: "batch-0003", vehicle: "RJ14PA1234", events: [ev("2026-11-28T08:00:00+05:30", -5)] }).success).toBe(false);
  });
});

describe("Tally XML (the exact bytes the agent sends)", () => {
  const item = {
    id: "i1", kind: "receipt_voucher", guid: "g1",
    payload: { voucher_guid: "11111111-1111-4111-8111-111111111111", voucher_number: "DIQ-ABC12345", date: "2026-11-28", amount_paise: 150050, narration: "Fee receipt A & B <x>" },
    party: { guid: "p-guid", name: "Aarav Sharma (A001)" }, account: { guid: "a-guid", name: "Fee Receipts - Upi Qr" },
  };
  it("money is integer-exact and dates are Tally-formatted", () => {
    expect(paiseToAmount(150050)).toBe("1500.50");
    expect(paiseToAmount(5)).toBe("0.05");
    expect(() => paiseToAmount(0)).toThrow();
    expect(() => paiseToAmount(1.5)).toThrow();
    expect(tallyDate("2026-11-28")).toBe("20261128");
    expect(() => tallyDate("28/11/2026")).toThrow();
  });
  it("escapes everything that came from data", () => {
    expect(xmlEscape(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&apos;");
    const xml = buildVoucherXml(item, "School & Trust");
    expect(xml).toContain("<SVCURRENTCOMPANY>School &amp; Trust</SVCURRENTCOMPANY>");
    expect(xml).toContain("Fee receipt A &amp; B &lt;x&gt;");
    expect(xml).not.toContain("<x>");
  });
  it("a receipt credits the student and debits the receipt account with the voucher GUID as identity", () => {
    const xml = buildVoucherXml(item, "");
    expect(xml).toContain(`REMOTEID="11111111-1111-4111-8111-111111111111"`);
    expect(xml).toContain("<GUID>11111111-1111-4111-8111-111111111111</GUID>");
    expect(xml).toMatch(/<LEDGERNAME>Aarav Sharma \(A001\)<\/LEDGERNAME><ISDEEMEDPOSITIVE>No<\/ISDEEMEDPOSITIVE><AMOUNT>1500\.50</);
    expect(xml).toMatch(/<LEDGERNAME>Fee Receipts - Upi Qr<\/LEDGERNAME><ISDEEMEDPOSITIVE>Yes<\/ISDEEMEDPOSITIVE><AMOUNT>-1500\.50</);
  });
  it("a ledger renamed inside Tally is followed by GUID, so the voucher uses Tally's CURRENT name", () => {
    const xml = buildVoucherXml(item, "", { "p-guid": "Aarav S. Sharma (Class 10)" });
    expect(xml).toContain("<LEDGERNAME>Aarav S. Sharma (Class 10)</LEDGERNAME>");
    expect(xml).not.toContain("<LEDGERNAME>Aarav Sharma (A001)</LEDGERNAME>");
    expect(() => buildVoucherXml({ ...item, party: null }, "")).toThrow();
  });
  it("ledger master carries the GUID; an alter targets the name Tally shows now", () => {
    const create = buildLedgerXml({ id: "l", kind: "ledger", guid: "lg", payload: { action: "create", guid: "lg", name: "Aarav Sharma (A001)", parent: "Sundry Debtors" } }, "");
    expect(create).toContain('ACTION="Create"');
    expect(create).toContain("<GUID>lg</GUID>");
    expect(create).toContain("<PARENT>Sundry Debtors</PARENT>");
    const alter = buildLedgerXml({ id: "l", kind: "ledger", guid: "lg", payload: { action: "alter", guid: "lg", name: "New Name", parent: "Sundry Debtors" } }, "", "Name In Tally");
    expect(alter).toContain('<LEDGER NAME="Name In Tally" ACTION="Alter">');
    expect(alter).toContain("<NAME>New Name</NAME>");
  });
  it("reads Tally's ledger collection and its import answers", () => {
    expect(buildLedgerLookupXml("")).toContain("<FETCH>Name, GUID</FETCH>");
    const col = `<ENVELOPE><LEDGER NAME="Aarav &amp; Co"><GUID>ABC-1</GUID></LEDGER><LEDGER NAME="Cash"><GUID>abc-2</GUID></LEDGER></ENVELOPE>`;
    expect(parseLedgerCollection(col)).toEqual({ "abc-1": "Aarav & Co", "abc-2": "Cash" });
    expect(parseImportResponse("<RESPONSE><CREATED>1</CREATED><ERRORS>0</ERRORS></RESPONSE>")).toMatchObject({ ok: true });
    expect(parseImportResponse("<RESPONSE><CREATED>0</CREATED><ERRORS>1</ERRORS><LINEERROR>Voucher already exists</LINEERROR></RESPONSE>")).toMatchObject({ ok: true });
    expect(parseImportResponse("<RESPONSE><CREATED>0</CREATED><ERRORS>1</ERRORS><LINEERROR>Ledger 'X' does not exist!</LINEERROR></RESPONSE>")).toMatchObject({ ok: false });
    expect(parseImportResponse("<RESPONSE><IGNORED>1</IGNORED></RESPONSE>")).toMatchObject({ ok: false });
  });
});

describe("Principal Pulse transport line", () => {
  const snap: PulseSnapshot = { as_of: "x", fees: { collected_paise: 0, target_paise: null, aging: {} }, attendance: { anomalies: 0 }, documents: { expired: 0, expiring: 0, next: null, open_breaches: 0 }, admissions: { funnel: {}, new_today: 0 } };
  it("mentions non-compliant buses only when there are some", () => {
    expect(composeDigest(snap, { total: 6, noncompliant: 0 })[3]).toMatch(/all documents current/);
    expect(composeDigest(snap, { total: 6, noncompliant: 2 })[3]).toMatch(/2 of 6 school buses not fully compliant/);
    expect(composeDigest(snap, { total: 1, noncompliant: 1 })[3]).toMatch(/1 of 1 school bus not fully compliant/);
    expect(composeDigest(snap, null)).toHaveLength(5);
  });
});
