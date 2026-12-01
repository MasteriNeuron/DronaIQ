import { INDEXABLE_ROUTES } from "@/lib/seo/registry";
import { canonicalUrl } from "@/lib/seo/platform";
import { buildIndexNowPayload, submitIndexNow } from "@/lib/seo/indexnow";

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const targets = args.filter((a) => a !== "--dry-run");
  const urls = targets.length > 0 ? targets : INDEXABLE_ROUTES.map((r) => canonicalUrl(r.path));

  if (dryRun) {
    const payload = buildIndexNowPayload({ urls });
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          host: payload.host,
          submittedCount: payload.urlList.length,
          sampleUrls: payload.urlList.slice(0, 5),
        },
        null,
        2,
      ),
    );
    return;
  }

  const result = await submitIndexNow(urls);
  console.log(JSON.stringify(result, null, 2));
  if (!result.accepted) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
