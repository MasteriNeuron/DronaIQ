import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { checkSlug, ONBOARDING_RESERVED_SLUGS } from "@/lib/onboarding/slugs";
import { RESERVED_SLUGS } from "@/lib/tenant/resolver";
import { postLoginDestination, schoolNext } from "@/lib/auth/routing";
import { passwordProblem } from "@/lib/auth/password";
import { platformAlias } from "@/lib/tenant/aliases";
import { decideHq, estimateMrr } from "@/lib/hq/decide";
import { trialState } from "@/lib/billing/trial";
import { OnboardingSchema, onboardingToProvision } from "@/lib/onboarding/input";
import { buildProvisionPayload, THEME_IDS } from "@/lib/provisioning/provision";
import { demoCbseInput } from "@/lib/provisioning/demo";
import { selectRenderableBlocks, type BlockRow } from "@/lib/site/blocks";
import { BlockRenderer } from "@/components/site/BlockRenderer";
import { NoticeBoardBlock } from "@/components/site/blocks/NoticeBoardBlock";
import type { BlockEnv } from "@/components/site/types";

describe("reserved subdomains", () => {
  it.each(["www", "app", "admin", "hq", "api", "mail", "demo-cbse", "support", "billing"])("blocks %s", (s) => {
    expect(checkSlug(s)).toEqual({ ok: false, reason: "reserved" });
  });
  it("accepts a normal slug and rejects malformed ones", () => {
    expect(checkSlug(" Sunrise-Pune ")).toEqual({ ok: true, slug: "sunrise-pune" });
    for (const bad of ["a", "-x-", "ab_c", "has space", "dou--ble", "x".repeat(60), ""]) expect(checkSlug(bad).ok, bad).toBe(false);
  });
  it("demo-cbse stays resolvable at host level (only onboarding reserves it)", () => {
    expect(ONBOARDING_RESERVED_SLUGS).toContain("demo-cbse");
    expect(RESERVED_SLUGS.has("demo-cbse")).toBe(false);
  });
});

describe("login smart routing", () => {
  it("platform admin → /hq, even with a school next", () => expect(postLoginDestination({ isPlatformAdmin: true, hasSchool: true }, "/dashboard/fees")).toBe("/hq"));
  it("school user → /dashboard or a safe next", () => {
    expect(postLoginDestination({ isPlatformAdmin: false, hasSchool: true })).toBe("/dashboard");
    expect(postLoginDestination({ isPlatformAdmin: false, hasSchool: true }, "/dashboard/fees")).toBe("/dashboard/fees");
    expect(postLoginDestination({ isPlatformAdmin: false, hasSchool: true }, "/admin/admissions")).toBe("/dashboard/admissions");
  });
  it("new buyer without a school → /onboarding", () => expect(postLoginDestination({ isPlatformAdmin: false, hasSchool: false }, "/dashboard")).toBe("/onboarding"));
  it("rejects open redirects and non-dashboard targets", () => {
    for (const bad of ["//evil.com", "https://evil.com", "/hq", "/dashboard/../hq", "/\\evil", "/login", "/dashboard/login"]) expect(schoolNext(bad), bad).toBeNull();
  });
});

describe("/dashboard alias", () => {
  it("rewrites /dashboard/* to the internal /admin tree", () => {
    expect(platformAlias("/dashboard", "")).toEqual({ kind: "rewrite", to: "/admin" });
    expect(platformAlias("/dashboard/fees", "?filter=overdue")).toEqual({ kind: "rewrite", to: "/admin/fees" });
  });
  it("redirects /admin/* to /dashboard/* and the old logins to /login", () => {
    expect(platformAlias("/admin/fees", "?a=1")).toEqual({ kind: "redirect", to: "/dashboard/fees?a=1" });
    expect(platformAlias("/admin", "")).toEqual({ kind: "redirect", to: "/dashboard" });
    expect(platformAlias("/admin/login", "?next=%2Fadmin%2Ffees")).toEqual({ kind: "redirect", to: "/login?next=%2Fdashboard%2Ffees" });
    expect(platformAlias("/admin/login", "?next=https://evil.com&error=auth")).toEqual({ kind: "redirect", to: "/login?error=auth" });
    expect(platformAlias("/dashboard/login", "")).toEqual({ kind: "redirect", to: "/login" });
  });
  it("leaves other paths alone", () => { expect(platformAlias("/hq", "")).toBeNull(); expect(platformAlias("/demo", "?theme=royal-oxford")).toBeNull(); expect(platformAlias("/administrator", "")).toBeNull(); });
});

describe("/hq gate", () => {
  it("only a registered platform admin passes; a school principal and a signed-out visitor do not", async () => {
    const admins = new Set(["founder"]);
    const run = (user: string | null) => decideHq({ getUser: async () => (user ? { id: user, email: `${user}@x.in` } : null), isAdmin: async (id) => admins.has(id) });
    expect(await run("founder")).toMatchObject({ id: "founder" });
    expect(await run("principal-of-a-school")).toBeNull();
    expect(await run(null)).toBeNull();
  });
  it("every /hq page and action calls the gate, and none is reachable without it", () => {
    for (const f of ["app/hq/layout.tsx", "app/hq/page.tsx", "app/hq/schools/page.tsx"]) expect(readFileSync(f, "utf8"), f).toMatch(/requirePlatformAdmin\(\)/);
    const actions = readFileSync("app/hq/actions.ts", "utf8");
    expect((actions.match(/export async function/g) ?? []).length).toBe((actions.match(/await requirePlatformAdmin\(\)/g) ?? []).length);
    expect(readFileSync("lib/hq/server.ts", "utf8")).toMatch(/notFound\(\)/);
  });
  it("estimates MRR from active schools only", () => expect(estimateMrr(3, 1200)).toBe(3 * 1499 + 1200 * 10));
});

describe("passwords and billing state", () => {
  it("enforces a strong password", () => {
    expect(passwordProblem("short1!A")).toMatch(/10/);
    expect(passwordProblem("alllowercase123!")).toMatch(/upper/);
    expect(passwordProblem("NoNumbersHere!!")).toMatch(/number/);
    expect(passwordProblem("NoSymbols12345A")).toMatch(/symbol/);
    expect(passwordProblem("Password123!x")).toMatch(/guess/);
    expect(passwordProblem("Rahul.Sharma1!", { email: "rahul.sharma@school.in" })).toMatch(/email/);
    expect(passwordProblem("Blue-Tiger#2027x")).toBeNull();
  });
  it("describes the trial", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    expect(trialState("trial", ["2026-12-11T00:00:00Z", null], now)).toMatchObject({ daysLeft: 10, headline: "10 days left", tone: "ok" });
    expect(trialState("trial", ["2026-12-02T00:00:00Z"], now).tone).toBe("warn");
    expect(trialState("trial", ["2026-11-30T00:00:00Z"], now).headline).toBe("Ended");
    expect(trialState("active", [], now).headline).toBe("Active");
    expect(trialState("suspended", [], now).tone).toBe("bad");
  });
});

describe("onboarding provisioning", () => {
  const base = { schoolName: "Sunrise Public School", city: "Pune", state: "Maharashtra", board: "CBSE", strength: "300-700", slug: "sunrise" };
  it.each(THEME_IDS)("builds a complete, valid flagship site for theme %s", (themeId) => {
    const p = buildProvisionPayload(onboardingToProvision(OnboardingSchema.parse({ ...base, themeId }), { id: "30000000-0000-4000-8000-0000000000aa", fullName: "Meena", phone: "+919876543210" }));
    expect(p.tenant).toMatchObject({ theme_id: themeId, status: "trial", slug: "sunrise" });
    const types = new Set([...p.global_blocks, ...p.pages.flatMap((x) => x.blocks)].map((b) => b.block_type));
    expect(types.size).toBe(10);
    expect(p.entitlements.every((e) => e.valid_until && Date.parse(e.valid_until) > Date.now() + 13 * 864e5)).toBe(true);
    expect(p.actor).toMatchObject({ user_id: "30000000-0000-4000-8000-0000000000aa", role: "principal" });
  });
  it("rejects a reserved or malformed subdomain and unknown themes", () => {
    expect(OnboardingSchema.safeParse({ ...base, themeId: "royal-oxford", slug: "admin" }).success).toBe(false);
    expect(OnboardingSchema.safeParse({ ...base, themeId: "neon" }).success).toBe(false);
  });
});

const env = (over: Partial<BlockEnv> = {}): BlockEnv => ({ tenantId: "t1", tenantName: "Drona Public School", lang: "en", query: {}, basePath: "/demo", sitePrefix: "/demo", demo: true, canEnquire: false, disclosures: [], media: [], navPages: [], ...over });
const demoRows = (): BlockRow[] => {
  const p = buildProvisionPayload(demoCbseInput(Date.parse("2026-11-28T00:00:00Z")));
  return [...p.global_blocks, ...p.pages.flatMap((x) => x.blocks)].map((b, i) => ({ id: `b${i}`, blockType: b.block_type, variant: b.variant ?? null, position: b.position, enabled: true, content: b.content }));
};

describe("flagship site renders demo-cbse", () => {
  const blocks = selectRenderableBlocks(demoRows(), () => true);
  const html = renderToStaticMarkup(createElement(BlockRenderer, { blocks, env: env() }));
  const noImg = html.replace(/<img\b[^>]*>/g, ""); // next/image adds its own framework style attribute
  it("renders every flagship section", () => {
    expect(blocks.map((b) => b.type)).toHaveLength(10);
    for (const needle of ["Utility and compliance", "School Portal Login", "CBSE Mandatory Disclosure", "Admissions Open 2027–28", "CBSE Affiliation No.", "Student–Teacher Ratio", "Years of Legacy", "Board Results",
      "From the Principal", "Vision", "Mission", "Foundational", "Preparatory", "Senior Secondary", "Board Toppers", "What parents say", "Smart Classrooms", "Notice Board"]) expect(html, needle).toContain(needle);
  });
  it("mounts under /demo and keeps the enquiry form off", () => {
    expect(html).toContain('href="/demo/mandatory-public-disclosure"');
    expect(html).not.toContain('action="/api/enquiry"');
    expect(html).toContain("live demo school");
  });
  it("emits no inline style attributes (strict CSP)", () => expect(noImg).not.toMatch(/\sstyle=/));
  it("the phone dock has Home, Call, Apply, WhatsApp and Login", () => {
    const src = readFileSync("components/site/PhoneDock.tsx", "utf8");
    for (const l of ["Home", "Call", "WhatsApp", "Apply", "Login"]) expect(src).toContain(l);
    // Login opens the school's own sign-in (/s/<slug>/login, tests/school-signin.test.ts)
    expect(src).toContain("schoolLoginHref(");
  });
  it("the theme switcher offers all five themes and is gated to preview tenants", () => {
    const src = readFileSync("components/site/SiteFrame.tsx", "utf8");
    expect(src).toMatch(/site\.previewEnabled/);
    for (const t of THEME_IDS) expect(src + readFileSync("lib/site/context.ts", "utf8")).toContain(t);
  });
});

describe("notice board tabs", () => {
  const notices = [
    { id: "a", title: "Admissions open", date: "2026-11-27", category: "Admissions", classes: [], pinned: false },
    { id: "b", title: "Date sheet", date: "2026-11-01", category: "Exams", classes: [], pinned: false },
    { id: "c", title: "Winter break", date: "2026-10-01", category: "Holidays", classes: [], pinned: false },
  ];
  const render = (query: BlockEnv["query"]) => renderToStaticMarkup(createElement(NoticeBoardBlock, { c: { notices } as never, env: env({ query }), now: new Date("2026-11-28T00:00:00Z") }));
  it("shows All/Admissions/Exams/Holidays and a NEW badge only on recent notices", () => {
    const h = render({});
    for (const t of ["All", "Admissions", "Exams", "Holidays"]) expect(h).toContain(`>${t}<`);
    expect((h.match(/>NEW</g) ?? []).length).toBe(1);
  });
  it("filters by category", () => {
    const h = render({ category: "Exams" });
    expect(h).toContain("Date sheet"); expect(h).not.toContain("Winter break"); expect(h).not.toContain("Admissions open");
  });
});

describe("marketing and auth surfaces", () => {
  it("homepage drops the breach-clock block and links the required routes", () => {
    const s = readFileSync("app/(marketing)/page.tsx", "utf8");
    expect(s).not.toMatch(/72-hour|The deadline/);
    for (const l of ["/signup", "/login", "/demo", "/pricing", "/dpdp-readiness-check", "/platform", "/philosophy/indian-educational-heritage"]) expect(s, l).toContain(l);
    expect(s).toContain("Honouring the wisdom of education."); expect(s).toContain("Empowering its future.");
    expect(s).toContain("Build a stronger digital foundation");
  });
  it("header carries Sign In and Start Free Trial", () => {
    const s = readFileSync("components/marketing/MarketingChrome.tsx", "utf8");
    for (const l of ["Platform", "Solutions", "School Websites", "Our Philosophy", "Resources", "Pricing", 'href="/login"', 'href="/signup"', "Start Free Trial"]) expect(s, l).toContain(l);
  });
  it("auth pages share one glass shell with a gold frame", () => expect(readFileSync("components/auth/AuthShell.tsx", "utf8")).toMatch(/dq-auth-bg[\s\S]*dq-auth-frame[\s\S]*dq-auth-card/));
});

describe("Supabase email templates match the auth flows", () => {
  const t = (n: string) => readFileSync(`supabase/templates/${n}.html`, "utf8");
  it("link templates verify a token hash on our own callback (works on any device), code templates carry the token", () => {
    const types: Record<string, string> = { signup: "signup", reset_pass: "recovery", invite: "invite", change_email: "email_change" };
    for (const [n, type] of Object.entries(types)) {
      expect(t(n), n).toContain(`{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&amp;type=${type}`);
      expect(t(n), n).not.toContain("{{ .ConfirmationURL }}");
    }
    for (const n of ["otp", "reauth"]) expect(t(n), n).toContain("{{ .Token }}");
  });
  it("sign-up and password-reset emails carry a link only, no 6-digit code", () => {
    for (const n of ["signup", "reset_pass"]) { expect(t(n), n).not.toContain("{{ .Token }}"); expect(t(n), n).not.toMatch(/6-digit/i); }
  });
  it("sign-up and reset are confirmed by the emailed link, with no code step", () => {
    const a = readFileSync("app/(auth)/actions.ts", "utf8");
    for (const gone of ["verifySignupAction", "verifyResetCodeAction", 'type: "recovery"']) expect(a).not.toContain(gone);
    expect(a).not.toMatch(/verifyOtp\([^)]*type: "signup"/);
    expect(a).toContain("/auth/callback?next=/onboarding");
  });
});
