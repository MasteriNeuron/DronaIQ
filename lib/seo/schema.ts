import { BASE_MONTHLY_RUPEES, PER_STUDENT_MONTHLY_RUPEES } from "@/lib/pricing/config";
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

/** The public rate card as a schema.org Offer: base monthly price plus a per-student unit price, INR, excluding GST. */
export function platformOffer() {
  return {
    "@type": "Offer",
    url: canonicalUrl("/pricing"),
    priceCurrency: "INR",
    price: BASE_MONTHLY_RUPEES,
    availability: "https://schema.org/InStock",
    priceSpecification: [
      { "@type": "UnitPriceSpecification", price: BASE_MONTHLY_RUPEES, priceCurrency: "INR", unitText: "MONTH", valueAddedTaxIncluded: false },
      { "@type": "UnitPriceSpecification", price: PER_STUDENT_MONTHLY_RUPEES, priceCurrency: "INR", unitText: "student per month", valueAddedTaxIncluded: false },
    ],
  };
}

export function buildSoftwareApplicationSchema(input: {
  name: string;
  description: string;
  path: string;
  featureList?: string[];
  /** Adds the public rate card as an Offer (monthly platform price, INR, excluding GST). */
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
