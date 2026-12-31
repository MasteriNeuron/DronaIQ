import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertStaffStudents } from "@/lib/modules/campus-scope";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import {
  computeHouseLeaderboard,
  type HousePointEntry,
  type HouseProfile,
} from "./engine";
import { createActivitiesEventsV1 } from "./events-v1";
import {
  assignHouseMemberSchema,
  awardHousePointsSchema,
  createClubSchema,
  createHouseSchema,
} from "./schemas";

export function createActivitiesService(db: SupabaseClient) {
  const events = createActivitiesEventsV1(db);
  return {
    // -----------------------------------------------------------------------
    // Houses & Members
    // -----------------------------------------------------------------------
    async listHouses(tenantId: string) {
      const { data, error } = await db
        .from("school_houses")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("name", { ascending: true });

      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createHouse(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createHouseSchema.parse(input);

      const { data, error } = await db
        .from("school_houses")
        .insert({
          tenant_id: actor.tenantId,
          name: parsed.name,
          color_hex: parsed.color_hex,
          motto: parsed.motto ?? null,
          house_master_staff_id: parsed.house_master_staff_id ?? null,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") throw new ApiError(409, "conflict", "House name already exists");
        if (error.code === "23503") throw new ApiError(422, "invalid_reference");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "activities.house.created",
        resourceType: "school_houses",
        resourceId: data.id as string,
        ipHash,
      });

      return data;
    },

    async assignHouseMember(actor: CampusOpsActor, houseId: string, input: unknown, ipHash?: string) {
      const parsed = assignHouseMemberSchema.parse(input);

      const { data, error } = await db
        .from("house_memberships")
        .upsert(
          {
            tenant_id: actor.tenantId,
            academic_session_id: parsed.academic_session_id,
            house_id: houseId,
            student_id: parsed.student_id,
            role: parsed.role,
            assigned_at: new Date().toISOString(),
          },
          { onConflict: "tenant_id,academic_session_id,student_id", ignoreDuplicates: false },
        )
        .select("*")
        .single();

      if (error) {
        if (error.code === "23503") throw new ApiError(422, "invalid_reference");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "activities.house_member.assigned",
        resourceType: "house_memberships",
        resourceId: data.id as string,
        ipHash,
        metadata: { house_id: houseId, student_id: parsed.student_id, role: parsed.role },
      });

      return data;
    },

    // -----------------------------------------------------------------------
    // House Points & Leaderboard
    // -----------------------------------------------------------------------
    async listHousePoints(
      tenantId: string,
      filters: { academic_session_id?: string; house_id?: string } = {},
    ) {
      let query = db
        .from("house_points_ledger")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("awarded_at", { ascending: false })
        .limit(200);

      if (filters.academic_session_id) query = query.eq("academic_session_id", filters.academic_session_id);
      if (filters.house_id) query = query.eq("house_id", filters.house_id);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async awardHousePoints(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = awardHousePointsSchema.parse(input);
      await assertStaffStudents(db, actor, parsed);

      const { data, error } = await db
        .from("house_points_ledger")
        .insert({
          tenant_id: actor.tenantId,
          academic_session_id: parsed.academic_session_id,
          house_id: parsed.house_id,
          student_id: parsed.student_id ?? null,
          event_id: parsed.event_id ?? null,
          points: parsed.points,
          reason: parsed.reason,
          awarded_by: actor.userId,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23503") throw new ApiError(422, "invalid_reference");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "activities.house_points.awarded",
        resourceType: "house_points_ledger",
        resourceId: data.id as string,
        ipHash,
        metadata: { house_id: parsed.house_id, points: parsed.points },
      });

      return data;
    },

    async getLeaderboard(tenantId: string, academicSessionId?: string) {
      let ledgerQuery = db
        .from("house_points_ledger")
        .select("house_id, points")
        .eq("tenant_id", tenantId);

      if (academicSessionId) {
        ledgerQuery = ledgerQuery.eq("academic_session_id", academicSessionId);
      }

      const [housesRes, ledgerRes] = await Promise.all([
        db.from("school_houses").select("id, name, color_hex, motto").eq("tenant_id", tenantId),
        ledgerQuery,
      ]);

      if (housesRes.error || ledgerRes.error) {
        throw new ApiError(500, "server_error");
      }

      return {
        standings: computeHouseLeaderboard({
          houses: (housesRes.data ?? []) as HouseProfile[],
          ledgerEntries: (ledgerRes.data ?? []) as HousePointEntry[],
        }),
      };
    },

    // -----------------------------------------------------------------------
    // Clubs
    // -----------------------------------------------------------------------
    async listClubs(tenantId: string, filters: { category?: string; active_only?: boolean } = {}) {
      let query = db
        .from("school_clubs")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("name", { ascending: true });

      if (filters.category) query = query.eq("category", filters.category);
      if (filters.active_only) query = query.eq("is_active", true);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createClub(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createClubSchema.parse(input);

      const { data, error } = await db
        .from("school_clubs")
        .insert({
          tenant_id: actor.tenantId,
          name: parsed.name,
          category: parsed.category,
          faculty_advisor_staff_id: parsed.faculty_advisor_staff_id ?? null,
          max_members: parsed.max_members ?? null,
          is_active: parsed.is_active,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") throw new ApiError(409, "conflict", "Club name already exists");
        if (error.code === "23503") throw new ApiError(422, "invalid_reference");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "activities.club.created",
        resourceType: "school_clubs",
        resourceId: data.id as string,
        ipHash,
      });

      return data;
    },

    ...events,
  };
}
