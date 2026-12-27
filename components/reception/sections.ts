// Plain module (no "use client"): the server page calls these.
export const DESK_SECTIONS = ["dashboard", "register", "visitors", "appointments", "approvals", "pickup", "emergency", "analytics", "restrictions", "audit"] as const;
export const HOST_SECTIONS = ["my-visitors"] as const;
export type ReceptionSection = (typeof DESK_SECTIONS)[number] | (typeof HOST_SECTIONS)[number];
export const isReceptionSection = (s: string): s is ReceptionSection => (DESK_SECTIONS as readonly string[]).includes(s) || (HOST_SECTIONS as readonly string[]).includes(s);
const PRINCIPAL_ONLY = new Set<string>(["restrictions", "audit"]);
export const isDeskRole = (role: string) => role === "super_admin" || role === "principal" || role === "admin_staff";
export const canSee = (role: string, section: string) => (section === "my-visitors" ? true : isDeskRole(role) && (!PRINCIPAL_ONLY.has(section) || role === "principal" || role === "super_admin"));
