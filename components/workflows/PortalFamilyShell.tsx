import type { ReactNode } from "react";
import type { PortalLink } from "@/lib/portals/families";

/**
 * The shell every portal family shares: the school, the person's roles, and every portal those roles open. Nothing
 * here is hard-coded per role; the caller passes what lib/portals/families.ts resolved for this person.
 */
export function PortalFamilyShell({ school, title, subtitle, roles, portals, current, children }: {
  school: string; title: string; subtitle?: string; roles: { label: string; kind: string }[]; portals: PortalLink[]; current: string; children: ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-adm-canvas text-adm-ink">
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="bg-adm-navy text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="min-w-0">
            <p className="text-xs text-white/70">{school}</p>
            <h1 className="font-display text-xl font-semibold tracking-tight">{title}</h1>
            {subtitle ? <p className="text-sm text-white/80">{subtitle}</p> : null}
          </div>
          <ul className="flex flex-wrap gap-1.5" aria-label="Your roles">
            {roles.map((r, i) => <li key={i} className={`rounded-full px-2.5 py-0.5 text-xs ${r.kind === "grant" ? "bg-amber-300 text-adm-navy" : "bg-white/15 text-white"}`}>{r.label}</li>)}
          </ul>
        </div>
        <nav aria-label="Your portals" className="border-t border-white/10">
          <ul className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 py-2 text-sm">
            {portals.map((p) => (
              <li key={p.key} className="shrink-0">
                <a href={p.href} aria-current={p.key === current ? "page" : undefined} className={`inline-flex rounded-lg px-3 py-1.5 ${p.key === current ? "bg-white text-adm-navy" : "text-white/85 hover:bg-white/10"}`}>{p.label}</a>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main id="main" className="mx-auto grid max-w-6xl gap-4 px-4 py-6">{children}</main>
    </div>
  );
}
