export type Area = "inventory" | "procurement" | "assets";
export interface SectionDef { slug: string; label: string; blurb: string }

export const AREA_BASE: Record<Area, string> = {
  inventory: "/portal/principal/inventory",
  procurement: "/portal/principal/procurement",
  assets: "/portal/principal/assets",
};
export const AREA_TITLE: Record<Area, string> = { inventory: "Inventory", procurement: "Procurement", assets: "Fixed assets" };

export const SECTIONS: Record<Area, readonly SectionDef[]> = {
  inventory: [
    { slug: "", label: "Overview", blurb: "Stock value, low stock and what is waiting for approval" },
    { slug: "items", label: "Items", blurb: "Everything the school keeps in stock" },
    { slug: "stock", label: "Locations & stock", blurb: "Where each item is held and how much" },
    { slug: "movements", label: "Movements & transfers", blurb: "Issue, return and move stock between locations" },
    { slug: "audits", label: "Stock audits", blurb: "Physical counts and reconciliation" },
    { slug: "adjustments", label: "Adjustments", blurb: "Request a correction; a different principal approves it" },
    { slug: "reports", label: "History & audit trail", blurb: "Every movement and who did what" },
  ],
  procurement: [
    { slug: "", label: "Overview", blurb: "What is waiting on someone, from indent to payment" },
    { slug: "vendors", label: "Vendors", blurb: "Approved suppliers and how they perform" },
    { slug: "indents", label: "Indents", blurb: "Requests to buy, and their approval" },
    { slug: "quotations", label: "Quotations", blurb: "Compare quotations and choose a vendor" },
    { slug: "orders", label: "Purchase orders", blurb: "Orders to vendors and their approval" },
    { slug: "receipts", label: "Goods receipts", blurb: "What arrived, what was accepted, what was rejected" },
    { slug: "invoices", label: "Invoices & payment", blurb: "Three-way match and payment release" },
  ],
  assets: [
    { slug: "", label: "Asset register", blurb: "Every fixed asset, where it came from and where it is" },
    { slug: "capitalize", label: "Capitalise receipts", blurb: "Turn accepted goods into registered assets" },
  ],
};

export const hrefFor = (area: Area, slug: string): string => (slug ? `${AREA_BASE[area]}/${slug}` : AREA_BASE[area]);
export const SLUGS = (area: Area): string[] => SECTIONS[area].map((s) => s.slug);
