import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import { safeHref } from "@/lib/security/safeHref";
import { siteHref, type BlockEnv } from "../types";

export const SECTION_LABELS: Record<string, string> = {
  general_information: "A. General Information",
  documents_and_information: "B. Documents and Information",
  results_and_academics: "C. Result and Academics",
  staff_teaching: "D. Staff (Teaching)",
  school_infrastructure: "E. School Infrastructure",
};

/** Teaser on the homepage: a prominent link to the full Appendix IX page. */
export function DisclosureTeaser({ c, env }: { c: BlockContent<"cbse_disclosure">; env: BlockEnv }) {
  return (
    <section id="disclosure" className="mx-auto max-w-6xl px-4 py-10">
      <a href={siteHref(env, "/mandatory-public-disclosure")} className="surface-spotlight flex flex-wrap items-center gap-4 p-5 dq-press">
        <span className="drona-saffron-rule h-8 w-1 rounded" aria-hidden />
        <span className="flex-1"><strong>{tr(c.heading, env.lang) || (env.lang === "hi" ? "अनिवार्य सार्वजनिक प्रकटीकरण (CBSE परिशिष्ट IX)" : "Mandatory Public Disclosure (CBSE Appendix IX)")}</strong>
          <span className="block text-sm text-muted">{tr(c.intro, env.lang) || (env.lang === "hi" ? "सम्बद्धता, दस्तावेज़, परिणाम, शिक्षक और आधारभूत संरचना का विवरण।" : "Affiliation, documents, results, staff and infrastructure details.")}</span></span>
        <span className="font-medium text-primary">{env.lang === "hi" ? "देखें →" : "View →"}</span>
      </a>
    </section>
  );
}

/** Full statutory table, rendered with plain HTML so inspectors can read and print it. */
export function DisclosureTable({ env }: { env: BlockEnv }) {
  const bySection = Object.entries(SECTION_LABELS).map(([k, label]) => [label, env.disclosures.filter((d) => d.section === k)] as const);
  return (
    <div className="space-y-10">
      {bySection.map(([label, rows]) => rows.length > 0 && (
        <section key={label} aria-labelledby={`s-${label.charAt(0)}`}>
          <h2 id={`s-${label.charAt(0)}`} className="text-xl font-semibold text-primary">{label}</h2>
          <table className="surface-paper mt-3 w-full text-left text-sm">
            <thead><tr className="border-b border-line"><th className="p-3 w-12" scope="col">#</th><th className="p-3" scope="col">Information</th><th className="p-3" scope="col">Details</th><th className="p-3" scope="col">Document</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className="border-b border-line align-top">
                  <td className="p-3 text-muted">{i + 1}</td>
                  <td className="p-3">{r.label}</td>
                  <td className="p-3">{r.value ?? "—"}{r.expiryDate && <span className="block text-xs text-muted">Valid till {r.expiryDate.slice(0, 10)}</span>}</td>
                  <td className="p-3">
                    {r.documentUrl && r.documentUrl.startsWith("https://")
                      ? <a className="underline" href={safeHref(r.documentUrl)} rel="noopener">{r.selfAttested ? "Self-attested copy" : "View"}</a> : r.documentUrl ? "Available on request" : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
