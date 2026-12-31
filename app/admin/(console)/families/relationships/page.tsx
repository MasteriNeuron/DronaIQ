import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { requireAdmin } from "@/lib/admin/server";
import { loadFamilyDirectory } from "../_lib/directory";
import { FamilyHero } from "../_components/FamilyUI";
import { RelationshipsConsole } from "../_components/RelationshipsConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Verification & access · Parent & Guardian Management",
  robots: { index: false, follow: false },
};

export default async function FamilyRelationshipsPage() {
  const ctx = await requireAdmin("/admin/families/relationships", "people.view");
  const directory = await loadFamilyDirectory(ctx.tenantId);
  return (
    <>
      <FamilyHero
        eyebrow={`${ctx.tenantName} · Module 4`}
        title="Verification, access & audit"
        subtitle="Verify guardian-student links with maker-checker controls, review relationship evidence, configure per-category portal access, and inspect audit logs."
        icon={<ShieldCheck className="h-5 w-5" />}
      />
      <RelationshipsConsole role={ctx.role} directory={directory} />
    </>
  );
}
