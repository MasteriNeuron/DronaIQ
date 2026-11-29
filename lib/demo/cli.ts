import { randomBytes } from "node:crypto";
import { DEMO_SLUG } from "./nalanda";

export interface SeedArgs { confirmed: boolean; runOpsScan: boolean; slug: string }

/** Only the demo school can be seeded: a different --slug is refused outright, and nothing is written without --confirm-demo-seed. */
export function parseSeedArgs(argv: readonly string[]): SeedArgs {
  const known = new Set(["--confirm-demo-seed", "--run-ops-scan"]);
  let slug = DEMO_SLUG;
  for (const a of argv) {
    if (a.startsWith("--slug=")) slug = a.slice("--slug=".length);
    else if (!known.has(a)) throw new Error(`Unknown option ${a}. Use --confirm-demo-seed and optionally --run-ops-scan.`);
  }
  if (slug !== DEMO_SLUG) throw new Error(`Refusing to seed "${slug}": only the clearly marked demo school "${DEMO_SLUG}" can be seeded.`);
  return { confirmed: argv.includes("--confirm-demo-seed"), runOpsScan: argv.includes("--run-ops-scan"), slug };
}

/** A fresh password for a newly created demo user. It is printed once at the end of the run and never stored in the repository. */
export const newDemoPassword = () => `${randomBytes(12).toString("base64url")}!9a`;
