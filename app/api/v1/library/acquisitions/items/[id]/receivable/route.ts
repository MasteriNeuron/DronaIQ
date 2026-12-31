import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { deskCtx, deskFor } from "@/lib/modules/library/desk-http";

/** The delivery lines (Module 17) that can still be received into stock for this book, with accepted, rejected and already-received counts. */
export const GET = tenantRoute<{ id: string }>("campus_life:manage", "core.campus_life", async ({ req, ctx, params }) => json(await deskFor(req).acquisitions.receivable(deskCtx(ctx), params.id)));
