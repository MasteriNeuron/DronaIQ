import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { contextForPath, eklavyaHiddenOn, eklavyaInDock, guessCategory, launcherOffset, priorityFor } from "@/lib/eklavya/config";
import { ALL_FAQS, FAQ_GROUPS, faqById, plainAnswer, suggestedFaqs } from "@/lib/eklavya/faq";
import { KNOWLEDGE, buildSystemPrompt, fallbackAnswer, parseReply, retrieve } from "@/lib/eklavya/knowledge";
import { contactHash, fingerprintOf, hashSecret, newSession, parseCookie, secretMatches } from "@/lib/eklavya/session";
import { LIVE_CODE_RE, newLiveCode, telegramLink, ticketAlert, whatsappLink } from "@/lib/eklavya/alerts";
import { checkAbuse } from "@/lib/eklavya/abuse";
import { COMPANY, INTEGRATIONS, MODULES, PHILOSOPHY, RESOURCES, SOLUTIONS, WEBSITES } from "@/lib/marketing/catalog";
import { INDEXABLE_PATHS } from "@/lib/seo/registry";
import { platformAlias } from "@/lib/tenant/aliases";
import { PLAN_IDS, PLANS } from "@/lib/plans/catalog";

const pages = new Set<string>(["/", "/platform", "/pricing", "/integrations", "/signup", "/login", "/forgot-password", "/demo", "/demo/school", "/dpdp-readiness-check", "/resources/product-tour", "/faq"]);
for (const [list, base] of [[MODULES, "platform"], [SOLUTIONS, "solutions"], [INTEGRATIONS, "integrations"], [WEBSITES, "websites"], [RESOURCES, "resources"], [COMPANY, "company"], [PHILOSOPHY, "philosophy"]] as const) for (const x of list) pages.add(`/${base}/${x.slug}`);

describe("Eklavya FAQ (the /faq page, chat chips and knowledge base share it)", () => {
  it("has unique ids and every link in every answer opens a real page", () => {
    expect(new Set(ALL_FAQS.map((f) => f.id)).size).toBe(ALL_FAQS.length);
    for (const f of ALL_FAQS) for (const m of f.a.matchAll(/\]\((\/[^)#?]*)/g)) expect(pages.has(m[1]!), `${f.id} -> ${m[1]}`).toBe(true);
  });
  it("quotes prices from the plan catalogue (no hand-typed numbers), and the only discount is the dated launch offer", () => {
    const a = faqById("how-priced")!.a;
    for (const id of PLAN_IDS) { const p = PLANS[id]; if (p.offerYearly) expect(a, id).toContain(`₹${p.offerYearly.toLocaleString("en-IN")}`); }
    expect(faqById("launch-offer")!.a).toMatch(/10% off Foundation, 20% off Growth, 30% off Scholar Pro/);
    const pricing = KNOWLEDGE.find((d) => d.id === "pricing")!.text;
    expect(pricing).toContain("₹2,22,999"); // the standard price, so Eklavya can explain the offer
    expect(pricing).not.toMatch(/₹1,499|per student per month/);
    expect(buildSystemPrompt({ context: "pricing", firstName: "A", role: "principal", school: null, question: "price?" })).toMatch(/only discount is the launch offer/);
    expect(plainAnswer("See [the page](/pricing) **now**")).toBe("See the page now");
  });
  it("offers context-aware quick questions that all exist", () => {
    for (const c of ["website", "pricing", "onboarding", "workspace", "portal", "hq"]) expect(suggestedFaqs(c).length).toBeGreaterThan(0);
    expect(FAQ_GROUPS.length).toBeGreaterThanOrEqual(6);
  });
  it("is in the sitemap, linked from nav and footer, and the old FAQ address redirects to it", () => {
    expect(INDEXABLE_PATHS.has("/faq")).toBe(true);
    expect(INDEXABLE_PATHS.has("/resources/faqs")).toBe(false);
    expect(platformAlias("/resources/faqs", "")).toEqual({ kind: "redirect", to: "/faq" });
    expect(readFileSync("lib/marketing/nav-data.ts", "utf8")).toContain('href: "/faq"');
    expect(readFileSync("components/marketing/MarketingChrome.tsx", "utf8")).toContain('["FAQs", "/faq"]');
  });
});

describe("Eklavya knowledge base and retrieval", () => {
  it("covers every module, solution and integration, pricing and the FAQ", () => {
    for (const m of MODULES) expect(KNOWLEDGE.some((d) => d.id === `module:${m.slug}`)).toBe(true);
    for (const i of INTEGRATIONS) expect(KNOWLEDGE.some((d) => d.id === `integration:${i.slug}`)).toBe(true);
    expect(KNOWLEDGE.some((d) => d.id === "pricing")).toBe(true);
  });
  it("retrieves the right documents for typical questions", () => {
    expect(retrieve("how much does it cost per student").map((d) => d.id)).toContain("faq:how-priced");
    expect(retrieve("tally prime sync").some((d) => d.id.includes("tally"))).toBe(true);
    expect(retrieve("whatsapp messages charged").map((d) => d.id)).toContain("faq:whatsapp-cost");
    expect(retrieve("")).toEqual([]);
  });
  it("builds a prompt with rules, the visitor, core facts and retrieved knowledge (pricing added for price questions)", () => {
    const p = buildSystemPrompt({ context: "pricing", firstName: "Asha", role: "principal", school: "Sunrise School", question: "What is the price for 800 students?" });
    expect(p).toContain("You are Eklavya");
    expect(p).toContain("Asha (Principal / administrator, Sunrise School)");
    expect(p).toContain("[Plans and pricing] (page: /pricing)");
  });
  it("parses a ticket marker from the model only when it is well-formed", () => {
    expect(parseReply("Sure.\n[[TICKET:demo|high|Demo for 900 students]]")).toEqual({ reply: "Sure.", offer: { category: "demo", priority: "high", subject: "Demo for 900 students" } });
    expect(parseReply("Hi [[TICKET:hack|high|x]]").offer).toBeNull();
    expect(parseReply("plain").offer).toBeNull();
  });
  it("answers from the FAQ when the model is unavailable", () => {
    expect(fallbackAnswer("how do I start the free trial")).toContain("/signup");
  });
});

describe("Eklavya behaviour rules", () => {
  it("decides context from the path, never trusts odd input", () => {
    expect(contextForPath("/pricing")).toBe("pricing");
    expect(contextForPath("/dashboard/fees")).toBe("workspace");
    expect(contextForPath("/portal/parent")).toBe("portal");
    expect(contextForPath("//evil.com")).toBe("website");
    expect(contextForPath(42)).toBe("website");
  });
  it("stays off print views, school sites and the demo school, and clears other floating buttons", () => {
    for (const p of ["/portal/print/report-card/1", "/portal/gate", "/dev/cards", "/sites/x", "/demo", "/demo/school", "/api/eklavya/chat"]) expect(eklavyaHiddenOn(p)).toBe(true);
    for (const p of ["/", "/pricing", "/dashboard", "/portal/parent", "/faq"]) expect(eklavyaHiddenOn(p)).toBe(false);
    expect(eklavyaInDock("/portal/parent/fees")).toBe(true);
    expect(eklavyaInDock("/dashboard/people")).toBe(true);
    expect(eklavyaInDock("/admin/login")).toBe(false);
    expect(eklavyaInDock("/portal/print/report-card")).toBe(false);
    expect(eklavyaInDock("/pricing")).toBe(false);
    expect(launcherOffset("/")).toBe("bottom-20");
    expect(launcherOffset("/portal/teacher")).toBe("bottom-24");
    expect(launcherOffset("/dashboard")).toBe("bottom-5");
  });
  it("guesses categories and never lowers priority", () => {
    expect(guessCategory("Can I book a demo?")).toBe("demo");
    expect(guessCategory("what is the price per student")).toBe("pricing");
    expect(guessCategory("I was charged twice")).toBe("billing");
    expect(priorityFor("billing", "low")).toBe("high");
    expect(priorityFor("general", "urgent")).toBe("urgent");
  });
  it("sessions: only the hash is stored; the cookie must be well-formed and match", () => {
    const s = newSession();
    expect(s.hash).toBe(hashSecret(s.secret));
    expect(parseCookie(s.cookie)).toEqual({ id: s.id, secret: s.secret });
    expect(secretMatches(s.secret, s.hash)).toBe(true);
    expect(secretMatches(newSession().secret, s.hash)).toBe(false);
    for (const bad of ["", "x.y", `${s.id}.short`, `${s.id}x${s.secret}`]) expect(parseCookie(bad)).toBeNull();
    expect(contactHash("email", "A@B.in")).toBe(contactHash("email", "a@b.in"));
    expect(fingerprintOf("billing", "Charged twice!")).toBe(fingerprintOf("billing", "charged  TWICE"));
  });
  it("live hand-off codes and links; alerts escape everything", () => {
    const code = newLiveCode();
    expect(code).toMatch(LIVE_CODE_RE);
    expect(telegramLink(code, "")).toBeNull();
    expect(telegramLink(code, "dronaiq_bot")).toBe(`https://t.me/dronaiq_bot?start=${code}`);
    expect(whatsappLink(code, "919876543210")).toContain(encodeURIComponent(code));
    const a = ticketAlert({ number: "EK-1", name: "<b>x</b>", email: "a@b.in", phone: "+919876543210", school: null, category: "demo", priority: "high", subject: "s", description: "<script>" }, "principal");
    expect(a).not.toContain("<script>");
    expect(a).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
  it("abuse is caught before the model", () => {
    expect(checkAbuse("you are useless").level).toBe("mild");
    expect(checkAbuse("f*ck off").level).toBe("severe");
    expect(checkAbuse("I need the class timetable").level).toBe("none");
  });
});
