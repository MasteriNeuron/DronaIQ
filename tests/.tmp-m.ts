import { createDb } from "./db/harness";
import { readFileSync } from "node:fs";
const t0 = Date.now();
const db = await createDb();
console.log("migrations ok", Date.now() - t0, "ms");
try { await db.exec(readFileSync("supabase/pending/20261217000061_authz_governance.sql", "utf8")); console.log("061 ok"); }
catch (e) { console.log("061 FAILED:", (e as Error).message, (e as { position?: string }).position); }
