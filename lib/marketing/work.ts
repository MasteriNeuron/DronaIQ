/**
 * Products our team designs, builds and runs: the GateIQ family of exam-preparation platforms.
 * Each card says, in our own words, what the product is. `review` is only for a real statement given by that product's team,
 * with their approval and their role; never write one on their behalf. Cards without a review show none.
 */
export type WorkTone = "rose" | "gold" | "teal" | "green" | "sky";

export interface WorkReview {
  /** the team's own words, as they gave them */
  quote: string;
  /** e.g. "Tech lead, GateIQ" */
  role: string;
  /** 1 to 5, as the team gave it */
  rating: number;
}

export interface WorkItem {
  key: string;
  name: string;
  kind: string;
  tone: WorkTone;
  /** a logo file in public/brand/work, or a text wordmark when the product uses one */
  logo: { src: string } | { word: string; orbit?: boolean };
  /** one sentence in our voice: what we designed and achieved */
  summary: string;
  href: string;
  hrefLabel: string;
  review?: WorkReview;
}

export const WORK: WorkItem[] = [
  {
    key: "gateiq",
    name: "GATE IQ",
    kind: "GATE Computer Science",
    tone: "rose",
    logo: { src: "/brand/work/gateiq.webp" },
    summary: "A complete GATE Computer Science preparation platform with an AI tutor, which we designed, built and run end to end.",
    href: "https://gateiq.in/gate-cse",
    hrefLabel: "gateiq.in",
  },
  {
    key: "gyanastra",
    name: "Gyanastra",
    kind: "Learning platform",
    tone: "gold",
    logo: { src: "/brand/work/gyanastra.webp" },
    summary: "A lesson-by-lesson learning platform with interactive simulators, built for three national exams.",
    href: "https://gateiq.in/gyanastra",
    hrefLabel: "gateiq.in/gyanastra",
  },
  {
    key: "pariksha",
    name: "PARIKSHA",
    kind: "Test series",
    tone: "teal",
    logo: { src: "/brand/work/pariksha.webp" },
    summary: "A test-series engine that runs every exam in its real format, with a rank and analysis after each test.",
    href: "https://gateiq.in/pariksha/gate-cse",
    hrefLabel: "gateiq.in/pariksha",
  },
  {
    key: "ugc",
    name: "UGC IQ",
    kind: "UGC NET Computer Science",
    tone: "green",
    logo: { word: "UGC IQ" },
    summary: "A unit-by-unit preparation platform for UGC NET Computer Science, with timed practice and progress tracking.",
    href: "https://gateiq.in/ugc-net-cse",
    hrefLabel: "gateiq.in/ugc-net-cse",
  },
  {
    key: "isro",
    name: "ISRO IQ",
    kind: "ISRO Scientist/Engineer (CS)",
    tone: "sky",
    logo: { word: "ISRO IQ", orbit: true },
    summary: "A focused preparation platform for ISRO and DRDO computer science papers, with practice and analytics.",
    href: "https://gateiq.in/isro-scientist-cse",
    hrefLabel: "gateiq.in/isro-scientist-cse",
  },
];
