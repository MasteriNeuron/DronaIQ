import { Bell, GraduationCap, Home, LogIn, MessageCircle, Phone } from "lucide-react";
import type { LoadedSite } from "@/lib/site/load";
import { whatsappLink } from "@/lib/security/safeHref";
import { SITE_URL } from "@/lib/marketing/site";
import { siteHref, schoolLoginHref } from "./types";

/**
 * The phone dock: a floating glass bar in the school's own colours, with Apply as the raised centre button. Phones only
 * (hidden from 768px); plain links, no client script. Looks in public/site-layouts/base.css ("Phone dock").
 */
export function PhoneDock({ site }: { site: LoadedSite }) {
  const header = site.header?.content as { phone?: string; whatsappNumber?: string } | undefined;
  const tel = header?.phone ? `tel:${header.phone.replace(/[^\d+]/g, "")}` : undefined;
  const wa = whatsappLink(header?.whatsappNumber ?? site.env.whatsappNumber, `Hello ${site.env.tenantName}, I would like to know about admissions.`);
  const hi = site.env.lang === "hi";
  const item = (href: string, label: string, Icon: typeof Phone, extra?: { rel?: string; current?: boolean }) => (
    <li><a href={href} rel={extra?.rel} aria-current={extra?.current ? "page" : undefined}><Icon aria-hidden /><span>{label}</span></a></li>
  );
  return (
    <nav aria-label={hi ? "त्वरित कार्य" : "Quick actions"} className="site-dock md:hidden">
      <ul>
        {item(siteHref(site.env, "/"), hi ? "होम" : "Home", Home, { current: (site.page?.slug ?? "") === "" })}
        {tel ? item(tel, hi ? "कॉल" : "Call", Phone) : item(siteHref(site.env, "/#notices"), hi ? "सूचनाएँ" : "Notices", Bell)}
        <li className="site-dock-main"><a href={siteHref(site.env, "/#admissions")}><span className="site-dock-orb"><GraduationCap aria-hidden /></span><span>{hi ? "आवेदन" : "Apply"}</span></a></li>
        {wa ? item(wa, "WhatsApp", MessageCircle, { rel: "noopener" }) : item(siteHref(site.env, "/#contact"), hi ? "संपर्क" : "Contact", MessageCircle)}
        {item(schoolLoginHref(site.env, SITE_URL), hi ? "लॉगिन" : "Login", LogIn)}
      </ul>
    </nav>
  );
}
