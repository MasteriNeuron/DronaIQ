import { runAdms } from "@/core/wiring";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ tenantSlug: string }> };

/** ADMS heartbeat / command poll. DronaIQ never issues device commands, so the answer is always OK. */
export async function GET(request: Request, { params }: Ctx) { return runAdms(request, (await params).tenantSlug, "getrequest"); }
