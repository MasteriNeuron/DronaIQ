import { notFound, redirect } from "next/navigation";
import { PrincipalPageShell } from "@/components/portal-nav/PrincipalPageShell";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { LibraryScreen } from "./LibraryScreen";
import { LIBRARY_BASE, SLUGS } from "./nav";
import type { Caps } from "./types";

/**
 * Server entry for the office library. The tabs and buttons shown follow the same permissions the API enforces,
 * and the database checks the actor again, so hiding a button here is a courtesy, not the control.
 */
export async function renderLibrary(section: string[] | undefined) {
  const slug = (section ?? []).join("/");
  if ((section?.length ?? 0) > 1 || !SLUGS.includes(slug)) notFound();
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=${slug ? `${LIBRARY_BASE}/${slug}` : LIBRARY_BASE}`);
  if (["student", "parent", "teacher"].includes(session.role)) redirect("/portal/library");
  const can = (p: Parameters<typeof sessionCan>[1]) => sessionCan(session, p);
  const caps: Caps = { userId: session.userId, role: session.role, manage: can("campus_life:manage"), approve: can("campus_life:approve"), record: can("campus_life:record"), self: false };
  return (
    <PrincipalPageShell session={session} title="Library" allowed={can("campus_life:read")} deniedTitle="Library access required"
      deniedMessage="The library needs a Principal, Super Admin, Admin Staff or Librarian account for this school.">
      <LibraryScreen slug={slug} caps={caps} />
    </PrincipalPageShell>
  );
}
