import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

export const GET = tenantRoute("transport:read", "transport_compliance", async ({ ctx, svc }) =>
  json((await svc.transport.snapshot(ctx)).assignments));

export const POST = tenantRoute("transport:manage", "transport_compliance", async ({ req, ctx, svc }) => {
  const body = await readJson(req);
  if (body && typeof body === "object" && !Array.isArray(body) && "assignment_id" in body) {
    const { assignment_id, ...patch } = body as Record<string, unknown>;
    if (typeof assignment_id !== "string") return json({ error: "invalid_request" }, 400);
    return json(await svc.transport.updateAssignment(ctx, assignment_id, patch));
  }
  return json(await svc.transport.createAssignment(ctx, body), 201);
});
