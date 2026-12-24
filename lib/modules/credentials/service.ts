import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import { classifyScan, formatCredentialCode, nextScan, parseCredentialCode, pickScanTime, publicVerifyFields, type CredentialKind, type ScanVerdict } from "./engine";

const SUBJECT_KIND: Record<string, CredentialKind> = { student: "student", staff: "staff", guardian: "guardian", visitor: "visitor", exam_seat: "admit_card" };
const SUBJECT_TABLE: Record<string, string | null> = { student: "students", staff: "staff_profiles", guardian: "guardians", visitor: "gate_visitors", exam_seat: "students" }; // an admit card belongs to the student (one live card per student, reissued each exam term)

export const issueSchema = z.object({
  subject_type: z.enum(["student", "staff", "guardian", "visitor", "exam_seat"]),
  subject_id: z.string().uuid(),
  valid_from: z.string().date().nullable().optional(),
  valid_to: z.string().date().nullable().optional(),
  /** Revoke the current live card first (lost card, new year). Without it a second live card is refused. */
  replace: z.boolean().optional(),
});
export const scanSchema = z.object({
  code: z.string().trim().min(1).max(200),
  source: z.enum(["usb_scanner", "punch_machine", "phone_camera", "gate_app"]),
  device_label: z.string().trim().max(60).nullable().optional(),
  /** When an offline gate saved the scan (ISO). Used only if it is within the last 24 hours and not in the future. */
  client_time: z.string().datetime({ offset: true }).nullable().optional(),
});
export const statusSchema = z.object({ status: z.enum(["revoked", "lost"]) });
export const logoSchema = z.object({ logo_storage_key: z.string().max(200).nullable() });
const photoSchema = z.object({ photo_storage_key: z.string().max(300).refine((k) => !/^(https?:|data:|\/)/i.test(k) && !k.includes(".."), "invalid key").nullable() });
export const rosterSchema = z.object({ kind: z.enum(["student", "staff"]), class_id: z.string().uuid().nullable().optional(), section_id: z.string().uuid().nullable().optional() });
export const bulkIssueSchema = z.object({ subject_type: z.enum(["student", "staff", "exam_seat"]), subject_ids: z.array(z.string().uuid()).min(1).max(500), valid_to: z.string().date().nullable().optional() });

const CRED_COLS = "id, tenant_id, kind, serial, code, subject_type, subject_id, valid_from, valid_to, photo_storage_key, status, issued_by, created_at";

export function createCredentialsService(db: SupabaseClient, opts: { now?: () => Date } = {}) {
  const now = () => (opts.now ?? (() => new Date()))();

  /** Campus boundary (S13): the database says which of these students the caller may see. An out-of-scope card or student answers like a missing one. */
  async function studentsInScope(actor: CampusOpsActor, ids: string[]): Promise<Set<string>> {
    const out = new Set<string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await db.rpc("sis_students_in_scope_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_student_ids: ids.slice(i, i + 200) });
      if (error) throw new ApiError(500, "server_error");
      for (const id of (data ?? []) as string[]) out.add(id);
    }
    return out;
  }
  async function credentialsInScope(actor: CampusOpsActor, ids: string[]): Promise<Set<string>> {
    const out = new Set<string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await db.rpc("credentials_in_scope_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_credential_ids: ids.slice(i, i + 200) });
      if (error) throw new ApiError(500, "server_error");
      for (const id of (data ?? []) as string[]) out.add(id);
    }
    return out;
  }
  /** True when the subject of a card is not student or guardian data, or the caller may see it. */
  async function subjectInScope(actor: CampusOpsActor, subjectType: string, subjectId: string): Promise<boolean> {
    if (subjectType === "student" || subjectType === "exam_seat") return (await studentsInScope(actor, [subjectId])).has(subjectId);
    if (subjectType === "guardian") {
      const { data, error } = await db.rpc("sis_guardian_in_scope_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_guardian_id: subjectId });
      if (error) throw new ApiError(500, "server_error");
      return data === true;
    }
    return true;
  }

  async function describe(tenantId: string, subjectType: string, subjectId: string) {
    if (subjectType === "student") {
      const { data } = await db.from("students").select("full_name, class_label, section, status").eq("tenant_id", tenantId).eq("id", subjectId).maybeSingle();
      if (!data) return null;
      return { name: data.full_name as string, class_label: [data.class_label, data.section].filter(Boolean).join("-") || null, role_label: "Student", photo_key: null as string | null, active: data.status === "active" };
    }
    if (subjectType === "staff") {
      const { data } = await db.from("staff_profiles").select("full_name, designation, status").eq("tenant_id", tenantId).eq("id", subjectId).maybeSingle();
      if (!data) return null;
      return { name: data.full_name as string, class_label: null, role_label: (data.designation as string | null) ?? "Staff", photo_key: null as string | null, active: data.status !== "exited" };
    }
    if (subjectType === "guardian") {
      const { data } = await db.from("guardians").select("full_name").eq("tenant_id", tenantId).eq("id", subjectId).maybeSingle();
      return data ? { name: data.full_name as string, class_label: null, role_label: "Parent / guardian", photo_key: null as string | null, active: true } : null;
    }
    if (subjectType === "visitor") {
      const { data } = await db.from("gate_visitors").select("visitor_name, status").eq("tenant_id", tenantId).eq("id", subjectId).maybeSingle();
      return data ? { name: data.visitor_name as string, class_label: null, role_label: "Visitor", photo_key: null as string | null, active: data.status === "checked_in" } : null;
    }
    const { data } = await db.from("students").select("full_name, class_label, section, status").eq("tenant_id", tenantId).eq("id", subjectId).maybeSingle();
    if (!data) return null;
    return { name: data.full_name as string, class_label: [data.class_label, data.section].filter(Boolean).join("-") || null, role_label: "Exam candidate", photo_key: null as string | null, active: data.status === "active" };
  }

  async function lookup(tenantId: string, code: string) {
    const { data, error } = await db.from("campus_credentials").select(CRED_COLS).eq("tenant_id", tenantId).eq("code", code).maybeSingle();
    if (error) throw new ApiError(500, "server_error");
    return data as { id: string; kind: CredentialKind; serial: number; code: string; subject_type: string; subject_id: string; valid_from: string | null; valid_to: string | null; status: "active" | "revoked" | "lost" | "expired" } | null;
  }

  async function lastScan(tenantId: string, credentialId: string) {
    const { data } = await db.from("credential_scans").select("scanned_at, direction").eq("tenant_id", tenantId).eq("credential_id", credentialId)
      .in("verdict", ["valid"]).order("scanned_at", { ascending: false }).limit(1).maybeSingle();
    return data ? { at: data.scanned_at as string, direction: ((data.direction as "in" | "out" | null) ?? "in") } : null;
  }

  return {
    async issue(actor: CampusOpsActor, input: unknown, ipHash: string | null = null) {
      const v = issueSchema.parse(input);
      const kind = SUBJECT_KIND[v.subject_type]!;
      const table = SUBJECT_TABLE[v.subject_type];
      if (table) {
        const { data } = await db.from(table).select("id").eq("tenant_id", actor.tenantId).eq("id", v.subject_id).maybeSingle();
        if (!data) throw new ApiError(404, "not_found");
      }
      if (!(await subjectInScope(actor, v.subject_type, v.subject_id))) throw new ApiError(404, "not_found");
      const { data: live } = await db.from("campus_credentials").select("id").eq("tenant_id", actor.tenantId)
        .eq("subject_type", v.subject_type).eq("subject_id", v.subject_id).eq("kind", kind).eq("status", "active").maybeSingle();
      if (live && !v.replace) throw new ApiError(409, "card_already_active");
      if (live) await db.from("campus_credentials").update({ status: "revoked", updated_at: now().toISOString() }).eq("tenant_id", actor.tenantId).eq("id", live.id);

      for (let attempt = 0; attempt < 4; attempt++) {
        const { data: top } = await db.from("campus_credentials").select("serial").eq("tenant_id", actor.tenantId).eq("kind", kind).order("serial", { ascending: false }).limit(1).maybeSingle();
        const serial = ((top?.serial as number | undefined) ?? 0) + 1;
        const { data, error } = await db.from("campus_credentials").insert({
          tenant_id: actor.tenantId, kind, serial, code: formatCredentialCode(kind, serial), subject_type: v.subject_type, subject_id: v.subject_id,
          valid_from: v.valid_from ?? null, valid_to: v.valid_to ?? null, issued_by: actor.userId,
        }).select(CRED_COLS).single();
        if (!error) {
          await writeCampusAuditLog(db, { tenantId: actor.tenantId, actorUserId: actor.userId, actorRole: actor.role, action: "credential.issued", resourceType: "campus_credential", resourceId: data.id as string, ipHash, metadata: { kind, subject_type: v.subject_type } });
          return data;
        }
        if (error.code !== "23505") throw new ApiError(500, "server_error");
      }
      throw new ApiError(409, "conflict");
    },

    async setStatus(actor: CampusOpsActor, id: string, input: unknown, ipHash: string | null = null) {
      const v = statusSchema.parse(input);
      if (!(await credentialsInScope(actor, [id])).has(id)) throw new ApiError(404, "not_found");
      const { data, error } = await db.from("campus_credentials").update({ status: v.status, updated_at: now().toISOString() })
        .eq("tenant_id", actor.tenantId).eq("id", id).select(CRED_COLS).maybeSingle();
      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");
      await writeCampusAuditLog(db, { tenantId: actor.tenantId, actorUserId: actor.userId, actorRole: actor.role, action: `credential.${v.status}`, resourceType: "campus_credential", resourceId: id, ipHash });
      return data;
    },

    /** The photo printed on the card. Kept on the card, so changing it never touches the student's profile. */
    async setPhoto(actor: CampusOpsActor, id: string, input: unknown, ipHash: string | null = null) {
      const v = photoSchema.parse(input);
      if (!(await credentialsInScope(actor, [id])).has(id)) throw new ApiError(404, "not_found");
      // only an image this school uploaded as private; never another school's object
      if (v.photo_storage_key !== null && !new RegExp(`^tenants/${actor.tenantId}/private/[0-9a-f-]{36}\\.(jpg|png|webp|avif)$`, "i").test(v.photo_storage_key)) throw new ApiError(400, "invalid_request");
      const { data, error } = await db.from("campus_credentials").update({ photo_storage_key: v.photo_storage_key, updated_at: now().toISOString() }).eq("tenant_id", actor.tenantId).eq("id", id).select(CRED_COLS).maybeSingle();
      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");
      await writeCampusAuditLog(db, { tenantId: actor.tenantId, actorUserId: actor.userId, actorRole: actor.role, action: "credential.photo_set", resourceType: "campus_credential", resourceId: id, ipHash });
      return data;
    },

    /** The school logo printed on every card. Saved in the school's own card settings; other settings are left as they are. */
    async setLogo(actor: CampusOpsActor, input: unknown, ipHash: string | null = null) {
      const v = logoSchema.parse(input);
      if (v.logo_storage_key !== null && !new RegExp(`^tenants/${actor.tenantId}/private/[0-9a-f-]{36}\\.(jpg|png|webp)$`, "i").test(v.logo_storage_key)) throw new ApiError(400, "invalid_request");
      const { data: t, error: e1 } = await db.from("tenants").select("brand_config").eq("id", actor.tenantId).maybeSingle();
      if (e1 || !t) throw new ApiError(e1 ? 500 : 404, e1 ? "server_error" : "not_found");
      const cfg = ((t.brand_config ?? {}) as Record<string, unknown>);
      const cards = { ...((cfg.cards ?? {}) as Record<string, unknown>) };
      if (v.logo_storage_key) cards.logo_key = v.logo_storage_key; else delete cards.logo_key;
      const { error } = await db.from("tenants").update({ brand_config: { ...cfg, cards } }).eq("id", actor.tenantId);
      if (error) throw new ApiError(500, "server_error");
      await writeCampusAuditLog(db, { tenantId: actor.tenantId, actorUserId: actor.userId, actorRole: actor.role, action: "credential.logo_set", resourceType: "tenant", resourceId: actor.tenantId, ipHash });
      return { ok: true };
    },

    /** Gives a whole class or staff list a card in one go. People who already hold a live card are left alone. */
    async issueMany(actor: CampusOpsActor, input: unknown, ipHash: string | null = null) {
      const v = bulkIssueSchema.parse(input);
      const kind = SUBJECT_KIND[v.subject_type]!;
      if (v.subject_type !== "staff") {
        // all or nothing: one student outside the caller's campus scope refuses the whole batch, exactly as an unknown student would
        const ok = await studentsInScope(actor, v.subject_ids);
        if (v.subject_ids.some((sid) => !ok.has(sid))) throw new ApiError(404, "not_found");
      }
      const { data: live } = await db.from("campus_credentials").select("subject_id").eq("tenant_id", actor.tenantId).eq("subject_type", v.subject_type).eq("kind", kind).eq("status", "active").in("subject_id", v.subject_ids);
      const have = new Set((live ?? []).map((r) => r.subject_id as string));
      let issued = 0;
      for (const sid of v.subject_ids) {
        if (have.has(sid)) continue;
        await this.issue(actor, { subject_type: v.subject_type, subject_id: sid, valid_to: v.valid_to ?? null }, ipHash);
        issued++;
      }
      return { issued, already_had: have.size };
    },

    /** Who a class (or all staff) has, and who already holds a live card or photo. Drives the issuing screen. */
    async roster(actor: CampusOpsActor, input: unknown) {
      const v = rosterSchema.parse(input);
      const T = actor.tenantId;
      let people: Array<{ id: string; name: string; number: string | null; subtitle: string | null }> = [];
      if (v.kind === "student") {
        if (!v.class_id) throw new ApiError(400, "invalid_request");
        let q = db.from("student_enrollments").select("student_id").eq("tenant_id", T).eq("class_id", v.class_id).eq("enrollment_status", "enrolled");
        if (v.section_id) q = q.eq("section_id", v.section_id);
        const ids = [...new Set(((await q.limit(1000)).data ?? []).map((r) => r.student_id as string))];
        const visible = await studentsInScope(actor, ids);
        const idsVisible = ids.filter((x) => visible.has(x));
        for (let i = 0; i < idsVisible.length; i += 200) {
          const { data } = await db.from("students").select("id, admission_no, full_name, class_label, section").eq("tenant_id", T).in("id", idsVisible.slice(i, i + 200)).eq("status", "active");
          people.push(...(data ?? []).map((s) => ({ id: s.id as string, name: s.full_name as string, number: s.admission_no as string, subtitle: [s.class_label, s.section].filter(Boolean).join(" · ") || null })));
        }
      } else {
        const { data } = await db.from("staff_profiles").select("id, employee_code, full_name, designation").eq("tenant_id", T).neq("status", "exited").limit(1000);
        people = (data ?? []).map((s) => ({ id: s.id as string, name: s.full_name as string, number: (s.employee_code as string | null) ?? null, subtitle: (s.designation as string | null) ?? null }));
      }
      people.sort((a, b) => a.name.localeCompare(b.name));
      const by = new Map<string, { id: string; code: string; has_photo: boolean }>();
      for (let i = 0; i < people.length; i += 200) {
        const { data } = await db.from("campus_credentials").select("id, code, subject_id, photo_storage_key").eq("tenant_id", T).eq("subject_type", v.kind).eq("kind", SUBJECT_KIND[v.kind]!).eq("status", "active").in("subject_id", people.slice(i, i + 200).map((p) => p.id));
        for (const c of data ?? []) by.set(c.subject_id as string, { id: c.id as string, code: c.code as string, has_photo: Boolean(c.photo_storage_key) });
      }
      return people.map((p) => ({ ...p, card: by.get(p.id) ?? null }));
    },

    async listForSubject(actor: CampusOpsActor, subjectType: string, subjectId: string) {
      if (!(await subjectInScope(actor, subjectType, subjectId))) return [];
      const { data, error } = await db.from("campus_credentials").select(CRED_COLS).eq("tenant_id", actor.tenantId)
        .eq("subject_type", subjectType).eq("subject_id", subjectId).order("created_at", { ascending: false }).limit(20);
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    /** Gate, class or punch-machine scan. Always answers with a verdict; the card is never trusted without a database row. */
    async scan(actor: CampusOpsActor, input: unknown) {
      const v = scanSchema.parse(input);
      const parsed = parseCredentialCode(v.code);
      const t = pickScanTime(v.client_time, now());
      if (!parsed.ok) return { verdict: "unknown" as ScanVerdict, reason: parsed.reason, duplicate: false, direction: null, subject: null };
      let cred = await lookup(actor.tenantId, parsed.code);
      // a card of a student at a campus this scanner may not see is treated as an unknown card: no name, class or verdict that shows it exists
      if (cred && !(await credentialsInScope(actor, [cred.id])).has(cred.id)) cred = null;
      const subject = cred ? await describe(actor.tenantId, cred.subject_type, cred.subject_id) : null;
      let verdict: ScanVerdict = classifyScan(cred, t);
      if (verdict === "valid" && subject && !subject.active) verdict = "revoked"; // left the school, card still in a pocket
      let duplicate = false;
      let direction: "in" | "out" | null = null;
      if (cred && verdict === "valid") {
        const n = nextScan(await lastScan(actor.tenantId, cred.id), t);
        duplicate = n.duplicate;
        direction = n.direction;
      }
      if (!duplicate) {
        const { error } = await db.from("credential_scans").insert({
          tenant_id: actor.tenantId, credential_id: cred?.id ?? null, code_scanned: parsed.code, verdict, direction, source: v.source,
          device_label: v.device_label ?? null, scanned_by: actor.userId, scanned_at: t.toISOString(),
        });
        if (error) throw new ApiError(500, "server_error");
      }
      return { verdict, duplicate, direction, subject: subject ? { ...publicVerifyFields(subject), kind: cred?.kind } : null };
    },

    /** Anyone with the QR (no login). Returns the same minimal fields and writes a scan row so misuse can be spotted. */
    async publicVerify(tenantId: string, rawCode: string) {
      const parsed = parseCredentialCode(rawCode);
      if (!parsed.ok) return { verdict: "unknown" as ScanVerdict, subject: null };
      const cred = await lookup(tenantId, parsed.code);
      const verdict = classifyScan(cred, now());
      await db.from("credential_scans").insert({ tenant_id: tenantId, credential_id: cred?.id ?? null, code_scanned: parsed.code, verdict, direction: null, source: "public_verify" });
      const subject = cred && verdict === "valid" ? await describe(tenantId, cred.subject_type, cred.subject_id) : null;
      return { verdict, subject: subject ? publicVerifyFields(subject) : null };
    },

    async recentScans(actor: CampusOpsActor, limit = 100) {
      const { data, error } = await db.from("credential_scans").select("id, credential_id, code_scanned, verdict, direction, source, device_label, scanned_at")
        .eq("tenant_id", actor.tenantId).order("scanned_at", { ascending: false }).limit(Math.min(limit, 500));
      if (error) throw new ApiError(500, "server_error");
      const rows = data ?? [];
      const cids = [...new Set(rows.map((r) => r.credential_id as string | null).filter((x): x is string => Boolean(x)))];
      const visible = await credentialsInScope(actor, cids);
      // scans of cards the caller may not see are left out; scans of unknown codes (no card) stay
      return rows.filter((r) => !r.credential_id || visible.has(r.credential_id as string));
    },
  };
}
export type CredentialsService = ReturnType<typeof createCredentialsService>;
