import type { Metadata } from "next";
import { FileCheck2 } from "lucide-react";
import { requireAdmin } from "@/lib/admin/server";
import { loadFamilyDirectory } from "../_lib/directory";
import { FamilyHero } from "../_components/FamilyUI";
import { ConsentConsole } from "../_components/ConsentConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Consent & communications · Parent & Guardian Management",
  robots: { index: false, follow: false },
};

export default async function FamilyConsentPage() {
  const ctx = await requireAdmin("/admin/families/consent", "people.view");
  const directory = await loadFamilyDirectory(ctx.tenantId);
  return (
    <>
      <FamilyHero
        eyebrow={`${ctx.tenantName} · Module 4 · DPDP & Governance`}
        title="Consent ledger, notices & settings"
        subtitle="Publish versioned consent notices, dispatch digital requests, verify the tamper-evident consent chain, and configure Module 4 governance."
        icon={<FileCheck2 className="h-5 w-5" />}
      />
      <ConsentConsole role={ctx.role} directory={directory} />
    </>
  );
}
