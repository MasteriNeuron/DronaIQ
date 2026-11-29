import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
const BOOT = readFileSync("tests/db/harness.ts","utf8").match(/const BOOTSTRAP = `([\s\S]*?)`;/)[1];
const db = new PGlite(); await db.exec(BOOT);
for (const f of readdirSync("supabase/migrations").filter(n=>n.endsWith(".sql")).sort()) {
  try { await db.exec(readFileSync("supabase/migrations/"+f,"utf8")); console.log("ok", f); } catch(e){ console.log("FAIL", f, e.message); process.exit(1); }
}
