import { requireAdmin } from "@/lib/admin/server";
import PreventiveConsole from "./PreventiveConsole";

export default async function FacilitiesPreventivePage() {
  await requireAdmin("/admin/facilities/preventive");
  return <PreventiveConsole />;
}
