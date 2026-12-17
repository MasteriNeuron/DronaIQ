import type { ReactNode } from "react";
import { FileText, LogIn, MessageCircle, Phone } from "lucide-react";
import { whatsappLink } from "@/lib/security/safeHref";
import { SITE_URL } from "@/lib/marketing/site";
import type { PreschoolDesign } from "@/lib/site/preschool/catalog";

/** Bump when public/preschool/chrome.css changes. */
export const PRESCHOOL_CHROME_CSS_VERSION = "1";

export interface PreschoolContact { phone?: string; whatsappNumber?: string; schoolName: string }

/**
 * What surrounds a pre-school design, as on a school site: call, WhatsApp, apply and portal login along the bottom on
 * phones, and round WhatsApp and call buttons on larger screens. The 19 themed designs carry their own WhatsApp and email
 * buttons, so they get no round ones. Aira (passed in as `aira`) sits at the bottom right; round buttons move above it.
 */
export function PreschoolChrome({ design, contact, lang, aira, children, loginHref }: {
  design: PreschoolDesign; contact: PreschoolContact; lang: "en" | "hi"; aira?: ReactNode; children: ReactNode; /** the school's own sign-in page */ loginHref?: string;
}) {
  const themed = design.set === "themed";
  const tel = contact.phone ? `tel:${contact.phone.replace(/[^\d+]/g, "")}` : undefined;
  const wa = whatsappLink(contact.whatsappNumber, `Hello ${contact.schoolName}, I would like to know about admissions.`);
  const item = "flex flex-1 flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-medium whitespace-nowrap";
  return (
    <div className={aira ? "pzx pzx--aira" : "pzx"} lang={lang}>
      <link rel="stylesheet" href={`/preschool/chrome.css?v=${PRESCHOOL_CHROME_CSS_VERSION}`} precedence="default" />
      <div className="pzx-page">{children}</div>
      {!themed && (tel || wa) ? (
        <nav aria-label={`Contact ${contact.schoolName}`} className="pzx-float">
          {wa ? <a href={wa} rel="noopener" className="wa" aria-label="WhatsApp the school"><MessageCircle aria-hidden /></a> : null}
          {tel ? <a href={tel} className="call" aria-label="Call the school"><Phone aria-hidden /></a> : null}
        </nav>
      ) : null}
      {aira}
      <nav aria-label="Quick actions" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] text-fg backdrop-blur md:hidden">
        {tel ? <a href={tel} className={item}><Phone className="h-4 w-4" aria-hidden />Call</a> : null}
        {wa ? <a href={wa} rel="noopener" className={item}><MessageCircle className="h-4 w-4" aria-hidden />WhatsApp</a> : null}
        <a href={themed ? "#admission" : "#admissions"} className={`${item} bg-accent text-on-accent`}><FileText className="h-4 w-4" aria-hidden />Apply</a>
        <a href={loginHref ?? `${SITE_URL}/login`} className={item}><LogIn className="h-4 w-4" aria-hidden />Portal Login</a>
      </nav>
    </div>
  );
}
