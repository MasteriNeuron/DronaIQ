import { requireAdmin } from "@/lib/admin/server";
import CostsAndPartsConsole from "./CostsAndPartsConsole";

export default async function FacilitiesCostsPage() {
  await requireAdmin("/admin/facilities/costs");
  return <CostsAndPartsConsole />;
}
