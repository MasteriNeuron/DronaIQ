import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { MedicalSubNav } from "./_components/MedicalSubNav";
import "./_styles/medical.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Medical & Student Welfare | DronaIQ",
  description: "Clinical health records, infirmary care, emergency response, student counselling, and safeguarding governance.",
  robots: { index: false, follow: false },
};

export default async function MedicalConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin("/admin/medical");
  return (
    <div className="med-shell">
      <MedicalSubNav />
      {children}
    </div>
  );
}
