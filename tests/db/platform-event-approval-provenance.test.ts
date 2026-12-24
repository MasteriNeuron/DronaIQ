import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { applyMigration, createDb, denied, migrationFiles } from "./harness";

/** M24 legacy events must never carry an approver or an approval time that nobody gave (20261231000400). Synthetic data only. */
const M24 = "20261219000047";
const FIX = "20261231000400_platform_event_approval_provenance.sql";
const T = "00000000-0000-4000-8000-000000000041";
const CREATOR = "10000000-0000-4000-8000-000000000041", PRINCIPAL = "10000000-0000-4000-8000-000000000042";
const SESSION = "40000000-0000-4000-8000-000000000041";
const WITH_CREATOR = "70000000-0000-4000-8000-000000000001", NO_CREATOR = "70000000-0000-4000-8000-000000000002", GENUINE = "70000000-0000-4000-8000-000000000003";
let db: PGlite;
const event = async (id: string) => (await db.query<{ approval_status: string; approval_basis: string | null; approved_by: string | null; approved_at: Date | null }>(
  "select approval_status, approval_basis, approved_by, approved_at from public.school_events where id = $1", [id])).rows[0]!;
const legacyRow = (id: string, createdBy: string | null) => `insert into public.school_events (id, tenant_id, academic_session_id, title, event_type, starts_on, ends_on, created_by)
  values ('${id}', '${T}', '${SESSION}', 'Synthetic event', 'sports_day', '2026-09-01', '2026-09-01', ${createdBy ? `'${createdBy}'` : "null"});`;

beforeAll(async () => {
  db = await createDb({ before: M24 });
  await db.exec(`insert into auth.users (id) values ('${CREATOR}'), ('${PRINCIPAL}');
    insert into public.tenants (id, slug, board, name) values ('${T}', 'provenance-school', 'CBSE', 'Synthetic School');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${T}', '${PRINCIPAL}', 'principal', 'active');
    insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values ('${SESSION}', '${T}', '2026-27', '2026-04-01', '2027-03-31', true, 'active');
    ${legacyRow(WITH_CREATOR, CREATOR)} ${legacyRow(NO_CREATOR, null)}`);
  const rest = migrationFiles().filter((n) => n >= M24);
  for (const f of rest.filter((n) => n < FIX)) await applyMigration(db, f);
  // A genuine approval made after approvals existed, recorded the way the approval RPC records it.
  await db.exec(`${legacyRow(GENUINE, CREATOR).replace("created_by)", "created_by, approval_status)").replace(`'${CREATOR}');`, `'${CREATOR}', 'pending');`)}
    update public.school_events set approval_status = 'approved', approved_by = '${PRINCIPAL}', approved_at = '2026-08-15T10:00:00Z' where id = '${GENUINE}';
    insert into public.event_approvals (tenant_id, event_id, decision, actor_id, actor_role) values ('${T}', '${GENUINE}', 'approved', '${PRINCIPAL}', 'principal');`);
  // What the unfixed backfill left behind: an approver nobody is, and the creator recorded as approver.
  const before = async (id: string) => (await db.query<{ approved_by: string }>("select approved_by from public.school_events where id = $1", [id])).rows[0]!.approved_by;
  expect(await before(NO_CREATOR)).not.toBeNull();
  expect(await before(WITH_CREATOR)).toBe(CREATOR);
  for (const f of rest.filter((n) => n >= FIX)) await applyMigration(db, f);
});
afterAll(async () => { await db?.close(); });

describe("M24 approval provenance", () => {
  it("marks legacy events unverified and removes the invented approver and time, with or without a creator", async () => {
    for (const id of [WITH_CREATOR, NO_CREATOR]) {
      expect(await event(id)).toEqual({ approval_status: "approved", approval_basis: "legacy_unverified", approved_by: null, approved_at: null });
    }
  });

  it("keeps a genuine approval exactly as recorded", async () => {
    const e = await event(GENUINE);
    expect(e).toMatchObject({ approval_status: "approved", approval_basis: "recorded", approved_by: PRINCIPAL });
    expect(new Date(e.approved_at!).toISOString()).toBe("2026-08-15T10:00:00.000Z");
  });

  it("refuses a new unverified approval, or an approval without a person and a time", async () => {
    const insert = (cols: string, vals: string) => db.exec(`insert into public.school_events (tenant_id, academic_session_id, title, event_type, starts_on, ends_on, ${cols}) values ('${T}', '${SESSION}', 'x', 'sports_day', '2026-09-02', '2026-09-02', ${vals})`);
    expect(await denied(insert("approval_status, approval_basis", "'approved', 'legacy_unverified'"))).toBe("23514");
    expect(await denied(insert("approval_status", "'approved'"))).toBe("23514");
    expect(await denied(db.exec(`update public.school_events set approval_basis = 'legacy_unverified', approved_by = null, approved_at = null where id = '${GENUINE}'`))).toBe("23514");
  });

  it("an unverified event can be edited, and sent back for approval it loses the legacy mark", async () => {
    await db.exec(`update public.school_events set title = 'Renamed' where id = '${WITH_CREATOR}'`);
    expect((await event(WITH_CREATOR)).approval_basis).toBe("legacy_unverified");
    await db.exec(`update public.school_events set approval_status = 'pending' where id = '${NO_CREATOR}'`);
    expect(await event(NO_CREATOR)).toMatchObject({ approval_status: "pending", approval_basis: null });
    await db.exec(`update public.school_events set approval_status = 'approved', approved_by = '${PRINCIPAL}', approved_at = now() where id = '${NO_CREATOR}'`);
    expect((await event(NO_CREATOR)).approval_basis).toBe("recorded");
  });
});
