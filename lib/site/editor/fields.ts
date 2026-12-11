import type { BlockType } from "@/lib/site/blocks";

/**
 * What the Founder HQ website editor shows for each section of a school's site. The saved content is always checked
 * against lib/site/blocks.ts on the server, so this list only decides the form, never what is accepted.
 *   text / long  plain text (one line / several lines)       loc / loclong  English with an optional Hindi version
 *   bool, date (YYYY-MM-DD), list (one item per line), image (a photo from the school's library)
 *   items        a repeatable group of sub-fields
 */
export type Field =
  | { k: string; label: string; t: "text" | "long" | "loc" | "loclong" | "bool" | "date" | "list" | "loclist" | "image"; hint?: string; max?: number; /** For bool: what an unset value means (the schema default). */ def?: boolean }
  | { k: string; label: string; t: "items"; of: Field[]; max?: number; hint?: string; item?: string };

export const SECTION_LABEL: Record<BlockType, string> = {
  header: "Top bar and header", hero: "Hero (top of the home page)", principal_desk: "Principal's desk", academics: "Academics",
  notice_board: "Notice board", cbse_disclosure: "Mandatory public disclosure", admissions: "Admissions", faculty: "Faculty, toppers and alumni",
  gallery: "Gallery, facilities and campus video", footer: "Footer, contact and transport",
};

const img = (k: string, label: string): Field => ({ k, label, t: "image" });
const photos = (k: string, label: string, max: number): Field => ({ k, label, t: "items", max, item: "Photo", of: [img("key", "Photo"), { k: "alt", label: "Describe the photo (for screen readers)", t: "text" }, { k: "caption", label: "Caption", t: "loc" }] });

export const SECTION_FIELDS: Record<BlockType, Field[]> = {
  header: [
    { k: "tagline", label: "Tagline", t: "loc" },
    { k: "phone", label: "Phone", t: "text" },
    { k: "whatsappNumber", label: "WhatsApp number", t: "text", hint: "With country code, for example 919876543210" },
    { k: "affiliationNo", label: "CBSE affiliation number", t: "text" },
    { k: "admissionTicker", label: "First notice in the top bar", t: "loc", hint: "For example: Admissions open for 2027–28" },
    { k: "announcements", label: "Scrolling notices in the top bar", t: "loclist", max: 8 },
    { k: "utility", label: "Show the top bar", t: "bool", def: true },
    { k: "bilingual", label: "Show the हिन्दी / English switch", t: "bool", def: true },
    { k: "nav", label: "Menu links", t: "items", max: 12, item: "Link", of: [{ k: "label", label: "Label", t: "loc" }, { k: "href", label: "Link (for example /#admissions)", t: "text" },
      { k: "children", label: "Drop-down links (optional: these make the link a drop-down)", t: "items", max: 8, item: "Sub-link", of: [{ k: "label", label: "Label", t: "loc" }, { k: "href", label: "Link", t: "text" }] }] },
  ],
  hero: [
    { k: "headline", label: "Headline", t: "loc" },
    { k: "accent", label: "Words of the headline to colour", t: "loc" },
    { k: "subheadline", label: "Sub-headline", t: "loclong" },
    { k: "motto", label: "Motto", t: "loc" },
    { k: "ctaLabel", label: "Button label", t: "loc" },
    { k: "ctaHref", label: "Button link", t: "text" },
    img("imageKey", "Main photo"),
    { k: "imageAlt", label: "Describe the main photo", t: "text" },
    photos("slides", "Moving photos (up to 10)", 10),
    { k: "stats", label: "Numbers (true figures only)", t: "items", max: 4, item: "Number", of: [{ k: "value", label: "Value, for example 1,200+", t: "text" }, { k: "label", label: "What it counts", t: "loc" }] },
    { k: "highlights", label: "Highlights", t: "loclist", max: 6 },
    { k: "announcement", label: "Quiet announcement above the hero", t: "items", max: 1, item: "Announcement", of: [{ k: "label", label: "Text", t: "loc" }, { k: "href", label: "Link", t: "text" }] },
  ],
  principal_desk: [
    { k: "name", label: "Name", t: "text" }, { k: "title", label: "Title", t: "loc" },
    img("portraitKey", "Portrait"),
    { k: "message", label: "Message", t: "loclong" },
    { k: "credentials", label: "Qualifications (one per line)", t: "loclist", max: 8 },
    { k: "vision", label: "Vision", t: "loclong" }, { k: "mission", label: "Mission", t: "loclong" },
    { k: "heading", label: "Heading (pre-school sites)", t: "loc" },
    { k: "leadership", label: "Leadership team", t: "items", max: 6, item: "Person", of: [{ k: "name", label: "Name", t: "text" }, { k: "role", label: "Role", t: "loc" }, { k: "bio", label: "Short note", t: "loc" }] },
  ],
  academics: [
    { k: "stages", label: "Stages", t: "items", max: 8, item: "Stage", of: [
      { k: "id", label: "Short id (letters, digits, dashes), for example primary", t: "text" }, { k: "label", label: "Name", t: "loc" },
      { k: "grades", label: "Classes, for example I to V", t: "text" }, { k: "summary", label: "Summary", t: "loclong" },
      { k: "subjects", label: "Subjects (one per line)", t: "loclist", max: 30 }] },
    { k: "highlights", label: "Highlights", t: "loclist", max: 8 },
    { k: "why", label: "Why parents choose us (pre-school)", t: "items", max: 8, item: "Reason", of: [{ k: "title", label: "Title", t: "loc" }, { k: "text", label: "Text", t: "loc" }] },
    { k: "day", label: "A day at school (pre-school)", t: "items", max: 10, item: "Time slot", of: [{ k: "time", label: "Time", t: "text" }, { k: "title", label: "Title", t: "loc" }, { k: "text", label: "Text", t: "loc" }] },
    { k: "activities", label: "Clubs and activities", t: "items", max: 8, item: "Activity", of: [{ k: "title", label: "Name", t: "loc" }, { k: "text", label: "Text", t: "loc" }, { k: "when", label: "When, for example Mon, Wed, Fri", t: "text" }, { k: "tags", label: "Tags (one per line)", t: "list", max: 6 }] },
  ],
  notice_board: [
    { k: "notices", label: "Notices", t: "items", max: 200, item: "Notice", of: [
      { k: "id", label: "Short id", t: "text", hint: "Any unique word, for example n1" }, { k: "title", label: "Title", t: "loc" }, { k: "date", label: "Date", t: "date" },
      { k: "category", label: "Category (Admissions, Exams, Holidays, Events, Fees…)", t: "text" }, { k: "classes", label: "Classes (one per line; empty = all)", t: "list", max: 20 },
      { k: "pinned", label: "Pinned", t: "bool", def: false }, { k: "url", label: "PDF or link", t: "text" }] },
  ],
  cbse_disclosure: [{ k: "heading", label: "Heading", t: "loc" }, { k: "intro", label: "Introduction", t: "loclong" }],
  admissions: [
    { k: "eligibility", label: "Eligibility", t: "loclong" },
    { k: "classesOpen", label: "Classes open (one per line)", t: "list", max: 20 },
    { k: "ageCriteria", label: "Age criteria", t: "items", max: 20, item: "Class", of: [{ k: "grade", label: "Class", t: "text" }, { k: "minAge", label: "Age, for example 6 years by 31 March", t: "loc" }] },
    { k: "steps", label: "How to apply (one step per item)", t: "loclist", max: 10 },
    { k: "feeOverview", label: "Fees", t: "items", max: 20, item: "Fee", of: [{ k: "grade", label: "Classes", t: "text" }, { k: "fee", label: "Fee, for example ₹ 9,500 / month", t: "loc" }] },
    { k: "faq", label: "Questions parents ask", t: "items", max: 12, item: "Question", of: [{ k: "q", label: "Question", t: "loc" }, { k: "a", label: "Answer", t: "loclong" }] },
  ],
  faculty: [
    { k: "members", label: "Teachers", t: "items", max: 100, item: "Teacher", of: [{ k: "name", label: "Name", t: "text" }, { k: "role", label: "Role", t: "loc" }, { k: "subject", label: "Subject", t: "loc" }, { k: "qualification", label: "Qualification", t: "text" }] },
    { k: "toppers", label: "Board toppers (real results only)", t: "items", max: 24, item: "Topper", of: [{ k: "name", label: "Name", t: "text" }, { k: "exam", label: "Exam, for example Class XII Science", t: "loc" }, { k: "score", label: "Score, for example 98.2%", t: "text" }, { k: "year", label: "Year", t: "text" }, { k: "note", label: "Note", t: "loc" }] },
    { k: "achievements", label: "Achievements", t: "items", max: 30, item: "Achievement", of: [{ k: "year", label: "Year", t: "text" }, { k: "title", label: "What", t: "loc" }] },
    { k: "testimonials", label: "What parents say (real, with permission)", t: "items", max: 12, item: "Quote", of: [{ k: "quote", label: "Quote", t: "loclong" }, { k: "name", label: "Name", t: "loc" }, { k: "relation", label: "Relation, for example Parent of a Class V student", t: "loc" }] },
    { k: "alumni", label: "Alumni (with their consent)", t: "items", max: 12, item: "Alumnus", of: [{ k: "name", label: "Name", t: "text" }, { k: "batch", label: "Batch", t: "text" }, { k: "text", label: "What they do now", t: "loc" }] },
  ],
  gallery: [
    { k: "heading", label: "Heading", t: "loc" },
    photos("photos", "Photos picked for the strip (the photo library below is added automatically)", 24),
    { k: "facilities", label: "Facilities", t: "items", max: 8, item: "Facility", of: [{ k: "id", label: "Short id, for example library", t: "text" }, { k: "label", label: "Name", t: "loc" }, { k: "summary", label: "Summary", t: "loclong" }] },
    { k: "videoUrl", label: "YouTube campus tour link", t: "text" },
    { k: "videoTitle", label: "Video title", t: "loc" },
  ],
  footer: [
    { k: "contact", label: "Contact", t: "items", max: 1, item: "Contact", of: [{ k: "address", label: "Address", t: "long" }, { k: "phone", label: "Phone", t: "text" }, { k: "email", label: "Email", t: "text" }, { k: "hours", label: "Office hours", t: "text" }, { k: "mapUrl", label: "Google Maps link", t: "text" }] },
    { k: "transport", label: "Transport safety", t: "items", max: 1, item: "Transport", of: [{ k: "summary", label: "Summary", t: "loclong" }, { k: "safetyPoints", label: "Safety points", t: "loclist", max: 10 }] },
    { k: "social", label: "Social links", t: "items", max: 6, item: "Link", of: [{ k: "label", label: "Name, for example Instagram", t: "text" }, { k: "href", label: "Link", t: "text" }] },
    { k: "legalLinks", label: "Legal links", t: "items", max: 8, item: "Link", of: [{ k: "label", label: "Label", t: "loc" }, { k: "href", label: "Link", t: "text" }] },
  ],
};

/** Fields saved as one object, edited as a single-item group (hero announcement, footer contact and transport). */
export const SINGLE_OBJECT = new Set(["hero.announcement", "footer.contact", "footer.transport"]);
