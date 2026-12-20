import { ApiError } from "@/lib/api/errors";
import { call, type Rpc } from "@/lib/db/rpc";
import { getCampusAccess, isSchoolWide } from "@/lib/modules/multicampus/access";
import type { CampusAccess } from "@/lib/modules/multicampus/contract";

/**
 * Module 17 x Module 28: the one place the inventory, procurement and asset services ask "may this person see or act on this record's campus?".
 *
 * The rule is Module 28's (`campus_access_v1`, `private.campus_allows_user`); this file never re-derives it. The answer is read from the database
 * on every call: a scope that was just revoked, or a campus that was just suspended, stops working on the next request.
 *
 *  - school-wide people see and act on everything (including records with no campus);
 *  - campus-scoped people see and act on records of their own campuses only, never on records with no campus;
 *  - a suspended campus can be read, not written;
 *  - the database refuses a wrong-campus write on its own (guards on every table that has a person on it); the checks here exist so the caller
 *    gets a clear 403/404/422 first, and so lists, totals and exports are filtered, which a trigger cannot do.
 */
export type Viewer = { tenantId: string; userId: string };

export type CampusKind =
  | "school" | "location" | "indent" | "purchase_order" | "asset" | "transaction" | "transfer" | "adjustment" | "audit"
  | "grn" | "grn_line" | "invoice" | "quotation" | "exception" | "custody" | "maintenance" | "document_link";

type Row = Record<string, unknown>;
const PAGE = 200;
const MAX_SCAN = 5_000;

export function createCampusGate(db: Rpc) {
  const access = (v: Viewer): Promise<CampusAccess> => getCampusAccess(db, v.tenantId, v.userId);

  /** `null` = school-wide, no restriction; otherwise the ids of this kind the person may see. */
  async function visible(v: Viewer, kind: CampusKind, a?: CampusAccess): Promise<Set<string> | null> {
    const acc = a ?? await access(v);
    if (isSchoolWide(acc)) return null;
    if (acc.mode !== "scoped") return new Set();
    return new Set(await call<string[]>(db, "m17_campus_visible_ids_v1", { p_tenant: v.tenantId, p_actor: v.userId, p_kind: kind }));
  }

  /** Refuses (404 when the record does not exist, 403 when it belongs to a campus the person may not act on, 409 when that campus is suspended). */
  async function assert(v: Viewer, kind: CampusKind, id: string | null | undefined, write = false): Promise<void> {
    if (kind !== "school" && !id) throw new ApiError(404, "not_found");
    const r = await call<{ found: boolean; allowed: boolean; reason: string | null }>(db, "m17_campus_authorize_v1", {
      p_tenant: v.tenantId, p_actor: v.userId, p_kind: kind, p_id: id ?? null, p_write: write,
    });
    if (!r.found) throw new ApiError(404, "not_found");
    if (!r.allowed) throw r.reason === "campus_suspended" ? new ApiError(409, "campus_suspended") : new ApiError(403, "forbidden");
  }

  /** Reads of one record: a record the person may not see is reported as missing, so its existence is not confirmed. */
  async function assertRead(v: Viewer, kind: CampusKind, id: string): Promise<void> {
    try { await assert(v, kind, id, false); } catch (e) { if (e instanceof ApiError && e.status === 403) throw new ApiError(404, "not_found"); throw e; }
  }

  async function filter<T extends Row>(v: Viewer, kind: CampusKind, rows: T[], idKey = "id"): Promise<T[]> {
    const ok = await visible(v, kind);
    return ok === null ? rows : rows.filter((r) => typeof r[idKey] === "string" && ok.has(r[idKey] as string));
  }

  /**
   * One page of a list that the database paginates without knowing the person's campuses. School-wide people get the database's own page.
   * Others get the same list with the other campuses' rows removed, then paged: it scans at most MAX_SCAN rows, so `truncated` says when that was hit.
   */
  async function page<T extends Row>(
    v: Viewer, kind: CampusKind, fetchPage: (limit: number, offset: number) => Promise<T[]>, want: { limit: number; offset: number }, idKey = "id",
  ): Promise<{ items: T[]; total: number | null; truncated: boolean }> {
    const ok = await visible(v, kind);
    if (ok === null) return { items: await fetchPage(want.limit, want.offset), total: null, truncated: false };
    const kept: T[] = [];
    let scanned = 0, truncated = false;
    for (;;) {
      const chunk = await fetchPage(PAGE, scanned);
      for (const r of chunk) if (typeof r[idKey] === "string" && ok.has(r[idKey] as string)) kept.push(r);
      scanned += chunk.length;
      if (chunk.length < PAGE) break;
      if (scanned >= MAX_SCAN) { truncated = true; break; }
    }
    return { items: kept.slice(want.offset, want.offset + want.limit), total: kept.length, truncated };
  }

  /**
   * The campus a new record is created at. A person who works at exactly one campus gets it by default; a person who works at several must say which
   * (422 campus_required); school-wide people may leave it empty. A campus the person may not act on is refused here and, again, by the database.
   */
  async function chooseCampus(v: Viewer, requested: string | null | undefined): Promise<string | null> {
    const acc = await access(v);
    if (requested) {
      if (acc.mode === "school_wide") return requested;   // the database still checks the campus belongs to this school and is open
      if (acc.mode !== "scoped" || !acc.campus_ids.includes(requested)) throw new ApiError(403, "forbidden");
      if (acc.suspended_ids.includes(requested)) throw new ApiError(409, "campus_suspended");
      return requested;
    }
    if (acc.mode === "school_wide") return null;
    if (acc.mode === "scoped" && acc.campus_ids.length === 1) return acc.campus_ids[0]!;
    if (acc.mode === "scoped") throw new ApiError(422, "campus_required", "choose the campus this is for");
    throw new ApiError(403, "forbidden");
  }

  /** True for people who see every campus. Cheap guard for the few school-level actions (catalogue-wide settings, stock audits). */
  async function isWide(v: Viewer): Promise<boolean> { return isSchoolWide(await access(v)); }

  /** For the campus picker: which campuses the person may create things at, whether that is every campus, and the one to preselect (their only campus). */
  async function choices(v: Viewer): Promise<{ mode: CampusAccess["mode"]; items: { id: string; code: string; name: string; status: string; is_primary: boolean }[]; default_campus_id: string | null }> {
    const acc = await access(v);
    const items = acc.mode === "school_wide" || acc.mode === "scoped"
      ? await call<{ id: string; code: string; name: string; status: string; is_primary: boolean }[]>(db, "m17_campus_choices_v1", { p_tenant: v.tenantId, p_actor: v.userId }) : [];
    return { mode: acc.mode, items, default_campus_id: acc.mode === "scoped" && acc.campus_ids.length === 1 ? acc.campus_ids[0]! : null };
  }

  return { access, visible, assert, assertRead, filter, page, chooseCampus, isWide, choices };
}
export type CampusGate = ReturnType<typeof createCampusGate>;
