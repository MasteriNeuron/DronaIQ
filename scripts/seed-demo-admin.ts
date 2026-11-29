/* Usage: npm run seed:demo:admin   (needs NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DEMO_ADMIN_PASSWORD in .env.local)
 * Creates or updates principal@demo-cbse.dronaiq.in, links it to demo-cbse as principal, and sets the sample UPI VPA. Safe to re-run. */
import { createClient } from "@supabase/supabase-js";
import { DEMO_UPI, seedDemoAdmin, validateSeedInput, type SeedClient } from "../lib/ops/seedDemoAdmin";

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  const input = validateSeedInput(process.env);
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const r = await seedDemoAdmin(client as unknown as SeedClient, input);
  console.log(`${r.created ? "Created" : "Updated"} demo principal ${input.email} (password from DEMO_ADMIN_PASSWORD, not shown).`);
  console.log(`Linked to demo-cbse as principal. UPI: ${DEMO_UPI.upi_vpa} / ${DEMO_UPI.payee_name}.`);
  if (!r.entitlementEnabled) console.warn("Warning: fee_recovery is not enabled for demo-cbse, so the QR generator will be locked.");
}

main().catch((e) => { console.error((e as Error).message); process.exit(1); });
