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

/** The online-checkout catalogue. Never throws: if the database is unreachable the pricing page still shows the rate card. */
export async function getPublicBillingCatalogue(): Promise<PublicBillingCatalogue> {
  try {
    return await call<PublicBillingCatalogue>(createAdminClient(), "billing_plans_list");
  } catch {
    return { billing_ready: false, gst_bps: 0, plans: [] };
  }
}
