/**
 * Platforms our team designs, builds and runs: the GateIQ family of exam-preparation products.
 * Every number is taken from the live site (gateiq.in, read 1 December 2026). Update them from the site, never estimate.
 * This is a portfolio, not testimonials: nothing here is written in anyone else's voice.
 */
export type WorkTone = "rose" | "gold" | "teal" | "green" | "sky";

export interface WorkItem {
  key: string;
  name: string;
  kind: string;
  tone: WorkTone;
  /** a logo file in public/brand/work, or a text wordmark when the product uses one */
  logo: { src: string } | { word: string; orbit?: boolean };
  summary: string;
  built: string[];
  facts: { value: string; label: string }[];
  href: string;
  hrefLabel: string;
}

export const WORK: WorkItem[] = [
  {
    key: "gateiq",
    name: "GATE IQ",
    kind: "GATE Computer Science practice",
    tone: "rose",
    logo: { src: "/brand/work/gateiq.webp" },
    summary: "Every GATE Computer Science paper from 1987 to 2026, each question with a worked solution and the evidence behind its answer, plus ranked topics, graded practice, analytics and an AI tutor.",
    built: ["Question bank with answer evidence", "Topic ranking across 40 years of papers", "Graded practice and analytics", "AI tutor for doubts, any hour"],
    facts: [{ value: "2,641", label: "previous-year questions" }, { value: "2,637", label: "worked solutions" }, { value: "393", label: "ranked topics" }],
    href: "https://gateiq.in/gate-cse",
    hrefLabel: "gateiq.in/gate-cse",
  },
  {
    key: "gyanastra",
    name: "Gyanastra",
    kind: "Lesson-by-lesson learning",
    tone: "gold",
    logo: { src: "/brand/work/gyanastra.webp" },
    summary: "Learn each topic first, then practise it. Lesson notes show the exam years that asked each topic, with interactive simulators, a study tutor and verified practice after every lesson, for GATE CSE, ISRO and UGC NET.",
    built: ["Lesson notes linked to exam years", "Interactive simulators", "A study tutor in every lesson", "Free first lessons, no account needed"],
    facts: [{ value: "2,057", label: "lessons" }, { value: "205", label: "interactive simulators" }, { value: "330", label: "topics across 3 exams" }],
    href: "https://gateiq.in/gyanastra",
    hrefLabel: "gateiq.in/gyanastra",
  },
  {
    key: "pariksha",
    name: "PARIKSHA",
    kind: "Test series for three exams",
    tone: "teal",
    logo: { src: "/brand/work/pariksha.webp" },
    summary: "Full-length mock tests in each exam's real format (for GATE: 65 questions, 100 marks, 180 minutes), subject and topic tests, and a rank with detailed analysis after every test.",
    built: ["Real exam-format test engine", "Subject and topic tests", "Rank and analysis after every test", "Negative marking where the exam has it"],
    facts: [{ value: "326", label: "GATE CSE tests" }, { value: "1,978", label: "UGC NET tests" }, { value: "252", label: "ISRO and DRDO tests" }],
    href: "https://gateiq.in/pariksha/gate-cse",
    hrefLabel: "gateiq.in/pariksha",
  },
  {
    key: "ugc",
    name: "UGC IQ",
    kind: "UGC NET Computer Science",
    tone: "green",
    logo: { word: "UGC IQ" },
    summary: "Paper 2 (Computer Science and Applications), unit by unit: previous-year questions organised by unit and topic, solved with reasoning, with timed practice and progress tracking.",
    built: ["Questions organised unit by unit", "Solutions that show the reasoning", "Timed practice", "Progress tracking per unit"],
    facts: [{ value: "Paper 2", label: "Computer Science and Applications" }, { value: "10", label: "syllabus units covered" }, { value: "1,978", label: "PARIKSHA UGC NET tests" }],
    href: "https://gateiq.in/ugc-net-cse",
    hrefLabel: "gateiq.in/ugc-net-cse",
  },
  {
    key: "isro",
    name: "ISRO IQ",
    kind: "ISRO Scientist/Engineer (CS)",
    tone: "sky",
    logo: { word: "ISRO IQ", orbit: true },
    summary: "ISRO and DRDO computer science recruitment papers: previous-year questions by subject with explanations, a formula book, timed practice and analytics.",
    built: ["Previous-year questions by subject", "A formula book for revision", "Timed practice and analytics", "Mocks in the real ISRO pattern"],
    facts: [{ value: "Part A + B", label: "the real ISRO paper pattern" }, { value: "252", label: "ISRO and DRDO tests" }, { value: "Subject-wise", label: "previous-year questions" }],
    href: "https://gateiq.in/isro-scientist-cse",
    hrefLabel: "gateiq.in/isro-scientist-cse",
  },
];

/** totals shown above the rows, from the same live figures */
export const WORK_TOTALS = [
  { value: "5", label: "platforms live today" },
  { value: "2,641", label: "GATE questions solved" },
  { value: "2,057", label: "lessons written" },
  { value: "2,556", label: "mock tests published" },
];
