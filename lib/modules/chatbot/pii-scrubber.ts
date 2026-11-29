export interface KnownPiiEntities {
  studentNames?: readonly string[];
  guardianNames?: readonly string[];
  admissionNos?: readonly string[];
  emails?: readonly string[];
  phones?: readonly string[];
}

export interface ScrubPiiResult {
  scrubbedText: string;
  tokenMap: Record<string, string>;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Scrubs known student/guardian names, admission numbers, emails, and Indian phone numbers
 * into opaque placeholders (`[STUDENT_1]`, `[PHONE_1]`, `[EMAIL_1]`, etc.) before sending
 * text to any external LLM provider.
 */
export function scrubPii(
  text: string,
  knownEntities: KnownPiiEntities = {},
): ScrubPiiResult {
  let result = text;
  const tokenMap: Record<string, string> = {};
  const reverseMap = new Map<string, string>();
  const counters: Record<string, number> = {};

  function getToken(prefix: string, originalValue: string): string {
    const key = `${prefix}:${originalValue.toLowerCase()}`;
    const existing = reverseMap.get(key);
    if (existing) return existing;

    const nextIdx = (counters[prefix] ?? 0) + 1;
    counters[prefix] = nextIdx;
    const token = `[${prefix}_${nextIdx}]`;
    reverseMap.set(key, token);
    tokenMap[token] = originalValue;
    return token;
  }

  function replaceKnownList(prefix: string, values: readonly string[] | undefined) {
    if (!values || values.length === 0) return;
    // Longest matches first so partial substrings never clobber full names
    const cleaned = [...new Set(values.map((v) => v.trim()).filter((v) => v.length >= 2))]
      .sort((a, b) => b.length - a.length);

    for (const val of cleaned) {
      const pattern = new RegExp(escapeRegExp(val), "gi");
      result = result.replace(pattern, (matched) => getToken(prefix, matched));
    }
  }


  /** A child is often named by first name only ("How is Aarav doing?"), so each word of a name is scrubbed too. */
  function replaceNameParts(prefix: string, values: readonly string[] | undefined) {
    if (!values) return;
    const parts = [...new Set(values.flatMap((v) => v.split(/\s+/)).map((w) => w.trim()).filter((w) => w.length >= 3))].sort((a, b) => b.length - a.length);
    for (const w of parts) {
      const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(w)}(?![\\p{L}\\p{N}])`, "giu");
      result = result.replace(pattern, (matched) => getToken(prefix, matched));
    }
  }

  replaceKnownList("STUDENT", knownEntities.studentNames);
  replaceKnownList("GUARDIAN", knownEntities.guardianNames);
  replaceKnownList("ADMISSION", knownEntities.admissionNos);
  replaceKnownList("EMAIL", knownEntities.emails);
  replaceKnownList("PHONE", knownEntities.phones);

  // Regex sweep for any remaining emails and Indian mobile numbers
  result = result.replace(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    (matched) => getToken("EMAIL", matched),
  );

  // Aadhaar (12 digits, optionally spaced) and PAN go before phones so a 12-digit number is never half-eaten as a mobile number
  result = result.replace(/(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g, (matched) => getToken("ID", matched));
  result = result.replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, (matched) => getToken("ID", matched));

  result = result.replace(
    /(?<!\d)(?:\+91[\s-]?)?[6-9]\d{9}(?!\d)/g,
    (matched) => getToken("PHONE", matched),
  );

  // single words of a name go last, so emails and phone numbers are already tokens and cannot be torn apart
  replaceNameParts("STUDENT", knownEntities.studentNames);
  replaceNameParts("GUARDIAN", knownEntities.guardianNames);

  return { scrubbedText: result, tokenMap };
}

/**
 * Restores scrubbed placeholders back into the original values on the server side.
 */
export function rehydratePii(
  text: string,
  tokenMap: Readonly<Record<string, string>>,
): string {
  let output = text;
  for (const [token, original] of Object.entries(tokenMap)) {
    output = output.split(token).join(original);
  }
  return output;
}
