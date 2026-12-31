import { requireAdmin } from "@/lib/admin/server";
import GroupsConsole from "./GroupsConsole";

export default async function AlumniGroupsPage() {
  await requireAdmin("/admin/alumni/groups");
  return <GroupsConsole />;
}
