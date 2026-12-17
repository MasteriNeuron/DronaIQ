import type { Metadata } from "next";
import { Badge } from "@/components/admin/ui";
import { NavLinks } from "@/components/admin/NavLinks";
import { ConsoleDock } from "@/components/admin/ConsoleDock";
import { peekAdmin } from "@/lib/admin/server";
import Link from "next/link";
import { navFor, portalLinkFor, ROLE_LABEL } from "@/lib/admin/roles";
import { signOutAction } from "./actions";

export const metadata: Metadata = { title: "School admin", robots: { index: false, follow: false } };

/**
 * The shell never decides access: every page calls requireAdmin() itself (so a redirect keeps that page's own `next`).
 * When there is no valid admin session this renders children only, and the page redirects to /admin/login.
 */
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const ctx = await peekAdmin();
  if (!ctx) return <>{children}</>;
  const items = navFor(ctx.role, ctx.designation).map((n) => ({ href: n.href.replace(/^\/admin/, "/dashboard"), label: n.label, icon: n.icon, locked: n.plugins.length > 0 && !n.plugins.some((p) => ctx.active.has(p)) }));
  const portal = portalLinkFor(ctx.role);
  /** The school's public website (opens in a new tab). */
  const siteUrl = `/s/${encodeURIComponent(ctx.tenantSlug)}`;
  return (
    <div className="min-h-dvh bg-adm-canvas text-adm-ink lg:grid lg:grid-cols-[15rem_1fr]">
      <a href="#main" className="skip-link">Skip to content</a>
      <aside className="bg-adm-navy text-white lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto">
        <div className="flex items-center justify-between gap-3 px-4 py-3 lg:block lg:py-5">
          <div>
            <div className="font-display text-lg font-semibold tracking-tight"><span className="text-adm-gold">Drona</span>IQ</div>
            <div className="mt-0.5 max-w-[14rem] truncate text-xs text-slate-300" data-testid="tenant-name">{ctx.tenantName}</div>
          </div>
          <div className="flex items-center gap-2 lg:mt-3">
            <Badge tone="gold">{ROLE_LABEL[ctx.role]}</Badge>
            <form action={signOutAction}><button type="submit" className="rounded-md px-2 py-1 text-xs text-slate-300 underline-offset-2 hover:text-white hover:underline">Sign out</button></form>
          </div>
        </div>
        {/* on a phone the dock below replaces the sidebar list */}
        <div className="hidden lg:block"><NavLinks items={items} /></div>
        <div className="hidden border-t border-white/10 px-4 pt-3 lg:block">
          <a href={siteUrl} target="_blank" rel="noopener" className="flex items-center justify-between rounded-md px-2 py-2 text-sm text-slate-200 transition-colors hover:bg-white/10 hover:text-white">
            View your website<span aria-hidden className="text-adm-gold">↗</span>
          </a>
        </div>
        {portal ? (
          <div className="hidden px-4 pb-3 lg:block">
            <Link href={portal.href} className="flex items-center justify-between rounded-md px-2 py-2 text-sm text-slate-200 transition-colors hover:bg-white/10 hover:text-white">
              {portal.label}<span aria-hidden className="text-adm-gold">→</span>
            </Link>
          </div>
        ) : null}
      </aside>
      <main id="main" className="min-w-0 px-4 py-5 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      <ConsoleDock items={items.map(({ href, label, locked }) => ({ href, label, locked }))} portal={portal} website={siteUrl} tenantName={ctx.tenantName} roleLabel={ROLE_LABEL[ctx.role]} />
    </div>
  );
}
