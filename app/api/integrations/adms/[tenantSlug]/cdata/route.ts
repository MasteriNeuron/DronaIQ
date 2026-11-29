import { runAdms } from "@/core/wiring";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ tenantSlug: string }> };

/** eSSL / ZKTeco ADMS push: GET = handshake, POST ?table=ATTLOG = attendance logs. Device is configured with this URL (token in ?token=). */
export async function GET(request: Request, { params }: Ctx) { return runAdms(request, (await params).tenantSlug, "cdata"); }
export async function POST(request: Request, { params }: Ctx) { return runAdms(request, (await params).tenantSlug, "cdata"); }
