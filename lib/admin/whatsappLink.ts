import { waDigits } from "./format";
import type { LeadStage } from "@/modules/admission-crm/service";

const COPY: Partial<Record<LeadStage, (a: { parent: string; child: string; cls: string; school: string }) => string>> = {
  new_enquiry: (a) => `Namaste ${a.parent}, thank you for your enquiry about admission for ${a.child} (Class ${a.cls}) at ${a.school}. May we help you with the next steps?`,
  whatsapp_qualified: (a) => `Hello ${a.parent}, we would love to show you around ${a.school}. Which day this week suits you for a campus visit for ${a.child}?`,
  campus_visit: (a) => `Hello ${a.parent}, thank you for visiting ${a.school}. Please share the documents for ${a.child}'s admission whenever convenient.`,
  documents: (a) => `Hello ${a.parent}, we are reviewing the documents for ${a.child}'s admission to Class ${a.cls}. We will confirm shortly.`,
  enrolled: (a) => `Welcome to ${a.school}, ${a.parent}! ${a.child}'s admission is confirmed.`,
};

/** wa.me click-to-chat link with a pre-filled follow-up. Null when the phone number is not a valid Indian mobile number. */
export function followUpLink(a: { phone: string; parent: string; child: string; cls: string; school: string; stage: LeadStage }): string | null {
  const digits = waDigits(a.phone);
  const text = COPY[a.stage]?.(a);
  if (!digits || !text) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
