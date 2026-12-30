import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCampusAccess } from "@/lib/modules/multicampus/access";
import { describeCampusMode } from "./_lib/helpers";
import { MulticampusSubNav } from "./_components/MulticampusSubNav";
import "./_styles/multicampus.css";

export const metadata: Metadata = {
  title: "Multi-Campus & Trust Governance · DronaIQ",
  robots: { index: false, follow: false },
};

export default async function MulticampusLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireAdmin("/admin/multicampus");
  let modeInfo = {
    label: "Scope check pending",
    tone: "neutral" as const,
    isException: false,
    explanation: "Campus scope is evaluated server-side on every request.",
  };
  try {
    const access = await getCampusAccess(createAdminClient(), ctx.tenantId, ctx.userId);
    modeInfo = describeCampusMode(access) as typeof modeInfo;
  } catch {
    // Graceful fallback if DB is unreachable during static analysis
  }

  return (
    <div className="mc-shell">
      <a href="#mc-content" className="mc-skip-link">
        Skip to Multi-Campus workspace
      </a>
      <header className="mc-hero">
        <div className="mc-hero-row">
          <div>
            <span className="mc-kicker">Module 28 · Multi-Campus &amp; Trust Governance</span>
            <h1 className="mc-hero-title">Multi-Campus &amp; Trust Administration</h1>
            <p className="mc-hero-sub">
              Campus lifecycle, staff/student scope boundaries, cross-campus governance, and
              privacy-preserving trust reporting for {ctx.tenantName}.
            </p>
          </div>
          <div className="mc-hero-badges">
            <span className="mc-pill mc-pill-gold">School: {ctx.tenantName}</span>
            <span className={`mc-pill mc-pill-${modeInfo.tone}`}>{modeInfo.label}</span>
          </div>
        </div>
      </header>
      {modeInfo.isException ? (
        <div className="mc-banner mc-banner-warn" role="alert">
          <div>
            <div className="mc-banner-title">Campus Scope Exception: {modeInfo.label}</div>
            <div>{modeInfo.explanation}</div>
          </div>
        </div>
      ) : null}
      <MulticampusSubNav />
      <section id="mc-content" className="mc-stack" aria-label="Multi-Campus workspace">
        {children}
      </section>
    </div>
  );
}
