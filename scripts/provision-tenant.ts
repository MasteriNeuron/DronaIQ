/* Usage:
 *   npm run seed:demo                         # provisions the demo-cbse sandbox
 *   npm run provision -- --config school.json # provisions any school from a JSON config (ProvisionInput)
 * Requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (load with --env-file).
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { demoCbseInput } from "../lib/provisioning/demo";
import { provisionTenant, ProvisionValidationError, type ProvisionInput } from "../lib/provisioning/provision";

async function main() {
  const args = process.argv.slice(2);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  const input: ProvisionInput = args.includes("--demo")
    ? demoCbseInput()
    : JSON.parse(readFileSync(args[args.indexOf("--config") + 1] ?? (() => { throw new Error("pass --demo or --config <file>"); })(), "utf8"));
  const client = createClient(url, key, { auth: { persistSession: false } });
  const id = await provisionTenant(client, input);
  console.log(`Provisioned tenant ${input.slug} (${id})`);
}

main().catch((e) => {
  console.error(e instanceof ProvisionValidationError ? e.message : (e as Error).message);
  process.exit(1);
});
