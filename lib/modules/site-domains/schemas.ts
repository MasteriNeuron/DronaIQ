import { z } from "zod";
export const registerDomain = z.object({ hostname: z.string().trim().min(3).max(253) }).strict();
export const removeDomain = z.object({ reason: z.string().trim().max(200).optional() }).strict();
