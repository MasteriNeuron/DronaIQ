import { istToday } from "@/lib/admin/format";
const DAY = 86_400_000;
export interface TrialState { label: string; headline: string; hint: string; tone: "ok" | "warn" | "bad"; daysLeft: number | null }

/** Plan card state from the tenant status and the entitlement expiry dates (the latest expiry is the trial end). */
export function trialState(status: string, validUntil: (string | null)[], now = new Date()): TrialState {
  if (status === "suspended") return { label: "Status", headline: "Suspended", hint: "Contact DronaIQ to reactivate.", tone: "bad", daysLeft: null };
  if (status === "active") return { label: "Status", headline: "Active", hint: "Your plan is active.", tone: "ok", daysLeft: null };
  const ends = validUntil.filter((v): v is string => !!v).map((v) => Date.parse(v)).filter((n) => !Number.isNaN(n));
  if (ends.length === 0) return { label: "Free trial", headline: "Trial", hint: "No end date set.", tone: "ok", daysLeft: null };
  const days = Math.ceil((Math.max(...ends) - now.getTime()) / DAY);
  if (days <= 0) return { label: "Free trial", headline: "Ended", hint: "Request an upgrade to keep your add-ons.", tone: "bad", daysLeft: 0 };
  return { label: "Free trial", headline: `${days} day${days === 1 ? "" : "s"} left`, hint: `Ends ${istToday(Math.max(...ends))}`, tone: days <= 3 ? "warn" : "ok", daysLeft: days };
}
