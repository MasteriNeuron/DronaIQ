/** What an operational alert must never carry: a person's identity, contact details or health information. */
const FORBIDDEN_KEYS = /(^|_)(student|guardian|parent|visitor|borrower|staff|teacher|employee|person|patient)(_id|_name|s)?($|_)|name$|phone|mobile|email|address|aadhaar|aadhar|pan_?no|complaint|diagnos|medic|treatment|temperature|symptom|outcome|reason|pickup_person/i;
/** Keys that look person-shaped but are aggregate counts or labels and are fine. */
const ALLOWED_KEYS = new Set(["item_name", "name", "group", "class_label", "staff_count", "approved_leave_staff_count", "half_day_count", "pending_requests", "students_band", "active_teaching_staff", "visitors", "student_pickups"]);
const PHONE_LIKE = /(?:\+?\d[\s-]?){10,}/;
const ID_LIKE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;

export class PrivacyViolation extends Error { constructor(readonly path: string, message: string) { super(message); this.name = "PrivacyViolation"; } }

function walk(v: unknown, path: string, domain: string): void {
  if (v === null || typeof v === "number" || typeof v === "boolean") return;
  if (typeof v === "string") {
    if (PHONE_LIKE.test(v)) throw new PrivacyViolation(path, "digits that look like a phone number");
    if (domain === "welfare" && ID_LIKE.test(v)) throw new PrivacyViolation(path, "an identifier in a welfare alert");
    return;
  }
  if (Array.isArray(v)) { v.forEach((x, i) => walk(x, `${path}[${i}]`, domain)); return; }
  if (typeof v === "object") {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (!ALLOWED_KEYS.has(k) && FORBIDDEN_KEYS.test(k)) throw new PrivacyViolation(`${path}.${k}`, `field "${k}" may identify a person`);
      walk(x, `${path}.${k}`, domain);
    }
  }
}

/** Run on every alert before it is stored. A violation is a bug in a scanner, so it fails the scan rather than saving anything unsafe. */
export function assertPrivacySafe(a: { domain: string; title: string; summary: string; evidence: Record<string, unknown> }): void {
  walk({ title: a.title, summary: a.summary }, "alert", a.domain);
  walk(a.evidence, "evidence", a.domain);
}
