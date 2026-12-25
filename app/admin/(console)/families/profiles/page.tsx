import type { Metadata } from "next";
import { Users } from "lucide-react";
import { requireAdmin } from "@/lib/admin/server";
import { loadFamilyDirectory } from "../_lib/directory";
import { FamilyHero } from "../_components/FamilyUI";
import { ProfilesConsole } from "../_components/ProfilesConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Guardians & households · Parent & Guardian Management",
  robots: { index: false, follow: false },
};

export default async function FamilyProfilesPage() {
  const ctx = await requireAdmin("/admin/families/profiles", "people.view");
  const directory = await loadFamilyDirectory(ctx.tenantId);
  return (
    <>
      <FamilyHero
        eyebrow={`${ctx.tenantName} · Module 4`}
        title="Guardians, households & duplicates"
        subtitle="Create guardian profiles, bind parent portal logins, manage multi-child households and sibling links, and resolve duplicate records."
        icon={<Users className="h-5 w-5" />}
      />
      <ProfilesConsole role={ctx.role} directory={directory} />
    </>
  );
}
