import { trustRoute } from "@/lib/api/trust";
import { json, readJson } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

type P = { trustId: string };
/** Trust admins and analysts. Owners change only through a request that another owner approves. */
export const POST = trustRoute<P>(async ({ req, userId, trust, params }) => { await trust.setMember(userId, params.trustId, S.trustMemberSchema.parse(await readJson(req))); return json({ ok: true }); });
