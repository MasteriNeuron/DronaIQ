import type { Metadata } from "next";
import { Scale } from "lucide-react";
import { requireAdmin } from "@/lib/admin/server";
import { loadFamilyDirectory } from "../_lib/directory";
import { FamilyHero } from "../_components/FamilyUI";
import { CustodyConsole } from "../_components/CustodyConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Custody & safeguarding · Parent & Guardian Management",
  robots: { index: false, follow: false },
};

export default async function FamilyCustodyPage() {
  const ctx = await requireAdmin("/admin/families/custody", "people.view");
  const directory = await loadFamilyDirectory(ctx.tenantId);
  return (
    <>
      <FamilyHero
        eyebrow={`${ctx.tenantName} · Module 4 · Sensitive`}
        title="Custody orders & safeguarding cases"
        subtitle="Record court and custody orders, enforce guardian restrictions with maker-checker activation, and manage dispute or safeguarding cases."
        icon={<Scale className="h-5 w-5" />}
      />
      <CustodyConsole role={ctx.role} directory={directory} />
    </>
  );
}
