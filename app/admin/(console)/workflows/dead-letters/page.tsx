import { requireAdmin } from "@/lib/admin/server";
import DeadLettersConsole from "./DeadLettersConsole";

export default async function WorkflowDeadLettersPage() {
  await requireAdmin("/admin/workflows/dead-letters");
  return <DeadLettersConsole />;
}
