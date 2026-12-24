import { requireAdmin } from "@/lib/admin/server";
import { StudentsTransportConsole } from "./StudentsTransportConsole";

export default async function TransportStudentsPage() {
  await requireAdmin("/admin/transport/students");
  return <StudentsTransportConsole />;
}
