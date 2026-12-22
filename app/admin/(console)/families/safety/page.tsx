import type { Metadata } from "next";
import { PhoneCall } from "lucide-react";
import { requireAdmin } from "@/lib/admin/server";
import { loadFamilyDirectory } from "../_lib/directory";
import { FamilyHero } from "../_components/FamilyUI";
import { SafetyConsole } from "../_components/SafetyConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Emergency & pickup · Parent & Guardian Management",
  robots: { index: false, follow: false },
};

export default async function FamilySafetyPage() {
  const ctx = await requireAdmin("/admin/families/safety", "people.view");
  const directory = await loadFamilyDirectory(ctx.tenantId);
  return (
    <>
      <FamilyHero
        eyebrow={`${ctx.tenantName} · Module 4 · Campus Safety`}
        title="Emergency contacts & pickup authorization"
        subtitle="Maintain prioritized emergency contact trees, approve authorized pickup persons, and run real-time gate release checks."
        icon={<PhoneCall className="h-5 w-5" />}
      />
      <SafetyConsole directory={directory} />
    </>
  );
}
