/* Usage: npx tsx scripts/refresh-demo-sql.ts > refresh.sql
 * Prints idempotent SQL that updates the EXISTING demo-cbse site blocks to the current flagship template content.
 * Non-destructive: only site_blocks.content/variant for demo-cbse change; pages, disclosures, media, members and data stay. */
import { buildProvisionPayload } from "../lib/provisioning/provision";
import { demoCbseInput } from "../lib/provisioning/demo";

const p = buildProvisionPayload(demoCbseInput());
const q = (s: string) => `$dq$${s}$dq$`;
const T = `(select id from public.tenants where slug = 'demo-cbse' and coalesce((brand_config->>'demo')::boolean, false))`;
const out: string[] = [];
for (const b of p.global_blocks) out.push(`update public.site_blocks set variant = ${b.variant ? q(b.variant) : "null"}, content = ${q(JSON.stringify(b.content))}::jsonb where tenant_id = ${T} and page_id is null and block_type = ${q(b.block_type)};`);
for (const pg of p.pages) for (const b of pg.blocks) out.push(`update public.site_blocks set variant = ${b.variant ? q(b.variant) : "null"}, content = ${q(JSON.stringify(b.content))}::jsonb where tenant_id = ${T} and page_id is not null and block_type = ${q(b.block_type)};`);
console.log(out.join("\n"));
