export interface SectionDef { slug: string; label: string; blurb: string; /** Who sees the tab. */ need: "all" | "manage" | "approve" }

export const LIBRARY_BASE = "/portal/principal/library";

export const SECTIONS: readonly SectionDef[] = [
  { slug: "", label: "Overview", blurb: "What is out, what is overdue and what is waiting for the library", need: "all" },
  { slug: "catalogue", label: "Catalogue", blurb: "Books, journals and digital resources, with their copies and barcodes", need: "all" },
  { slug: "circulation", label: "Issue & return", blurb: "Scan a copy, issue it, renew it or take it back", need: "manage" },
  { slug: "reservations", label: "Reservations", blurb: "Who is waiting for a book, and what is ready to collect", need: "all" },
  { slug: "members", label: "Members", blurb: "Students and staff who borrow, with their limits and dues", need: "manage" },
  { slug: "fines", label: "Fines & payments", blurb: "Overdue fines, disputes and the hand-off to fee collection", need: "manage" },
  { slug: "acquisitions", label: "Acquisitions", blurb: "Ask to buy books, follow the order, and add what arrives to the shelves", need: "manage" },
  { slug: "digital", label: "Digital & licences", blurb: "Digital resources and who may open them", need: "manage" },
  { slug: "reports", label: "Reports", blurb: "Circulation, overdue, fines, popular titles, collection and campuses", need: "manage" },
  { slug: "audit", label: "Audit & stock", blurb: "Who did what, stock counts and discrepancies", need: "approve" },
];
export const hrefFor = (slug: string): string => (slug ? `${LIBRARY_BASE}/${slug}` : LIBRARY_BASE);
export const SLUGS: string[] = SECTIONS.map((s) => s.slug);
export const visibleSections = (caps: { manage: boolean; approve: boolean }): readonly SectionDef[] =>
  SECTIONS.filter((s) => s.need === "all" || (s.need === "manage" && caps.manage) || (s.need === "approve" && caps.approve));
