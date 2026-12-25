import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { IamSubNav } from "./_components/IamSubNav";
import "./_styles/iam.css";

export const metadata: Metadata = {
  title: "Identity & Access Management · DronaIQ",
  robots: { index: false, follow: false },
};

export default async function IamLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireAdmin("/admin/iam");
  return (
    <div className="iam-shell">
      <a href="#iam-content" className="iam-skip-link">
        Skip to IAM workspace
      </a>
      <header className="iam-hero">
        <div className="iam-hero-row">
          <div>
            <span className="iam-kicker">Module 27 · Identity &amp; Access Management</span>
            <h1 className="iam-hero-title">Identity, Roles &amp; Governance Console</h1>
            <p className="iam-hero-sub">
              Authoritative access lifecycle for {ctx.tenantName}. All role ranks, campus scopes,
              separation-of-duties rules, and MFA requirements are enforced server-side.
            </p>
          </div>
          <div className="iam-hero-actions">
            <span className="iam-pill iam-pill-gold">School: {ctx.tenantName}</span>
            <span className="iam-pill iam-pill-neutral">Session Role: {ctx.role}</span>
          </div>
        </div>
      </header>
      <IamSubNav />
      <section id="iam-content" className="iam-stack" aria-label="IAM workspace content">
        {children}
      </section>
    </div>
  );
}
