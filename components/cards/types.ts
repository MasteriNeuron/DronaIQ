/** What a school-branded card needs. Colours default to a calm navy and amber; each school overrides them from its theme. */
export const CARD_THEMES = ["royal-oxford", "evergreen-heritage", "gurukul-terracotta", "linear-slate", "scholar-burgundy"] as const;
export type CardTheme = (typeof CARD_THEMES)[number];
export const DEFAULT_CARD_THEME: CardTheme = "royal-oxford";

export interface CardBrand {
  schoolName: string;
  schoolNameLocal?: string | null;
  address?: string | null;
  phone?: string | null;
  logoUrl?: string | null;
  /** One of the fixed school colour themes. Fixed on purpose: the page's CSP blocks inline style attributes, and a fixed set always prints with good contrast. */
  theme?: CardTheme;
}

export type CardRole = "student" | "teacher" | "staff" | "guardian" | "visitor";

export const ROLE_LABEL: Record<CardRole, { en: string; hi: string }> = {
  student: { en: "Student", hi: "विद्यार्थी" },
  teacher: { en: "Teacher", hi: "शिक्षक" },
  staff: { en: "Staff", hi: "कर्मचारी" },
  guardian: { en: "Parent / Guardian", hi: "अभिभावक" },
  visitor: { en: "Visitor", hi: "आगंतुक" },
};

export interface IdCardData {
  brand: CardBrand;
  role: CardRole;
  name: string;
  /** "Class 7 · Section B" for students, designation for staff. */
  subtitle?: string | null;
  /** Admission number for students, employee code for staff. */
  idNumber: string;
  idLabel?: string;
  /** Shown only when the parent opted in. */
  bloodGroup?: string | null;
  photoUrl?: string | null;
  session?: string | null;
  validTill?: string | null;
  /** Printed under the QR, e.g. S0000183Q. */
  cardNo: string;
  /** Pre-rendered SVG strings (server side). Never personal data: the QR holds only the verify URL. */
  qrSvg: string;
  barcodeSvg?: string | null;
}

export interface AdmitRow { date: string; subject: string; time: string; room?: string | null; seat?: string | null }

export interface AdmitCardData {
  brand: CardBrand;
  examName: string;
  classLabel: string;
  studentName: string;
  fatherName?: string | null;
  classSection: string;
  rollNo: string;
  admissionNo: string;
  dob?: string | null;
  photoUrl?: string | null;
  rows: AdmitRow[];
  /** English and Hindi lines; the default set is used when omitted. */
  instructions?: string[];
  signatories?: string[];
  qrSvg: string;
}

export const DEFAULT_INSTRUCTIONS = [
  "Bring this card and the school ID to every paper.",
  "Reach the room 20 minutes before the start time.",
  "Mobile phones and smart watches are not allowed.",
  "परीक्षा कक्ष में प्रवेश केवल प्रवेश पत्र दिखाने पर ही मिलेगा।",
];
