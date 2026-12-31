import type { Metadata } from "next";
import { Locked } from "@/components/admin/ui";
import { ROLE_LABEL } from "@/lib/admin/roles";
import { requireStudentModule } from "./_lib/access";
import { StudentsSubNav } from "./_components/StudentsSubNav";
import { RoleScopeNotice } from "./_components/StudentsUI";
import "./_styles/students.css";

export const metadata: Metadata = {
  title: "Student Information Management | DronaIQ",
  robots: { index: false, follow: false },
};

export default async function StudentsLayout({ children }: { children: React.ReactNode }) {
  const { ctx, perms, erpActive } = await requireStudentModule("/admin/students");

  if (!erpActive) {
    return <Locked plugin="school_erp" />;
  }

  return (
    <div className="m3-root space-y-5">
      <header className="m3-hero">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <span className="m3-hero-kicker">
              <span aria-hidden>◆</span>
              Student Information System
            </span>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Student Information Management
            </h1>
            <p className="max-w-2xl text-sm text-slate-200/90">
              Unified student directory, academic enrollments, family visibility, section promotions, certificates, ID cards, and DPDP-compliant audit history for{" "}
              <span className="font-semibold text-[#f3d284]">{ctx.tenantName}</span>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
              {ROLE_LABEL[ctx.role]}
            </span>
            {perms.isTeacherScoped ? (
              <span className="rounded-full border border-amber-300/40 bg-amber-400/15 px-3 py-1 text-xs font-semibold text-amber-100">
                Assigned Sections Only
              </span>
            ) : perms.isReadOnly ? (
              <span className="rounded-full border border-sky-300/40 bg-sky-400/15 px-3 py-1 text-xs font-semibold text-sky-100">
                Read-Only View
              </span>
            ) : (
              <span className="rounded-full border border-emerald-300/40 bg-emerald-400/15 px-3 py-1 text-xs font-semibold text-emerald-100">
                Full SIS Access
              </span>
            )}
          </div>
        </div>
      </header>

      <StudentsSubNav perms={perms} />
      <RoleScopeNotice isTeacherScoped={perms.isTeacherScoped} isReadOnly={perms.isReadOnly} role={ctx.role} />

      <div className="space-y-5">{children}</div>
    </div>
  );
}
