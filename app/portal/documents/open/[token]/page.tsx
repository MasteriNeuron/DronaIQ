import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PortalShell } from "@/components/portal/PortalShell";
import { AttachmentOpener } from "@/components/documents-ui/AttachmentOpener";
import { getServerPortalSession } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Open document | DronaIQ", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

/** The page a message's attachment link points to. The token is the only thing in the URL; it opens nothing for anyone but its recipient. */
export default async function OpenAttachmentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/portal/documents/open/${token}`)}`);
  return (
    <PortalShell roleLabel={session.role.replace(/_/g, " ")} workspaceTitle="Document" schoolName={session.schoolName} userLabel={session.email} navGroups={[]} homeHref="/portal/documents">
      <div className="mx-auto max-w-xl"><AttachmentOpener token={token} /></div>
    </PortalShell>
  );
}
