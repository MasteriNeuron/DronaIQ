import { requireAdmin } from "@/lib/admin/server";
import PageClient from "./PageClient";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin(`/admin/it-assets/directory/${id}`);
  return <PageClient />;
}
