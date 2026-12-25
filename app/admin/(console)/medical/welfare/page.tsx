import { requireAdmin } from "@/lib/admin/server";
import { WelfareConsole } from "./WelfareConsole";

export const dynamic = "force-dynamic";

export default async function WelfarePage() {
  await requireAdmin("/admin/medical/welfare");
  return <WelfareConsole />;
}
