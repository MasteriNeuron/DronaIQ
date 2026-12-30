import { requireAdmin } from "@/lib/admin/server";
import RegistrationsConsole from "./RegistrationsConsole";

export default async function EventsRegistrationsPage() {
  await requireAdmin("/admin/events/registrations");
  return <RegistrationsConsole />;
}
