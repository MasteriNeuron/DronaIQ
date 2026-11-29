import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import { safeHref } from "@/lib/security/safeHref";
import { BrandWordmark } from "@/components/brand/BrandWordmark";
import type { BlockEnv } from "../types";

export function FooterBlock({ c, env }: { c: BlockContent<"footer">; env: BlockEnv }) {
  const t = (v: Parameters<typeof tr>[0]) => tr(v, env.lang);
  return (
    <footer id="contact" className="mt-10 bg-primary text-on-primary"><div className="site-footer-rule" aria-hidden />
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 md:grid-cols-3">
        {c.transport && (
          <div id="transport"><h2 className="text-lg font-semibold">{env.lang === "hi" ? "परिवहन सुरक्षा" : "Transport Safety"}</h2>
            <p className="mt-2 text-sm opacity-85">{t(c.transport.summary)}</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm opacity-85">{c.transport.safetyPoints.map((p, i) => <li key={i}>{t(p)}</li>)}</ul></div>
        )}
        <div><h2 className="text-lg font-semibold">Contact</h2>
          <address className="mt-2 text-sm not-italic opacity-85">{c.contact.address}
            {c.contact.phone && <><br /><a href={safeHref(`tel:${c.contact.phone}`)}>{c.contact.phone}</a></>}
            {c.contact.email && <><br /><a href={safeHref(`mailto:${c.contact.email}`)}>{c.contact.email}</a></>}</address>
          {c.contact.mapUrl && <a className="mt-2 inline-block text-sm underline" href={safeHref(c.contact.mapUrl)} rel="noopener">Open in maps</a>}
        </div>
        <div><h2 className="text-lg font-semibold">Legal</h2>
          <ul className="mt-2 space-y-1 text-sm opacity-85">{c.legalLinks.map((l, i) => <li key={i}><a href={safeHref(l.href)}>{t(l.label)}</a></li>)}
            {c.social.map((s) => <li key={s.label}><a href={safeHref(s.href)} rel="noopener">{s.label}</a></li>)}</ul></div>
      </div>
      <div className="border-t border-white/15 px-4 py-4 text-center text-xs opacity-80">
        © {new Date().getFullYear()} {env.tenantName}
        <span className="mx-2">·</span>
        <a href="https://dronaiq.in" rel="noopener" className="inline-flex items-center gap-1 align-middle">Powered by <BrandWordmark size="sm" onDark /></a>
      </div>
    </footer>
  );
}
