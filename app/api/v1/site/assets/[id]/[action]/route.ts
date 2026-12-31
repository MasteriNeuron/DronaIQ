import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";
import { createRuntimeAssetService } from "@/lib/modules/site-assets/runtime";

const Note = z.object({ note: z.string().trim().max(500).optional(), reason: z.string().trim().max(500).optional(), alt_text: z.string().max(300).nullish(), caption: z.string().max(500).nullish(), replacement_id: z.string().uuid().optional() }).strict();

/** complete, update, submit, approve, reject, withdraw, archive, replace, usage, delete-preview, delete, read-link, refresh-consent. */
export const POST = tenantRoute<{ id: string; action: string }>("console:website.manage", "core.rbac", async ({ req, ctx, params }) => {
  const id = z.string().uuid().parse(params.id);
  const svc = createRuntimeAssetService();
  const who = { tenantId: ctx.tenantId, userId: ctx.userId };
  const b = Note.parse(await readJson(req).catch(() => ({})));
  switch (params.action) {
    case "complete": return json(await svc.completeUpload(who, id));
    case "update": await svc.updateMeta(who, id, b.alt_text ?? null, b.caption ?? null); return json({ ok: true });
    case "submit": await svc.submit(who, id); return json({ ok: true });
    case "approve": await svc.approve(who, id, b.note); return json({ ok: true, publishing: "queued" });
    case "reject": await svc.reject(who, id, z.string().min(3).parse(b.note)); return json({ ok: true });
    case "withdraw": await svc.withdraw(who, id, z.string().min(3).parse(b.reason)); return json({ ok: true });
    case "archive": await svc.archive(who, id, b.reason); return json({ ok: true });
    case "replace": return json({ pages_to_update: await svc.replace(who, id, z.string().uuid().parse(b.replacement_id)) });
    case "usage": return json({ references: await svc.usage(who, id) });
    case "delete-preview": return json(await svc.deletePreview(who, id));
    case "delete": await svc.remove(who, id); return json({ ok: true });
    case "read-link": return json(await svc.readLink(who, id), 200, { "Cache-Control": "no-store" });
    case "refresh-consent": return json({ consent_state: await svc.refreshConsent(who, id) });
    default: throw new ApiError(404, "not_found");
  }
});
