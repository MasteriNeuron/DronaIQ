import { trustRoute } from "@/lib/api/trust";
import { json, readJson } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

type P = { trustId: string };
/** Proposes a link. The school's own principal must accept it; nothing is shared until then. */
export const POST = trustRoute<P>(async ({ req, userId, trust, params }) => json({ id: await trust.proposeSchool(userId, params.trustId, S.trustProposeSchema.parse(await readJson(req)).tenant_id) }, 201));
