// Opens a school offboarding archive (.dqx) into JSON lines. Usage: DQX_PASSPHRASE=… node scripts/open-school-archive.mjs in.dqx out.ndjson
import { readFileSync, writeFileSync } from "node:fs";
import { decryptArchive } from "../lib/offboarding/archive.ts";

const [input, output] = process.argv.slice(2);
if (!input || !output || !process.env.DQX_PASSPHRASE) {
  console.error("usage: DQX_PASSPHRASE=… node scripts/open-school-archive.mjs <archive.dqx> <out.ndjson>");
  process.exit(2);
}
writeFileSync(output, decryptArchive(readFileSync(input), process.env.DQX_PASSPHRASE), { mode: 0o600, flag: "wx" });
