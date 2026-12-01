import type { Metadata } from "next";
import { canonicalUrl, normalizePlatformPath, SITE_URL } from "./platform";
import { seoFor } from "./keywords";

export type SocialImageVariant = "default" | "platform" | "governance";

const SOCIAL_IMAGES: Record<SocialImageVariant, { path: string; alt: string }> = {
  default: {
    path: "/brand/dronaiq-og.png",
    alt: "DronaIQ — One AI-native school operating system and website platform for Indian K-12 schools.",
  },
  platform: {
    path: "/brand/dronaiq-og-platform.png",
    alt: "DronaIQ Platform — Four role portals, academics, ClearPay fees, payroll, and campus intelligence.",
  },
  governance: {
    path: "/brand/dronaiq-og-governance.png",
    alt: "DronaIQ Governance — CBSE Appendix IX disclosure and DPDP child-data protection readiness.",
  },
};

export interface MarketingMetadataInput {
  path: string;
  title: string | { absolute: string };
  description: string;
  image?: SocialImageVariant;
  indexable?: boolean;
  followLinks?: boolean;
}

/**
 * Single page-metadata factory for platform marketing, auth, and demo routes.
 * Guarantees canonical URL, OpenGraph origin/image, Twitter Card, and robots policy consistency.
 */
export function buildMarketingMetadata(input: MarketingMetadataInput): Metadata {
  const canonical = canonicalUrl(input.path);
  // search intent for this path (lib/seo/keywords.ts): a searched-for title, a description that answers it, keywords
  const seo = seoFor(normalizePlatformPath(input.path));
  if (seo.title && typeof input.title === "string") input = { ...input, title: seo.title };
  if (seo.description) input = { ...input, description: seo.description };
  const indexable = input.indexable ?? true;
  const follow = input.followLinks ?? indexable;
  const social = SOCIAL_IMAGES[input.image ?? "default"];
  const ogImageUrl = canonicalUrl(social.path);
  const plainTitle = typeof input.title === "string" ? input.title : input.title.absolute;

  return {
    metadataBase: new URL(SITE_URL),
    title: input.title,
    description: input.description,
    keywords: seo.keywords,
    alternates: { canonical },
    robots: { index: indexable, follow },
    openGraph: {
      title: plainTitle,
      description: input.description,
      url: canonical,
      siteName: "DronaIQ",
      type: "website",
      locale: "en_IN",
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: social.alt,
          type: "image/png",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: plainTitle,
      description: input.description,
      images: [ogImageUrl],
    },
  };
}
