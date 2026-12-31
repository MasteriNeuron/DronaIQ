import { trustRoute } from "@/lib/api/trust";
import { json } from "@/lib/api/errors";

export const GET = trustRoute(async ({ userId, trust }) => json({ items: await trust.mine(userId) }));
