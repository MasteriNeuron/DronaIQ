/**
 * Questions about one person's own records (my child's fees due, my complaint, my ticket, my child's attendance).
 * Aira has only the school's published information and never shows a child's records in chat, because anyone can type
 * someone else's name and number on a public page. For these it asks for the person's details and sends the school a
 * request; the school replies on that contact. General questions ("what are the fees for Class 5?") are answered as usual.
 */
const OWN = /\b(my|mine|our)\b|मेरा|मेरी|मेरे|हमारा|हमारी|हमारे/i;
const ACCOUNT = /\b(due|dues|pending|paid|payment|receipt|refund|status|attendance|absent|marks?|result|report card|application|transfer certificate|tc|bus pass|login|password|ticket|complaint)\b|बकाया|रसीद|उपस्थिति|हाज़िरी|अंक|परिणाम|रिज़ल्ट|आवेदन|शिकायत/i;
const ALWAYS = /\b(complaint|complain|grievance|ticket|refund)\b|शिकायत|रिफ़ंड|रिफंड/i;

export type PersonalKind = "fees" | "complaint" | "general";

export function personalKind(question: string): PersonalKind | null {
  const q = question.trim();
  if (!q || !(ALWAYS.test(q) || (OWN.test(q) && ACCOUNT.test(q)))) return null;
  if (/\b(complain|complaint|grievance)\b|शिकायत/i.test(q)) return "complaint";
  if (/\b(fee|fees|due|dues|receipt|refund|payment|paid)\b|फ़ीस|फीस|बकाया|रसीद|रिफ़ंड|रिफंड/i.test(q)) return "fees";
  return "general";
}
