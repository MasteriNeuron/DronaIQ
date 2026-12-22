import type { Metadata } from "next";
import { KeyRound } from "lucide-react";
import { requireAdmin } from "@/lib/admin/server";
import { loadFamilyDirectory } from "../_lib/directory";
import { FamilyHero } from "../_components/FamilyUI";
import { ContactChangesConsole } from "../_components/ContactChangesConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Contact changes · Parent & Guardian Management",
  robots: { index: false, follow: false },
};

export default async function FamilyContactChangesPage() {
  const ctx = await requireAdmin("/admin/families/contact-changes", "people.view");
  const directory = await loadFamilyDirectory(ctx.tenantId);

  return (
    <>
      <FamilyHero
        eyebrow={`${ctx.tenantName} · Module 4`}
        title="Guardian contact changes"
        subtitle="Maker-checker approval for updating the phone number or email of guardians with an active parent portal login."
        icon={<KeyRound className="h-5 w-5" />}
      />
      <ContactChangesConsole role={ctx.role} currentUserId={ctx.userId} directory={directory} />
    </>
  );
}
