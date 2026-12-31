import { createHash, randomBytes } from "node:crypto";

/** A family link token: 32 random bytes, shown once. Only its SHA-256 is stored, so a database read cannot open anyone's application. */
export const newApplicantToken = () => randomBytes(32).toString("base64url");
export const hashApplicantToken = (token: string) => createHash("sha256").update(token).digest("hex");
