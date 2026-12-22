import type { Metadata } from "next";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { ScrollProgressBar } from "@/components/marketing/ScrollProgressBar";
import { OfferBanner } from "@/components/marketing/OfferBanner";
import { OfferPopup } from "@/components/marketing/OfferPopup";
import { offerActive } from "@/lib/plans/catalog";
import { canonicalUrl, SITE_NAME, SITE_URL } from "@/lib/marketing/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME} — School Operating System for Indian K-12 Schools`, template: `%s | ${SITE_NAME}` },
  description: "Bespoke school websites, CBSE Appendix IX disclosure, admissions, ClearPay fees, 4 role portals, and grounded bilingual AI for Indian schools.",
  robots: { index: true, follow: true },
  // Search Console / Bing Webmaster ownership tokens, read from the server's env file (set GOOGLE_SITE_VERIFICATION and BING_SITE_VERIFICATION there)
  ...(process.env.GOOGLE_SITE_VERIFICATION || process.env.BING_SITE_VERIFICATION
    ? {
        verification: {
          ...(process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : {}),
          ...(process.env.BING_SITE_VERIFICATION ? { other: { "msvalidate.01": process.env.BING_SITE_VERIFICATION } } : {}),
        },
      }
    : {}),
  openGraph: {
    siteName: SITE_NAME,
    type: "website",
    locale: "en_IN",
    images: [{ url: canonicalUrl("/brand/dronaiq-og.png"), width: 1200, height: 630, alt: "DronaIQ — School Operating System for Indian K-12 Schools" }],
  },
  twitter: {
    card: "summary_large_image",
    images: [canonicalUrl("/brand/dronaiq-og.png")],
  },
};

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-theme="dronaiq" className="dq-surface min-h-dvh overflow-x-clip bg-dq-ivory text-dq-navy">
      <ScrollProgressBar />
      <OfferBanner />
      <MarketingHeader />
      {children}
      <MarketingFooter />
      {offerActive() ? <OfferPopup /> : null}
    </div>
  );
}
