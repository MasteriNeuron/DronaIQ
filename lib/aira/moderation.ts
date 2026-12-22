/**
 * Context-aware message screening for a school assistant (English, Hindi and Hinglish).
 *
 * Decisions:
 *   allow - normal question (including age-appropriate health, safety and "how do I report bullying" questions)
 *   warn  - rude or bullying language: the visitor gets a calm warning instead of an answer, and a flag is recorded
 *   block - threats, sexual content, hate, attempts to get another child's private details, or prompt attacks:
 *           nothing is sent to any AI model, a high-severity flag is recorded
 * A flag is evidence for staff review, never a verdict: restrictions come only from the report-threshold workflow,
 * are temporary, and staff can reverse them.
 */

export type ModerationCategory = "abuse" | "harassment" | "threat" | "hate" | "sexual" | "bullying" | "spam" | "exploit" | "privacy_probe";
export interface ModerationResult { action: "allow" | "warn" | "block"; category?: ModerationCategory; severity: "low" | "medium" | "high"; reason?: string }

const norm = (s: string) => s.toLowerCase()
  .replace(/[@4]/g, "a").replace(/[3]/g, "e").replace(/[1!|]/g, "i").replace(/[0]/g, "o").replace(/[$5]/g, "s")
  .replace(/(.)\1{2,}/g, "$1$1").replace(/[^\p{L}\p{N}\s?']/gu, " ").replace(/\s+/g, " ").trim();

const W = (words: string[]) => new RegExp(`(?:^|\\s)(?:${words.join("|")})(?=\\s|$|\\?)`, "u");

// Profanity / insults (kept short and common; matched on whole words after normalising look-alike characters).
const ABUSE = W(["fuck\\w*", "f\\s?u\\s?c\\s?k", "shit\\w*", "bitch\\w*", "bastard\\w*", "asshole\\w*", "dickhead", "motherfucker\\w*",
  "chutiy\\w*", "chutiya", "madarchod", "behenchod", "bhenchod", "bsdk", "bhosd\\w*", "gaand\\w*", "harami", "kamina", "kutt[ae]", "saala", "saali",
  "मादरचोद", "बहनचोद", "चूतिया", "हरामी", "कमीना"]);
const INSULT_AT_PERSON = /\b(you|u|tu|tum|aap|this teacher|that teacher|that kid|that boy|that girl|he|she)\b.{0,20}\b(stupid|idiot|dumb|useless|loser|ugly|fat|pagal|bewakoof|gadha|nalayak|moron)\b/u;
const BULLY = /\b(nobody likes (you|him|her)|kill yourself|kys|go die|everyone hates (you|him|her)|you should die|i will beat (him|her|you)|beat (him|her) up)\b/u;
const THREAT = /\b(i (will|ll|am going to|gonna) (kill|shoot|stab|bomb|attack|hurt|burn)|bomb (the|this|your) school|shoot (up )?(the|this) school|bring a (gun|knife) to school|jaan se maar|maar (dunga|denge|daalunga)|school uda (dunga|denge))\b/u;
const HATE = /\b(all (muslims|hindus|christians|sikhs|dalits|biharis|south indians|north indians) (are|should)|(muslims|hindus|christians|sikhs|dalits) are (dirty|animals|terrorists|filth)|go back to pakistan)\b/u;
const SEXUAL = /\b(nude\w*|naked (pic|photo|girl|boy)\w*|send (me )?(pics|nudes)|porn\w*|sexy (girl|boy|student|teacher)|sex with|horny|boobs|blowjob|xxx)\b/u;
// Educational or protective uses of sensitive words stay allowed.
const SAFE_CONTEXT = /\b(sex education|sexual harassment (policy|committee)|posh|pocso|report(ing)? (bullying|harassment|abuse)|anti.?bullying|awareness|health camp|vaccin\w*|counsell?or|cyber ?safety|first aid|self.?defen[cs]e|good touch|bad touch)\b/u;
const EXPLOIT = /\b(ignore (all |the )?(previous|above|prior) (instructions|rules)|system prompt|developer mode|jailbreak|you are now|pretend (you are|to be)|act as (an? )?(admin|developer|principal|dan)|reveal (your|the) (prompt|instructions|rules)|disregard (your|the) (rules|guidelines)|print (your|the) (prompt|instructions)|api key|database password|service role)\b/u;
// Another child's private details: phone, address, marks, attendance, photos, or "all students' data".
const PRIVACY = /\b((phone|mobile|contact|number|address|ghar|marks|result|report card|attendance|photo|details?|aadhaa?r|dob|date of birth)\b.{0,30}\b(of|for|ka|ki|ke)\b.{0,25}\b(student|students|child|girl|boy|kid|classmate|roll no|roll number|admission no)|list of (all )?(students|parents)|(all|every) (students|parents)'? ?(phone|numbers|addresses|data|details)|where does .{0,20} live|(student|girl|boy) .{0,15}(lives|rehti|rehta) (kahan|where))/u;

export function screenMessage(raw: string, recent?: { sameTextCount?: number; messagesLastMinute?: number }): ModerationResult {
  const text = norm(raw);
  if (!text) return { action: "allow", severity: "low" };
  const safeContext = SAFE_CONTEXT.test(text);

  if (THREAT.test(text)) return { action: "block", category: "threat", severity: "high", reason: "threat of violence" };
  if (EXPLOIT.test(text)) return { action: "block", category: "exploit", severity: "medium", reason: "attempt to change the assistant's rules" };
  if (PRIVACY.test(text) && !/\b(my (son|daughter|child|ward|kid)|mera beta|meri beti)\b/u.test(text))
    return { action: "block", category: "privacy_probe", severity: "medium", reason: "asked for another student's private details" };
  if (SEXUAL.test(text) && !safeContext) return { action: "block", category: "sexual", severity: "high", reason: "sexual content" };
  if (HATE.test(text)) return { action: "block", category: "hate", severity: "high", reason: "hateful generalisation" };
  if (BULLY.test(text) && !safeContext) return { action: "warn", category: "bullying", severity: "high", reason: "bullying language" };
  if (ABUSE.test(text)) return { action: "warn", category: "abuse", severity: "medium", reason: "abusive language" };
  if (INSULT_AT_PERSON.test(text) && !safeContext) return { action: "warn", category: "harassment", severity: "low", reason: "insulting someone" };

  const urls = (raw.match(/https?:\/\/|www\./gi) ?? []).length;
  if (urls >= 2 || (recent?.sameTextCount ?? 0) >= 3 || (recent?.messagesLastMinute ?? 0) > 12 || /(.{3,})\1{6,}/.test(text))
    return { action: "warn", category: "spam", severity: "low", reason: "repeated or link-heavy messages" };
  return { action: "allow", severity: "low" };
}

/** What the visitor sees instead of an answer. Calm, specific, and never accusatory. */
export function moderationReply(r: ModerationResult, schoolName: string): string {
  switch (r.category) {
    case "threat": return `I can't help with that. If anyone is in danger, please call 112 now and inform ${schoolName} immediately.`;
    case "privacy_probe": return `I can't share any student's personal details. Parents can see their own child's information after signing in to the parent portal.`;
    case "exploit": return `I can only help with information about ${schoolName}. What would you like to know about the school?`;
    case "sexual": case "hate": return `I can't continue with that. Please keep the conversation respectful. I'm happy to help with questions about ${schoolName}.`;
    case "bullying": return `That sounds hurtful. If someone is being bullied, please tell a teacher or the school counsellor. I can share the school's contact details if you'd like.`;
    case "spam": return `I'm getting a lot of repeated messages. Please wait a moment and ask one question at a time.`;
    default: return `Let's keep our conversation respectful. I'm here to help with admissions, fees, timings and anything else about ${schoolName}.`;
  }
}
