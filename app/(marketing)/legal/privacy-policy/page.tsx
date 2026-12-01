import type { Metadata } from "next";
import { PolicyPage } from "@/components/marketing/PolicyPage";
import { policyBySlug } from "@/lib/legal/policies";
import { buildMarketingMetadata } from "@/lib/seo/metadata";

const policy = policyBySlug("privacy-policy")!;
export const metadata: Metadata = buildMarketingMetadata({ path: "/legal/privacy-policy", title: policy.title, description: policy.description, image: "governance" });

export default function Page() {
  return <PolicyPage policy={policy} />;
}
