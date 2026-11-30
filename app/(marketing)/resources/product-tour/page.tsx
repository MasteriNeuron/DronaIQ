import type { Metadata } from "next";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema, buildSoftwareApplicationSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { ProductTourClient } from "./ProductTourClient";

export const metadata: Metadata = buildMarketingMetadata({
  path: "/resources/product-tour",
  title: "Product Tour — Role Portals, Academics, ClearPay & AI",
  description:
    "Explore the complete DronaIQ School OS: 4 role portals, admissions & SIS, academics, ClearPay fees & accounting, HR payroll, Aurora websites, School AI Companion and Ops Intelligence.",
  image: "platform",
});

export default function ProductTourPage() {
  return (
    <>
      <JsonLdScript
        data={[
          buildBreadcrumbListSchema([
            { name: "Home", path: "/" },
            { name: "Resources", path: "/resources/guides" },
            { name: "Product Tour", path: "/resources/product-tour" },
          ]),
          buildSoftwareApplicationSchema({
            name: "DronaIQ School Operating System",
            description:
              "Interactive overview of DronaIQ portals, admissions, academics, ClearPay fee collection, TallyPrime sync, HR payroll, Aurora websites, and bilingual School AI.",
            path: "/resources/product-tour",
          }),
        ]}
      />
      <ProductTourClient />
    </>
  );
}
