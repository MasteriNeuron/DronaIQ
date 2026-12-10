import { notFound } from "next/navigation";
import { DEFAULT_SETTINGS, publicConfig } from "@/lib/aira/server";
import { buildIndex } from "@/lib/aira/engine";
import { samplePack } from "@/lib/aira/sample";
import { airaThemeCss, alternativeThemes, airaThemeById, validAiraThemes } from "@/lib/aira/theme";
import { MockAdmin } from "./MockAdmin";

/** Development-only: the admin console with sample data in place of the APIs. 404 unless AIRA_PREVIEW=1. */
export default async function AdminPreview({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (process.env.AIRA_PREVIEW !== "1") notFound();
  const sp = await searchParams;
  const pack = samplePack();
  const theme = airaThemeById("sapphire-sun--soft")!;
  const settings = { tenant_id: pack.tenantId, ...DEFAULT_SETTINGS, contact_phone: "+919876543210", contact_email: "office@dronapublic.edu.in", contact_whatsapp: "+919876543210", contact_address: pack.contact.address!, map_url: pack.contact.mapUrl!, operating_hours: pack.contact.hours! };
  // eslint-disable-next-line react-hooks/purity -- development-only preview with sample dates
  const config = { ...publicConfig({ pack, index: buildIndex(pack), settings, at: Date.now(), restricted: new Map() }, "demo", theme, "public"), scope: "demo" as const, demoPack: pack };
  const themes = validAiraThemes();
  return (
    <div className="min-h-dvh bg-[#F5F6FA] p-4 sm:p-8">
      <link rel="stylesheet" href="/aira/aira.css?v=1" />
      <MockAdmin tab={sp.tab ?? "look"} data={{
        settings: { ...settings, has_custom_avatar: false, custom_avatar: null },
        preview: { config, siteTheme: theme.id, alternatives: alternativeThemes(theme, 6).map((t) => t.id) },
        themes: { items: themes.map((t) => ({ id: t.id, paletteId: t.paletteId, name: t.paletteName, variant: t.variant, dark: t.dark, swatch: [t.tokens.bg, t.tokens.blob1, t.tokens.blob2, t.tokens.accent, t.tokens.brandInk] })), css: themes.map((t) => airaThemeCss(t)).join("") },
        facts: { items: pack.facts.slice(0, 6).map((f) => ({ ...f, status: "active" })) },
        notices: { items: pack.notices.map((n) => ({ ...n, status: "published", show_in_assistant: true })) },
        safety: { events: [
          { id: "e1", subject: "Visitor #A41F09", source: "auto", category: "abuse", severity: "medium", excerpt: "this school is ****", status: "open", created_at: new Date().toISOString() },
          { id: "e2", subject: "Visitor #77C2D1", source: "auto", category: "privacy_probe", severity: "medium", excerpt: "give me the phone number of the girl in class 5", status: "open", created_at: new Date().toISOString() },
          { id: "e3", subject: "Visitor #0B19E4", source: "user_report", category: "wrong_answer", severity: "low", excerpt: "Tuition is ₹3,500 a month…", status: "open", created_at: new Date().toISOString() },
        // eslint-disable-next-line react-hooks/purity -- development-only preview with sample dates
        ], restrictions: [{ id: "r1", subject: "Visitor #9F21AA", status: "active", ends_at: new Date(Date.now() + 2 * 86400000).toISOString(), reason: "3 confirmed safety flags in 30 days", appeal_text: "I was only joking with my friend, sorry. Please allow me to ask about admission." }] },
        handovers: { items: [{ id: "h1", kind: "visit", contact_name: "Priya Sharma", phone: "+919812345678", child_class: "Nursery", preferred_time: "Saturday morning", message: "We would like to see the campus.", status: "new", created_at: new Date().toISOString(), admission_lead_id: "x" },
          // eslint-disable-next-line react-hooks/purity -- development-only preview with sample dates
          { id: "h2", kind: "fees", contact_name: "Rakesh Verma", phone: "+919898989898", status: "in_progress", created_at: new Date(Date.now() - 86400000).toISOString() }] },
        analytics: { totals: { conversations: 1284, visitors: 963, questions: 3410, unanswered: 212, handovers: 41, leads: 27, flagged: 9 },
          daily: Array.from({ length: 30 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, "0")}`, questions: 60 + Math.round(60 * Math.abs(Math.sin(i / 3))), unanswered: 4 + (i % 7), conversations: 30 })),
          topics: [["admissions", 820], ["fees", 640], ["calendar", 410], ["transport", 300], ["contact", 280], ["eligibility", 210]],
          unanswered: [{ q: "is there a swimming pool", n: 14 }, { q: "do you have day care on saturday", n: 9 }, { q: "what is the teacher student ratio", n: 6 }], stored: { sessions: 1284, messages: 7820 } },
      }} />
    </div>
  );
}
