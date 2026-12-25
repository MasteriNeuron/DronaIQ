import { requireAdmin } from "@/lib/admin/server";
import TasksConsole from "./TasksConsole";

export default async function WorkflowTasksPage() {
  await requireAdmin("/admin/workflows/tasks");
  return <TasksConsole />;
}
