import type { Metadata } from "next";
import { Locked, PageHeader } from "@/components/admin/ui";
import { PeopleWorkspace } from "@/components/people/PeopleWorkspace";
import { requireAdmin } from "@/lib/admin/server";
import { can, canAs } from "@/lib/auth/rbac";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Students & Staff", robots: { index: false, follow: false } };

/**
 * Students, staff and sign-in invitations. The page only decides what to SHOW; every read and write goes through the
 * /api/v1 routes, which re-check the role, the school and the plugin on the server for each request.
 */
export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireAdmin("/admin/people", "people.view");
  // students, sections and staff are the school ERP: a website-only plan does not include them
  if (!ctx.active.has("school_erp")) return <Locked plugin="school_erp" />;
  const tab = (await searchParams).tab;
  const perms = {
    studentsWrite: can(ctx.role, "sis:write"),
    staffRead: can(ctx.role, "staff:read"),
    staffWrite: can(ctx.role, "staff:manage"),
    invite: can(ctx.role, "invites:manage"),
    setupClasses: can(ctx.role, "academics:manage"),
    intake: canAs(ctx, "student_intake:verify"),
    approveIntake: canAs(ctx, "admissions:enroll"),
  };
  return (
    <>
      <PageHeader title="Students & Staff" subtitle="Add students with their parent, add staff, and invite them to sign in to their portal." />
      <PeopleWorkspace tenantId={ctx.tenantId} schoolName={ctx.tenantName} perms={perms} initialTab={tab === "staff" || tab === "invitations" || tab === "classes" || tab === "details" ? tab : "students"} />
    </>
  );
}
