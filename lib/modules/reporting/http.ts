import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createReportingService, type ReportFile } from "./service";

export const reportingFor = () => createReportingService(createAdminClient() as never);
export const ctxOf = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });
export const queryOf = (req: Request): Record<string, string | undefined> => Object.fromEntries(new URL(req.url).searchParams.entries());
export const fileResponse = (f: ReportFile): Response => new Response(new Uint8Array(f.body), { headers: { "Content-Type": f.contentType, "Content-Disposition": `attachment; filename="${f.filename}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
