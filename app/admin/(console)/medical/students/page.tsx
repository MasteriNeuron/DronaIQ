import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin/server";
import { StudentMedicalConsole } from "./StudentMedicalConsole";

export const dynamic = "force-dynamic";

export default async function StudentMedicalPage() {
  await requireAdmin("/admin/medical/students");
  return (
    <Suspense fallback={<div className="med-skeleton med-u-47"/>}>
      <StudentMedicalConsole />
    </Suspense>
  );
}
