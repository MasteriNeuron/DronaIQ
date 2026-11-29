import { call, type Rpc } from "@/lib/db/rpc";
import type { Paged } from "../common";
import { ACADEMIC_KINDS, seedInput, type AcademicKind } from "./schemas";

export interface Actor { tenantId: string; userId: string }

/** Indian academic years run April to March. */
export function defaultSessionWindow(now = new Date()): { name: string; starts_on: string; ends_on: string } {
  const y = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return { name: `${y}-${String((y + 1) % 100).padStart(2, "0")}`, starts_on: `${y}-04-01`, ends_on: `${y + 1}-03-31` };
}

export function createAcademicsService(db: Rpc) {
  return {
    async create(a: Actor, kind: AcademicKind, input: unknown) {
      const data = ACADEMIC_KINDS[kind].create.parse(input);
      return call<Record<string, unknown>>(db, "academics_upsert", { p_tenant_id: a.tenantId, p_actor: a.userId, p_kind: kind, p_data: data });
    },
    async update(a: Actor, kind: AcademicKind, id: string, input: unknown) {
      const data = ACADEMIC_KINDS[kind].patch.parse(input);
      return call<Record<string, unknown>>(db, "academics_upsert", { p_tenant_id: a.tenantId, p_actor: a.userId, p_kind: kind, p_data: { ...data, id } });
    },
    async remove(a: Actor, kind: AcademicKind, id: string) {
      return call<boolean>(db, "academics_delete", { p_tenant_id: a.tenantId, p_actor: a.userId, p_kind: kind, p_id: id });
    },
    async list(tenantId: string, kind: AcademicKind, filters: Record<string, unknown> = {}, page = { limit: 50, offset: 0 }) {
      const clean = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined));
      return call<Paged<Record<string, unknown>>>(db, "academics_list", { p_tenant_id: tenantId, p_kind: kind, p_filters: clean, p_limit: page.limit, p_offset: page.offset });
    },
    /** Atomic: the previous active session is archived and this one activated in one transaction. */
    async activateSession(a: Actor, sessionId: string) {
      return call<Record<string, unknown>>(db, "academics_activate_session", { p_tenant_id: a.tenantId, p_actor: a.userId, p_session_id: sessionId });
    },
    /** Nursery to Class 12, sections A/B, five wings and standard CBSE subjects. Safe to run again. */
    async seedDefaultIndianK12Structure(a: Actor, input: unknown = {}) {
      const o = seedInput.parse(input);
      const d = defaultSessionWindow();
      return call<{ academic_session_id: string; classes_added: number; sections_added: number }>(db, "academics_seed_default_structure", {
        p_tenant_id: a.tenantId, p_actor: a.userId, p_session_name: o.session_name ?? d.name, p_starts_on: o.starts_on ?? d.starts_on, p_ends_on: o.ends_on ?? d.ends_on,
      });
    },
    /** Every row of one kind (pages through the API limit); used by the importer to resolve names to ids. */
    async listAll(tenantId: string, kind: AcademicKind, filters: Record<string, unknown> = {}) {
      const out: Record<string, unknown>[] = [];
      for (let offset = 0; ; offset += 200) {
        const r = await this.list(tenantId, kind, filters, { limit: 200, offset });
        out.push(...r.items);
        if (out.length >= r.total || r.items.length === 0) return out;
      }
    },
  };
}
export type AcademicsService = ReturnType<typeof createAcademicsService>;
