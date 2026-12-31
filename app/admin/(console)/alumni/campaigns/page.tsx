import { requireAdmin } from "@/lib/admin/server";
import CampaignsConsole from "./CampaignsConsole";

export default async function AlumniCampaignsPage() {
  await requireAdmin("/admin/alumni/campaigns");
  return <CampaignsConsole />;
}
