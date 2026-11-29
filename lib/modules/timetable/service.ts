import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/modules/audit";
import {
  computeTeacherWorkload,
  detectTimetableConflicts,
  suggestSubstitutes,
  validateBellSchedule,
  type StaffCandidateProfile,
  type SubstitutionRecord,
  type TimetableSlotRecord,
} from "./engine";
import {
  createBellScheduleSchema,
  createSubstitutionSchema,
  createTimetableSlotSchema,
  patchTimetableSlotSchema,
  suggestSubstitutionsSchema,
} from "./schemas";

export interface TimetableActor {
  tenantId: string;
  userId: string;
  role: string;
}

/** Maps JS Date.getUTCDay() (0=Sun..6=Sat) to 1=Mon..6=Sat (throws on Sunday). */
function isoWeekdayFromYmd(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  const dow = dt.getUTCDay();
  if (dow === 0) throw new ApiError(422, "invalid_value", "Substitutions cannot be scheduled on Sunday");
  return dow;
}

export function createTimetableService(db: SupabaseClient) {
  return {
    async listBellSchedules(tenantId: string) {
      const { data, error } = await db
        .from("bell_schedules")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false });

      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createBellSchedule(actor: TimetableActor, input: unknown) {
      const parsed = createBellScheduleSchema.parse(input);
      const check = validateBellSchedule(parsed.periods_json);
      if (!check.valid) {
        throw new ApiError(422, "invalid_bell_schedule", check.errors.join("; "));
      }

      const { data, error } = await db
        .from("bell_schedules")
        .insert({
          tenant_id: actor.tenantId,
          wing_id: parsed.wing_id ?? null,
          name: parsed.name,
          is_active: parsed.is_active,
          periods_json: parsed.periods_json,
        })
        .select("*")
        .single();

      if (error || !data) throw new ApiError(500, "server_error");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "timetable.bell_schedule.created",
        resourceType: "bell_schedules",
        resourceId: data.id as string,
      });

      return data;
    },

    async listSlots(
      tenantId: string,
      filters: { academic_session_id?: string; section_id?: string; staff_id?: string; day_of_week?: number },
    ) {
      let query = db
        .from("timetable_slots")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("day_of_week", { ascending: true })
        .order("period_no", { ascending: true });

      if (filters.academic_session_id) query = query.eq("academic_session_id", filters.academic_session_id);
      if (filters.section_id) query = query.eq("section_id", filters.section_id);
      if (filters.staff_id) query = query.eq("staff_id", filters.staff_id);
      if (filters.day_of_week) query = query.eq("day_of_week", filters.day_of_week);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createSlot(actor: TimetableActor, input: unknown) {
      const parsed = createTimetableSlotSchema.parse(input);

      const existing = (await this.listSlots(actor.tenantId, {
        academic_session_id: parsed.academic_session_id,
        day_of_week: parsed.day_of_week,
      })) as TimetableSlotRecord[];

      const conflicts = detectTimetableConflicts(existing, parsed);
      if (conflicts.length > 0) {
        throw new ApiError(409, "conflict", conflicts.map((c) => c.message).join("; "));
      }

      const { data, error } = await db
        .from("timetable_slots")
        .insert({
          tenant_id: actor.tenantId,
          academic_session_id: parsed.academic_session_id,
          section_id: parsed.section_id,
          subject_id: parsed.subject_id,
          staff_id: parsed.staff_id,
          day_of_week: parsed.day_of_week,
          period_no: parsed.period_no,
          room_label: parsed.room_label ?? null,
          is_active: parsed.is_active,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") throw new ApiError(409, "conflict", "Timetable slot conflicts with an existing assignment");
        if (error.code === "23503") throw new ApiError(422, "invalid_reference", "Invalid session, section, subject, or staff reference");
        throw new ApiError(500, "server_error");
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "timetable.slot.created",
        resourceType: "timetable_slots",
        resourceId: data.id as string,
      });

      return data;
    },

    async updateSlot(actor: TimetableActor, id: string, input: unknown) {
      const parsed = patchTimetableSlotSchema.parse(input);
      const { data: current, error: fetchErr } = await db
        .from("timetable_slots")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");

      const merged: TimetableSlotRecord = {
        id,
        academic_session_id: current.academic_session_id as string,
        section_id: current.section_id as string,
        subject_id: parsed.subject_id ?? (current.subject_id as string),
        staff_id: parsed.staff_id ?? (current.staff_id as string),
        day_of_week: parsed.day_of_week ?? (current.day_of_week as number),
        period_no: parsed.period_no ?? (current.period_no as number),
        room_label: parsed.room_label !== undefined ? parsed.room_label : (current.room_label as string | null),
        is_active: parsed.is_active ?? (current.is_active as boolean),
      };

      const existing = (await this.listSlots(actor.tenantId, {
        academic_session_id: merged.academic_session_id,
        day_of_week: merged.day_of_week,
      })) as TimetableSlotRecord[];

      const conflicts = detectTimetableConflicts(existing, merged);
      if (conflicts.length > 0) {
        throw new ApiError(409, "conflict", conflicts.map((c) => c.message).join("; "));
      }

      const { data, error } = await db
        .from("timetable_slots")
        .update({ ...parsed, updated_at: new Date().toISOString() })
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") throw new ApiError(409, "conflict");
        throw new ApiError(500, "server_error");
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "timetable.slot.updated",
        resourceType: "timetable_slots",
        resourceId: id,
      });

      return data;
    },

    async deleteSlot(actor: TimetableActor, id: string) {
      const { data, error } = await db
        .from("timetable_slots")
        .delete()
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .select("id")
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "timetable.slot.deleted",
        resourceType: "timetable_slots",
        resourceId: id,
      });

      return { deleted: true, id };
    },

    async getWorkload(tenantId: string, academicSessionId: string) {
      const slots = (await this.listSlots(tenantId, {
        academic_session_id: academicSessionId,
      })) as TimetableSlotRecord[];
      return { items: computeTeacherWorkload(slots) };
    },

    async suggestSubstitutions(tenantId: string, input: unknown) {
      const parsed = suggestSubstitutionsSchema.parse(input);
      const dayOfWeek = isoWeekdayFromYmd(parsed.date);

      const [allSlotsRes, subsRes, staffRes, taRes] = await Promise.all([
        db
          .from("timetable_slots")
          .select("*")
          .eq("tenant_id", tenantId)
          .eq("academic_session_id", parsed.academic_session_id)
          .eq("is_active", true),
        db
          .from("teacher_substitutions")
          .select("*")
          .eq("tenant_id", tenantId)
          .eq("substitution_date", parsed.date)
          .neq("status", "cancelled"),
        db
          .from("staff_profiles")
          .select("id, full_name, status, staff_category")
          .eq("tenant_id", tenantId)
          .eq("status", "active")
          .eq("staff_category", "teaching"),
        db
          .from("teacher_assignments")
          .select("staff_id, subject_id")
          .eq("tenant_id", tenantId)
          .eq("academic_session_id", parsed.academic_session_id)
          .not("subject_id", "is", null),
      ]);

      if (allSlotsRes.error || subsRes.error || staffRes.error || taRes.error) {
        throw new ApiError(500, "server_error");
      }

      const allSlots = (allSlotsRes.data ?? []) as TimetableSlotRecord[];
      const existingSubstitutions = (subsRes.data ?? []) as SubstitutionRecord[];
      const staffProfiles = (staffRes.data ?? []) as StaffCandidateProfile[];

      const teacherSubjectMap = new Map<string, string[]>();
      for (const row of taRes.data ?? []) {
        const sid = row.staff_id as string;
        const subj = row.subject_id as string;
        const arr = teacherSubjectMap.get(sid) ?? [];
        if (!arr.includes(subj)) arr.push(subj);
        teacherSubjectMap.set(sid, arr);
      }

      const absentStaffIds = new Set<string>([parsed.absent_staff_id]);
      for (const sub of existingSubstitutions) {
        absentStaffIds.add(sub.absent_staff_id);
      }

      const affectedSlots = allSlots
        .filter((s) => s.staff_id === parsed.absent_staff_id && s.day_of_week === dayOfWeek)
        .sort((a, b) => a.period_no - b.period_no);

      return {
        date: parsed.date,
        day_of_week: dayOfWeek,
        absent_staff_id: parsed.absent_staff_id,
        slots: affectedSlots.map((slot) => ({
          slot,
          suggestions: suggestSubstitutes({
            targetSlot: slot,
            date: parsed.date,
            allSlots,
            existingSubstitutions,
            absentStaffIds: [...absentStaffIds],
            staffProfiles,
            teacherSubjectMap,
          }),
        })),
      };
    },

    async listSubstitutions(tenantId: string, filters: { date?: string; substitute_staff_id?: string }) {
      let query = db
        .from("teacher_substitutions")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("substitution_date", { ascending: false })
        .order("created_at", { ascending: false });

      if (filters.date) query = query.eq("substitution_date", filters.date);
      if (filters.substitute_staff_id) query = query.eq("substitute_staff_id", filters.substitute_staff_id);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createSubstitution(actor: TimetableActor, input: unknown) {
      const parsed = createSubstitutionSchema.parse(input);

      const { data: slot, error: slotErr } = await db
        .from("timetable_slots")
        .select("id, day_of_week, period_no, academic_session_id")
        .eq("tenant_id", actor.tenantId)
        .eq("id", parsed.timetable_slot_id)
        .maybeSingle();

      if (slotErr) throw new ApiError(500, "server_error");
      if (!slot) throw new ApiError(404, "not_found");

      // Prevent assigning a substitute who is already scheduled in that same period
      const { data: clash } = await db
        .from("timetable_slots")
        .select("id")
        .eq("tenant_id", actor.tenantId)
        .eq("academic_session_id", slot.academic_session_id)
        .eq("staff_id", parsed.substitute_staff_id)
        .eq("day_of_week", slot.day_of_week)
        .eq("period_no", slot.period_no)
        .eq("is_active", true)
        .maybeSingle();

      if (clash) {
        throw new ApiError(409, "conflict", "Substitute teacher is already scheduled in that period");
      }

      const { data, error } = await db
        .from("teacher_substitutions")
        .insert({
          tenant_id: actor.tenantId,
          timetable_slot_id: parsed.timetable_slot_id,
          substitution_date: parsed.substitution_date,
          absent_staff_id: parsed.absent_staff_id,
          substitute_staff_id: parsed.substitute_staff_id,
          reason: parsed.reason ?? null,
          status: "assigned",
          assigned_by: actor.userId,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") throw new ApiError(409, "conflict", "Substitution already assigned for this slot and date");
        throw new ApiError(500, "server_error");
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "timetable.substitution.assigned",
        resourceType: "teacher_substitutions",
        resourceId: data.id as string,
        metadata: {
          substitution_date: parsed.substitution_date,
          absent_staff_id: parsed.absent_staff_id,
          substitute_staff_id: parsed.substitute_staff_id,
        },
      });

      return data;
    },

    async cancelSubstitution(actor: TimetableActor, id: string) {
      const { data, error } = await db
        .from("teacher_substitutions")
        .update({ status: "cancelled" })
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .neq("status", "cancelled")
        .select("*")
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "timetable.substitution.cancelled",
        resourceType: "teacher_substitutions",
        resourceId: id,
      });

      return data;
    },
  };
}
