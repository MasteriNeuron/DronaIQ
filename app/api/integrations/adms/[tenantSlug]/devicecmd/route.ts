import { runAdms } from "@/core/wiring";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ tenantSlug: string }> };

/** ADMS command acknowledgements; accepted and ignored. */
export async function POST(request: Request, { params }: Ctx) { return runAdms(request, (await params).tenantSlug, "devicecmd"); }
