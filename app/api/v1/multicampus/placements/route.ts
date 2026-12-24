import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

/** First placement of a student on a campus. Moving a placed student is a transfer request. */
export const POST = tenantRoute("campus:request", "core.multicampus", async ({ req, ctx, svc }) => json({ id: await svc.multicampus.placeStudent(ctx, S.placementSchema.parse(await readJson(req))) }, 201));
