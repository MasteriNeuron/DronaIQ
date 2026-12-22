import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PortalShell } from "@/components/portal/PortalShell";
import { MyLibrary } from "@/components/library/MyLibrary";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "My library | DronaIQ", robots: { index: false, follow: false } };

/** Students, parents and teachers: their own loans, reservations and the digital library. Guardians see only children the school has verified for them. */
export default async function MyLibraryPage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/library");
  if (["super_admin", "principal", "admin_staff"].includes(session.role)) redirect("/portal/principal/library");
  const home = `/portal/${session.role === "parent" ? "parent" : session.role === "student" ? "student" : "teacher"}`;
  return (
    <PortalShell roleLabel={session.role.replace(/_/g, " ")} workspaceTitle="My library" schoolName={session.schoolName} userLabel={session.email} navGroups={[]} homeHref={home}>
      <MyLibrary userId={session.userId} role={session.role} canRead={sessionCan(session, "campus_life:read")} />
    </PortalShell>
  );
}
