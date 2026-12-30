import { requireAdmin } from "@/lib/admin/server";
import PageClient from "./PageClient";

export default async function Page() {
  await requireAdmin("/admin/compliance/assessment-workspace");
  return <PageClient />;
}
