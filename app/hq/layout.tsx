import type { Metadata } from "next";
import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/hq/server";
import { signOutAllAction } from "@/app/(auth)/actions";

export const metadata: Metadata = { title: "Founder HQ", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Defence in depth: the layout and every page call the gate. A non-admin never sees anything but a 404. */
export default async function HqLayout({ children }: { children: React.ReactNode }) {
  const admin = await requirePlatformAdmin();
  return (
    <div className="min-h-dvh bg-adm-canvas text-adm-ink">
      <header className="bg-adm-navy text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <span className="font-display text-lg font-semibold"><span className="text-adm-gold">Drona</span>IQ <span className="text-sm font-normal text-slate-300">Founder HQ</span></span>
          <nav aria-label="HQ" className="flex gap-4 text-sm"><Link href="/hq" className="hover:underline">Overview</Link><Link href="/hq/schools" className="hover:underline">Schools</Link><Link href="/hq/billing" className="hover:underline">Billing</Link><Link href="/hq/support" className="hover:underline">Support</Link><Link href="/hq/groups" className="hover:underline">Groups</Link><Link href="/hq/team" className="hover:underline">Team</Link></nav>
          <span className="ml-auto text-xs text-slate-300">{admin.email}</span>
          <form action={signOutAllAction}><button className="text-xs text-slate-300 underline">Sign out</button></form>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
