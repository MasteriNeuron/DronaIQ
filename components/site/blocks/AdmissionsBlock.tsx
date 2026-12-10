import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import { whatsappLink } from "@/lib/security/safeHref";
import type { BlockEnv } from "../types";
import { DemoEnquiry } from "../DemoEnquiry";

export function AdmissionsBlock({ c, env }: { c: BlockContent<"admissions">; env: BlockEnv }) {
  const t = (v: Parameters<typeof tr>[0]) => tr(v, env.lang);
  const wa = whatsappLink(env.whatsappNumber, `Hello ${env.tenantName}, I would like to know about admissions.`);
  return (
    <section id="admissions" className="mx-auto max-w-6xl px-4 py-14" aria-labelledby="adm-h">
      <h2 id="adm-h" className="text-2xl font-semibold text-primary">{env.lang === "hi" ? "प्रवेश" : "Admissions"}</h2>
      <div className="mt-5 grid gap-6 md:grid-cols-2">
        <div className="surface-paper p-6">
          <p>{t(c.eligibility)}</p>
          {c.ageCriteria.length > 0 && <table className="mt-4 w-full text-sm"><caption className="sr-only">Age criteria</caption><tbody>{c.ageCriteria.map((a) => <tr key={a.grade} className="border-t border-line"><th scope="row" className="py-2 text-left font-medium">{a.grade}</th><td className="py-2">{a.minAge}</td></tr>)}</tbody></table>}
          {c.feeOverview.length > 0 && <table className="mt-4 w-full text-sm"><caption className="mb-1 text-left font-medium">Fee overview</caption><tbody>{c.feeOverview.map((a) => <tr key={a.grade} className="border-t border-line"><th scope="row" className="py-2 text-left font-medium">{a.grade}</th><td className="py-2">{a.fee}</td></tr>)}</tbody></table>}
          <ol className="mt-4 list-decimal space-y-1 pl-5">{c.steps.map((s, i) => <li key={i}>{t(s)}</li>)}</ol>
        </div>
        {env.demo && <DemoEnquiry />}
        {env.canEnquire && !env.demo && (
          <form method="post" action="/api/enquiry" className="surface-recessed space-y-3 p-6">
            {env.sitePrefix && env.tenantSlug ? <input type="hidden" name="school" value={env.tenantSlug} /> : null}
            <h3 className="text-lg font-semibold">Enquire now</h3>
            {env.enquiryStatus === "sent" && <p role="status" className="rounded bg-accent/20 p-2 text-sm">Thank you. We will call you shortly.</p>}
            {env.enquiryStatus === "invalid" && <p role="alert" className="rounded bg-red-100 p-2 text-sm text-red-900">Please check the details and try again.</p>}
            <label className="block text-sm">Parent name<input name="parentName" required maxLength={80} autoComplete="name" className="mt-1 w-full rounded-md border border-line bg-surface p-2" /></label>
            <label className="block text-sm">Mobile number<input name="phone" required inputMode="tel" autoComplete="tel" pattern="[+0-9 \-]{10,15}" className="mt-1 w-full rounded-md border border-line bg-surface p-2" /></label>
            <label className="block text-sm">Child&apos;s name<input name="childName" required maxLength={80} className="mt-1 w-full rounded-md border border-line bg-surface p-2" /></label>
            <label className="block text-sm">Class applying for
              <select name="classApplying" required className="mt-1 w-full rounded-md border border-line bg-surface p-2">{(c.classesOpen.length ? c.classesOpen : ["Nursery", "KG", "I", "VI", "IX", "XI"]).map((x) => <option key={x}>{x}</option>)}</select></label>
            <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
            <p className="text-xs text-muted">By submitting you consent to {env.tenantName} contacting you about admissions. Details are used for this purpose only.</p>
            <div className="flex flex-wrap gap-3">
              <button className="site-btn dq-press">Submit enquiry</button>
              {wa && <a href={wa} rel="noopener" className="dq-press rounded-full border border-line px-5 py-2">Chat on WhatsApp</a>}
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
