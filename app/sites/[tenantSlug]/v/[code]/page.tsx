import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { requireSiteContext } from "@/lib/site/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCredentialsService } from "@/lib/modules/credentials/service";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import raw from "./verify.module.css";
import { classText } from "@/lib/text/classLabel";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Card check", robots: { index: false, follow: false }, referrer: "no-referrer" };
const styles = raw as Record<string, string>;
const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });

const VIEW = {
  valid: { icon: "✓", en: "VALID", hi: "मान्य", tone: "good" },
  expired: { icon: "!", en: "EXPIRED", hi: "अवधि समाप्त", tone: "warn" },
  not_yet_valid: { icon: "!", en: "NOT YET VALID", hi: "अभी मान्य नहीं", tone: "warn" },
  revoked: { icon: "✕", en: "NOT VALID", hi: "अमान्य", tone: "bad" },
  lost: { icon: "✕", en: "REPORTED LOST", hi: "खोया हुआ कार्ड", tone: "bad" },
  unknown: { icon: "?", en: "NOT FOUND", hi: "कार्ड नहीं मिला", tone: "none" },
} as const;

/** What a phone shows after scanning the QR on a card. No login. It names the person and class only; no phone, address or ID numbers. */
export default async function VerifyCardPage({ params }: { params: Promise<{ tenantSlug: string; code: string }> }) {
  const { tenantSlug, code } = await params;
  const site = await requireSiteContext(tenantSlug);
  const h = await headers();
  const rl = limiter.check(`verify-page:${site.tenant.id}:${getClientIp(h)}`);
  if (!rl.allowed) notFound();
  const out = await createCredentialsService(createAdminClient()).publicVerify(site.tenant.id, code.slice(0, 20));
  const v = VIEW[out.verdict as keyof typeof VIEW] ?? VIEW.unknown;
  const who = out.subject;
  const cardNo = code.slice(0, 20).replace(/[^0-9A-Za-z]/g, "");
  return (
    <main className={styles.page}>
      <section aria-live="polite" className={`${styles.panel} ${styles[v.tone]}`}>
        <div className={styles.top}>
          <div aria-hidden="true" className={styles.icon}>{v.icon}</div>
          <h1 className={styles.word}>{v.en}</h1>
          <p className={styles.wordHi}>{v.hi}</p>
        </div>
        <div className={styles.body}>
          <p className={styles.school}>{site.tenant.name}</p>
          {who ? (
            <>
              <p className={styles.who}>{who.name}</p>
              <p className={styles.role}>{[who.role_label, who.class_label ? `${classText(who.class_label)}` : null].filter(Boolean).join(" · ")}</p>
            </>
          ) : (
            <p className={styles.note}>{out.verdict === "unknown" ? "This card cannot be confirmed." : "Do not accept this card."} Please check with the school office. / कृपया स्कूल कार्यालय से पूछें।</p>
          )}
          <p className={styles.no}>Card no. {cardNo}</p>
        </div>
      </section>
    </main>
  );
}
