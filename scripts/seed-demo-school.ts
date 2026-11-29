/* Usage: npm run seed:demo:school -- --confirm-demo-seed [--run-ops-scan]
 * Needs NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY in .env.local.
 * Seeds "Nalanda Public Academy (Demo)" (slug nalanda-demo) with connected sample data. Safe to run again: rows have fixed ids, so a re-run
 * updates the same rows. It refuses any school that is not the marked demo and writes nothing without --confirm-demo-seed. */
import { createClient } from "@supabase/supabase-js";
import { newDemoPassword, parseSeedArgs } from "../lib/demo/cli";
import { readSeedEnv } from "./seed-env";
import { DEMO_NAME, DEMO_SLUG } from "../lib/demo/nalanda";
import { runDemoSeed, type SeedAuth, type SeedDb } from "../lib/demo/runSeed";

async function main() {
  const args = parseSeedArgs(process.argv.slice(2));
  const { url, serviceKey } = readSeedEnv(process.env);
  if (!args.confirmed) {
    console.log(`Dry run. This would seed "${DEMO_NAME}" (${DEMO_SLUG}) on ${new URL(url).host}.\nNothing was written. Re-run with --confirm-demo-seed to write.`);
    return;
  }
  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const fail = (what: string, e: { message: string } | null) => { if (e) throw new Error(`${what}: ${e.message}`); };

  const db: SeedDb = {
    async upsert(table, rows, onConflict) { for (let i = 0; i < rows.length; i += 200) fail(`upsert ${table}`, (await sb.from(table).upsert(rows.slice(i, i + 200), { onConflict })).error); },
    async insertIgnore(table, rows, onConflict) { for (let i = 0; i < rows.length; i += 200) fail(`insert ${table}`, (await sb.from(table).upsert(rows.slice(i, i + 200), { onConflict, ignoreDuplicates: true })).error); },
    async select(table, match) { let q = sb.from(table).select("*"); for (const [k, v] of Object.entries(match)) q = q.eq(k, v as string); const { data, error } = await q; fail(`select ${table}`, error); return (data ?? []) as Record<string, unknown>[]; },
    rpc: (fn, a) => sb.rpc(fn, a),
  };

  const passwords: Record<string, string> = {};
  const auth: SeedAuth = {
    async ensureUser(email, fullName) {
      for (let page = 1; page <= 20; page++) {
        const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 }); fail("list users", error);
        const hit = data.users.find((u) => u.email?.toLowerCase() === email);
        if (hit) return { id: hit.id, created: false };
        if (data.users.length < 200) break;
      }
      const password = process.env.DEMO_SEED_PASSWORD || newDemoPassword();
      const { data, error } = await sb.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
      fail(`create ${email}`, error); passwords[email] = password;
      return { id: data.user!.id, created: true };
    },
  };

  const r = await runDemoSeed({ db, auth, runOpsScan: args.runOpsScan, log: (l) => console.log(l) });
  console.log(`\nSeeded ${DEMO_NAME} (${DEMO_SLUG}), tenant ${r.tenantId}.`);
  console.log("Demo logins (shown once; existing users keep their current password):");
  for (const u of r.users) console.log(`  ${u.role.padEnd(10)} ${u.email}  ${passwords[u.email] ?? "(already existed: password unchanged)"}`);
  if (r.opsScan) console.log(`\nOperational scan: ${r.opsScan.state}, score ${r.opsScan.score ?? "not scored"}, ${r.opsScan.alerts} review prompts.`);
  else console.log("\nTip: add --run-ops-scan to compute the first campus health snapshot now.");
}

main().catch((e) => { console.error((e as Error).message); process.exit(1); });
