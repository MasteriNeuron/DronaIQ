import { OFFER_ENDS, PLAN_IDS, PLANS, offerActive } from "@/lib/plans/catalog";
import { canonicalUrl, SITE_URL } from "./platform";

export const ORGANIZATION_ID = `${SITE_URL}/#organization`;
export const WEBSITE_ID = `${SITE_URL}/#website`;
export const SOFTWARE_ID = `${SITE_URL}/#software`;

export interface BreadcrumbItem {
  name: string;
  path: string;
}

export interface FaqItem {
  q: string;
  a: string;
}

export function buildOrganizationSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: "DronaIQ",
    url: SITE_URL,
    logo: {
      "@type": "ImageObject",
      url: canonicalUrl("/brand/dronaiq-badge.png"),
      width: 1024,
      height: 1024,
    },
    description:
      "AI-native school operating system, role portals, fee management, and CBSE public disclosure website platform for Indian K-12 schools.",
    areaServed: {
      "@type": "Country",
      name: "India",
    },
    knowsLanguage: ["en", "hi"],
  };
}

export function buildWebsiteSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: "DronaIQ",
    url: SITE_URL,
    publisher: { "@id": ORGANIZATION_ID },
    inLanguage: ["en-IN", "hi-IN"],
  };
}

/** The annual plans as a schema.org AggregateOffer (yearly, INR, excluding GST): lowest and highest public price, one Offer per plan. */
export function platformOffer(now: Date = new Date()) {
  const offer = offerActive(now);
  const priced = PLAN_IDS.map((id) => PLANS[id]).filter((p) => p.offerYearly !== null && p.standardYearly !== null);
  const price = (p: (typeof priced)[number]) => (offer ? p.offerYearly! : p.standardYearly!);
  return {
    "@type": "AggregateOffer",
    url: canonicalUrl("/pricing"),
    priceCurrency: "INR",
    lowPrice: Math.min(...priced.map(price)),
    highPrice: Math.max(...priced.map(price)),
    offerCount: priced.length,
    availability: "https://schema.org/InStock",
    offers: priced.map((p) => ({
      "@type": "Offer",
      name: p.name,
      price: price(p),
      priceCurrency: "INR",
      ...(offer ? { priceValidUntil: OFFER_ENDS } : {}),
      priceSpecification: { "@type": "UnitPriceSpecification", price: price(p), priceCurrency: "INR", unitText: "YEAR", valueAddedTaxIncluded: false },
    })),
  };
}

export function buildSoftwareApplicationSchema(input: {
  name: string;
  description: string;
  path: string;
  featureList?: string[];
  /** Adds the annual plans as an AggregateOffer (INR, excluding GST). */
  withOffer?: boolean;
}) {
  const url = canonicalUrl(input.path);
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": input.path === "/" ? SOFTWARE_ID : `${url}#software`,
    name: input.name,
    description: input.description,
    url,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web browser",
    provider: { "@id": ORGANIZATION_ID },
    publisher: { "@id": ORGANIZATION_ID },
    inLanguage: ["en-IN", "hi-IN"],
    ...(input.featureList && input.featureList.length > 0 ? { featureList: input.featureList } : {}),
    ...(input.withOffer ? { offers: platformOffer() } : {}),
  };
}

/**
 * BreadcrumbList matching only the visible breadcrumb links rendered on the page.
 */
export function buildBreadcrumbListSchema(items: readonly BreadcrumbItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: canonicalUrl(item.path),
    })),
  };
}

/**
 * FAQPage schema matching only visible question-and-answer blocks on the page.
 */
export function buildFaqPageSchema(path: string, faqs: readonly FaqItem[]) {
  const url = canonicalUrl(path);
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "@id": `${url}#faq`,
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.q,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.a,
      },
    })),
  };
}
