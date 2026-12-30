import "server-only";
import { requireAdmin } from "@/lib/admin/server";
import type { AdminContext } from "@/lib/admin/access";
import { canAs } from "@/lib/auth/rbac";

export interface StudentModulePermissions {
  canRead: boolean;
  canWrite: boolean;
  canManageAcademics: boolean;
  canPromoteRead: boolean;
  canPromoteExecute: boolean;
  canManageCertificates: boolean;
  canApproveCertificates: boolean;
  canManageCards: boolean;
  canBulkImport: boolean;
  canVerifyIntake: boolean;
  canApproveIntake: boolean;
  canInvite: boolean;
  isTeacherScoped: boolean;
  isReadOnly: boolean;
  role: AdminContext["role"];
  designation: string | null;
}

export interface StudentModuleContext {
  ctx: AdminContext;
  perms: StudentModulePermissions;
  erpActive: boolean;
}

/**
 * Resolves server-side access for Module 3 (Student Information Management).
 * Uses `attendance.view` at the console gate so principals, admin staff, trustees,
 * accountants and teachers can all enter; every sub-action is further gated by
 * exact RBAC permissions (and re-verified by `/api/v1/*` on every request).
 */
export async function requireStudentModule(path: string): Promise<StudentModuleContext> {
  const ctx = await requireAdmin(path, "attendance.view");
  const canWrite = canAs(ctx, "sis:write");
  const perms: StudentModulePermissions = {
    canRead: canAs(ctx, "sis:read"),
    canWrite,
    canManageAcademics: canAs(ctx, "academics:manage"),
    canPromoteRead: canAs(ctx, "promotion:read"),
    canPromoteExecute: canAs(ctx, "promotion:execute"),
    canManageCertificates: canAs(ctx, "certificates:manage"),
    canApproveCertificates: canAs(ctx, "certificates:approve"),
    canManageCards: canAs(ctx, "credentials:manage"),
    canBulkImport: canAs(ctx, "bulk_import:run"),
    canVerifyIntake: canAs(ctx, "student_intake:verify"),
    canApproveIntake: canAs(ctx, "admissions:enroll"),
    canInvite: canAs(ctx, "invites:manage"),
    isTeacherScoped: ctx.role === "teacher",
    isReadOnly: !canWrite,
    role: ctx.role,
    designation: ctx.designation ?? null,
  };
  return {
    ctx,
    perms,
    erpActive: ctx.active.has("school_erp"),
  };
}
