import "server-only";
import { call } from "@/lib/db/rpc";
import { createAdminClient } from "@/lib/supabase/admin";

export type PublicBillingCatalogue = {
  billing_ready: boolean;
  gst_bps: number;
  plans: Array<{
    plan_key: string;
    name: string;
    description: string;
    prices: Array<{ interval: "monthly" | "annual"; taxable_paise: number }>;
  }>;
};

export function getPublicBillingCatalogue() {
  return call<PublicBillingCatalogue>(createAdminClient(), "billing_plans_list");
}
