import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { IntakeQueue } from "@/components/people/IntakeQueue";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Student details forms", robots: { index: false, follow: false } };

/** The class teacher's side of the student details forms: make a link per section, then check what families send. */
export default async function TeacherStudentDetailsPage() {
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=${encodeURIComponent("/portal/teacher/student-details")}`);
  if (!sessionCan(session, "student_intake:verify")) notFound();
  return (
    <main className="min-h-screen bg-adm-canvas px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-4">
        <Link href="/portal/teacher" className="text-sm font-medium text-adm-navy underline">Back to my workspace</Link>
        <h1 className="text-2xl font-bold text-adm-navy">Student details forms</h1>
        <p className="text-sm text-adm-mute">{session.schoolName}. Make a form link for your section and share it with families. Check each form; the office then approves it into the student register.</p>
        <IntakeQueue tenantId={session.tenantId} canApprove={sessionCan(session, "admissions:enroll")} title="Forms from families" />
      </div>
    </main>
  );
}
