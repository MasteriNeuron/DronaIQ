import type { Metadata } from "next";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { ScrollProgressBar } from "@/components/marketing/ScrollProgressBar";
import { SITE_NAME, SITE_URL } from "@/lib/marketing/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME}: the operating system for Indian schools`, template: `%s | ${SITE_NAME}` },
  description: "A bespoke school website, CBSE disclosure and DPDP-safe operations for Indian schools. Hindi + English.",
  openGraph: { siteName: SITE_NAME, type: "website", locale: "en_IN" },
};

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-theme="dronaiq" className="dq-surface min-h-dvh bg-dq-ivory text-dq-navy">
      <ScrollProgressBar />
      <MarketingHeader />
      {children}
      <MarketingFooter />
    </div>
  );
}
