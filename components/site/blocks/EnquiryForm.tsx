import { whatsappLink } from "@/lib/security/safeHref";
import { DemoEnquiry } from "../DemoEnquiry";
import type { BlockEnv } from "../types";

/**
 * The admission enquiry form (posts to /api/enquiry), shared by the admissions block and the contact section. On the
 * demo school it is the demo enquiry; schools without the admissions add-on get no form.
 */
export function EnquiryForm({ env, classes, variant = "block" }: { env: BlockEnv; classes: string[]; variant?: "block" | "studio" }) {
  if (env.demo) return <DemoEnquiry />;
  if (!env.canEnquire) return null;
  const wa = whatsappLink(env.whatsappNumber, `Hello ${env.tenantName}, I would like to know about admissions.`);
  const studio = variant === "studio";
  const input = studio ? undefined : "mt-1 w-full rounded-md border border-line bg-surface p-2";
  const label = studio ? "fl" : "block text-sm";
  return (
    <form method="post" action="/api/enquiry" className={studio ? undefined : "surface-recessed space-y-3 p-6"}>
      {env.sitePrefix && env.tenantSlug ? <input type="hidden" name="school" value={env.tenantSlug} /> : null}
      <h3 className={studio ? undefined : "text-lg font-semibold"}>{env.lang === "hi" ? "प्रवेश पूछताछ" : "Enquire now"}</h3>
      {env.enquiryStatus === "sent" && <p role="status" className="rounded bg-accent/20 p-2 text-sm">Thank you. We will call you shortly.</p>}
      {env.enquiryStatus === "invalid" && <p role="alert" className="rounded bg-red-100 p-2 text-sm text-red-900">Please check the details and try again.</p>}
      <label className={label}>Parent name<input name="parentName" required maxLength={80} autoComplete="name" className={input} /></label>
      <label className={label}>Mobile number<input name="phone" required inputMode="tel" autoComplete="tel" pattern="[+0-9 \-]{10,15}" className={input} /></label>
      <label className={label}>Child&apos;s name<input name="childName" required maxLength={80} className={input} /></label>
      <label className={label}>Class applying for
        <select name="classApplying" required className={input}>{(classes.length ? classes : ["Nursery", "KG", "I", "VI", "IX", "XI"]).map((x) => <option key={x}>{x}</option>)}</select></label>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      <p className="text-xs text-muted">By submitting you consent to {env.tenantName} contacting you about admissions. Details are used for this purpose only.</p>
      <div className="flex flex-wrap gap-3">
        <button className={studio ? "send" : "site-btn dq-press"}>Submit enquiry</button>
        {wa && <a href={wa} rel="noopener" className="dq-press rounded-full border border-line px-5 py-2">Chat on WhatsApp</a>}
      </div>
    </form>
  );
}
