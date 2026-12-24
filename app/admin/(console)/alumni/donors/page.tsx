import { requireAdmin } from "@/lib/admin/server";
import DonorsConsole from "./DonorsConsole";

export default async function AlumniDonorsPage() {
  await requireAdmin("/admin/alumni/donors");
  return <DonorsConsole />;
}
