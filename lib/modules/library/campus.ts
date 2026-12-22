import { ApiError } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { getCampusAccess, isSchoolWide } from "@/lib/modules/multicampus/access";
import type { CampusAccess } from "@/lib/modules/multicampus/contract";
import { mapLibraryRpcError } from "./errors";

/**
 * Module 16 x Module 28: the one place the library service asks "which campus may this person create a library record at?".
 *
 * The rule is Module 28's (`campus_access_v1`, `private.campus_allows_user`); this file never re-derives it, and the database enforces it again on
 * every write (guards on books, copies, loans, reservations, acquisitions, licences, stocktakes, disputes and collections). The checks here exist so the
 * caller gets a clear 403 / 409 / 422 first, and so a person who works at several campuses is asked which one.
 *  - school-wide people may create anywhere (or leave the campus empty: a school-level collection);
 *  - campus-scoped people create at their own campuses only, never at school level;
 *  - a suspended campus can be read but not written to.
 */
export type Viewer = { tenantId: string; userId: string };
export type LibraryCampusKind = "school" | "book" | "copy" | "loan" | "reservation" | "acquisition" | "acquisition_item" | "license" | "discrepancy" | "dispute" | "collection";

export interface CampusChoice { id: string; code: string; name: string; status: string; is_primary: boolean }
export interface CampusChoices { mode: CampusAccess["mode"]; items: CampusChoice[]; default_campus_id: string | null }

export function createLibraryCampusGate(db: Rpc) {
  const access = (v: Viewer): Promise<CampusAccess> => getCampusAccess(db, v.tenantId, v.userId);

  /** Refuses (404 when the record does not exist, 403 when it belongs to a campus the person may not act on, 409 when that campus is suspended). */
  async function assert(v: Viewer, kind: LibraryCampusKind, id: string | null | undefined, write = false): Promise<void> {
    if (kind !== "school" && !id) throw new ApiError(404, "not_found");
    const { data, error } = await db.rpc("library_campus_authorize_v1", { p_tenant: v.tenantId, p_actor: v.userId, p_kind: kind, p_id: id ?? null, p_write: write });
    if (error) throw mapLibraryRpcError(error);
    const r = data as { found: boolean; allowed: boolean; reason: string | null };
    if (!r.found) throw new ApiError(404, "not_found");
    if (!r.allowed) throw r.reason === "campus_suspended" ? new ApiError(409, "campus_suspended") : new ApiError(403, "forbidden");
  }

  /** Reads of one record: a record the person may not see is reported as missing, so its existence is not confirmed. */
  async function assertRead(v: Viewer, kind: LibraryCampusKind, id: string): Promise<void> {
    try { await assert(v, kind, id, false); } catch (e) { if (e instanceof ApiError && e.status === 403) throw new ApiError(404, "not_found"); throw e; }
  }

  /** The campus a new record is created at: the only one a single-campus person has, the one a multi-campus person chose, or none for school-wide people. */
  async function chooseCampus(v: Viewer, requested: string | null | undefined): Promise<string | null> {
    const acc = await access(v);
    if (requested) {
      if (acc.mode === "school_wide") return requested;   // the database still checks that the campus belongs to this school and is open
      if (acc.mode !== "scoped" || !acc.campus_ids.includes(requested)) throw new ApiError(403, "forbidden");
      if (acc.suspended_ids.includes(requested)) throw new ApiError(409, "campus_suspended");
      return requested;
    }
    if (acc.mode === "school_wide") return null;
    if (acc.mode === "scoped" && acc.campus_ids.length === 1) return acc.campus_ids[0]!;
    if (acc.mode === "scoped") throw new ApiError(422, "campus_required", "choose the campus this is for");
    throw new ApiError(403, "forbidden");
  }

  async function isWide(v: Viewer): Promise<boolean> { return isSchoolWide(await access(v)); }

  /** For the campus picker: which campuses the person may create library records at, and the one to preselect (their only campus). */
  async function choices(v: Viewer): Promise<CampusChoices> {
    const acc = await access(v);
    let items: CampusChoice[] = [];
    if (acc.mode === "school_wide" || acc.mode === "scoped") {
      const { data, error } = await db.rpc("library_campus_choices_v1", { p_tenant: v.tenantId, p_actor: v.userId });
      if (error) throw mapLibraryRpcError(error);
      items = (data ?? []) as CampusChoice[];
    }
    return { mode: acc.mode, items, default_campus_id: acc.mode === "scoped" && acc.campus_ids.length === 1 ? acc.campus_ids[0]! : null };
  }

  return { access, assert, assertRead, chooseCampus, isWide, choices };
}
export type LibraryCampusGate = ReturnType<typeof createLibraryCampusGate>;
