import { requireAdmin } from "@/lib/admin/server";
import ProfilesConsole from "./ProfilesConsole";

export default async function AlumniProfilesPage() {
  await requireAdmin("/admin/alumni/profiles");
  return <ProfilesConsole />;
}
