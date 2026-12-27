import type { BlockType } from "@/lib/site/blocks";
import { istToday } from "@/lib/admin/format";

export interface Blk { block_type: BlockType; variant: string | null; position: number; enabled: boolean; content: Record<string, unknown> }
export interface FlagshipOpts {
  name: string; board: string; city?: string; state?: string; principalName?: string;
  contact: { address: string; phone?: string; email?: string; whatsapp?: string };
  hasCbse: boolean; hasCrm: boolean; now?: number; affiliationNo?: string;
  /** Overrides for specific blocks' content (used by the demo seed to carry real-looking numbers). */
  extra?: { hero?: Record<string, unknown>; principal?: Record<string, unknown>; notices?: unknown[]; faculty?: Record<string, unknown>; gallery?: Record<string, unknown>; academics?: Record<string, unknown> };
}

const en = (e: string, hi: string) => ({ en: e, hi });

/** Admission session label: from October onwards the next session is the one being admitted. */
export function admissionSession(now = Date.now()): string {
  const d = new Date(now); const start = d.getUTCMonth() >= 9 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
  return `${start}–${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Starter content for a pre-school or play school: programmes by age and pre-school spaces in place of school stages. */
export function preschoolExtra(o: { name: string }): NonNullable<FlagshipOpts["extra"]> {
  return {
    hero: {
      headline: en(`A happy first school at ${o.name}`, `${o.name}: बच्चों का पहला खुशहाल विद्यालय`),
      subheadline: en("Play-based learning for little ones, with caring teachers and a safe campus.", "छोटे बच्चों के लिए खेल-आधारित शिक्षा।"),
      ctaLabel: en("Book a campus visit", "परिसर देखने आएँ"),
      stats: [{ value: "4", label: en("Age-based programmes", "आयु-आधारित कार्यक्रम") }, { value: "2–6", label: en("Years of age", "वर्ष की आयु") }],
      highlights: [],
    },
    academics: {
      stages: [
        { id: "playgroup", label: en("Playgroup", "प्लेग्रुप"), grades: "2 to 3 years", summary: en("A gentle first step away from home: songs, play and new friends.", "घर से बाहर पहला कदम: गीत, खेल और नए दोस्त।"), subjects: [en("Rhymes", "कविताएँ"), en("Sensory play", "संवेदी खेल"), en("Settling in", "घुलना-मिलना")] },
        { id: "nursery", label: en("Nursery", "नर्सरी"), grades: "3 to 4 years", summary: en("Early language, numbers and creativity through stories and art.", "कहानियों और कला से भाषा और अंक।"), subjects: [en("Phonics", "ध्वनि-ज्ञान"), en("Numbers", "संख्याएँ"), en("Art", "कला")] },
        { id: "lkg", label: en("LKG", "एलकेजी"), grades: "4 to 5 years", summary: en("Reading readiness and early independence.", "पढ़ने की तैयारी और आत्मनिर्भरता।"), subjects: [en("Reading", "पढ़ना"), en("Writing", "लिखना"), en("Projects", "परियोजनाएँ")] },
        { id: "ukg", label: en("UKG", "यूकेजी"), grades: "5 to 6 years", summary: en("Confident and ready for Class 1.", "कक्षा 1 के लिए तैयार।"), subjects: [en("Reading", "पढ़ना"), en("Number work", "गणना"), en("Show and tell", "दिखाओ और बताओ")] }],
      highlights: [en("Play-based learning", "खेल-आधारित शिक्षा"), en("Small groups", "छोटे समूह")],
    },
    gallery: {
      heading: en("Our campus", "हमारा परिसर"),
      facilities: [
        { id: "play-area", label: "Play area", summary: en("Space to run, climb and play.", "दौड़ने, चढ़ने और खेलने की जगह।") },
        { id: "reading-corner", label: "Reading corner", summary: en("Picture books and quiet story time.", "चित्र पुस्तकें और कहानी का समय।") },
        { id: "activity-room", label: "Activity room", summary: en("Art, music and movement.", "कला, संगीत और गतिविधियाँ।") }],
    },
  };
}

/** The universal flagship site: header (utility strip), 10 home blocks, footer. Pure data, so every school gets the same quality. */
export function flagshipBlocks(o: FlagshipOpts): { homeBlocks: Blk[]; globalBlocks: Blk[] } {
  const session = admissionSession(o.now);
  const today = istToday(o.now === undefined ? undefined : new Date(o.now).getTime());
  const where = o.city ?? "India";
  const nav = [
    en("Academics", "शैक्षणिक"), en("Admissions", "प्रवेश"), en("Notices", "सूचना"),
  ].map((label, i) => ({ label, href: ["/#academics", "/#admissions", "/#notices"][i]! }))
    .concat(o.hasCbse ? [{ label: en("Mandatory Disclosure", "अनिवार्य प्रकटीकरण"), href: "/mandatory-public-disclosure" }] : [])
    .concat([{ label: en("Contact", "संपर्क"), href: "/#contact" }]);
  const homeBlocks: Blk[] = [
    { block_type: "hero", variant: "split", position: 10, enabled: true, content: {
      headline: en(`Welcome to ${o.name}`, `${o.name} में आपका स्वागत है`),
      subheadline: en(`A ${o.board} school in ${where}, committed to every child.`, "हर बच्चे के उज्ज्वल भविष्य के लिए समर्पित।"),
      ctaLabel: o.hasCrm ? en("Enquire for admission", "प्रवेश हेतु पूछताछ") : en("Contact us", "संपर्क करें"), ctaHref: o.hasCrm ? "/#admissions" : "/#contact",
      imageAlt: `${o.name} campus`,
      stats: [{ value: o.board, label: en("Board", "बोर्ड") }, { value: "NEP 2020", label: en("Aligned curriculum", "NEP के अनुरूप पाठ्यक्रम") }, { value: "Nursery–XII", label: en("Classes", "कक्षाएँ") }, { value: "EN · हिन्दी", label: en("Bilingual site", "द्विभाषी साइट") }],
      highlights: ["Science & computer labs", "Library", "Sports & athletics", "Smart classrooms"],
      ...o.extra?.hero } },
    { block_type: "principal_desk", variant: null, position: 20, enabled: true, content: {
      name: o.principalName ?? "Principal", title: "Principal", credentials: [],
      message: en("Welcome to our school. Our principal's message will appear here.", "हमारे विद्यालय में आपका स्वागत है। यहाँ प्रधानाचार्य का संदेश दिखाई देगा।"),
      vision: en("An inclusive school where every child learns with curiosity and confidence.", "ऐसा समावेशी विद्यालय जहाँ हर बच्चा जिज्ञासा और आत्मविश्वास से सीखे।"),
      mission: en("Strong academics, good character and a safe, joyful campus.", "सशक्त शिक्षा, अच्छा चरित्र और सुरक्षित, आनंदमय परिसर।"),
      leadership: [], ...o.extra?.principal } },
    { block_type: "academics", variant: null, position: 30, enabled: true, content: {
      stages: [
        { id: "foundational", label: en("Foundational (3–8 yrs)", "आधारभूत (3–8 वर्ष)"), grades: "Nursery – Class II", summary: en("Play-based, activity-led learning with early literacy and numeracy.", "खेल-आधारित, गतिविधि-केंद्रित शिक्षा।"), subjects: [en("Language", "भाषा"), en("Numeracy", "संख्या-ज्ञान"), en("Art & Craft", "कला एवं शिल्प"), en("Music", "संगीत"), en("Play", "खेल")] },
        { id: "preparatory", label: en("Preparatory (8–11 yrs)", "प्रारम्भिक (8–11 वर्ष)"), grades: "Classes III – V", summary: en("Building core skills through discovery and projects.", "खोज और परियोजनाओं से मूल कौशल।"), subjects: [en("English", "अंग्रेज़ी"), en("Hindi", "हिन्दी"), en("Mathematics", "गणित"), en("EVS", "पर्यावरण अध्ययन"), en("Computer Basics", "कंप्यूटर की मूल बातें")] },
        { id: "middle", label: en("Middle (11–14 yrs)", "माध्यमिक पूर्व (11–14 वर्ष)"), grades: "Classes VI – VIII", summary: en("Concept depth, labs and experiential learning.", "अवधारणाओं की गहराई और प्रयोगशाला शिक्षा।"), subjects: [en("English", "अंग्रेज़ी"), en("Hindi", "हिन्दी"), en("Mathematics", "गणित"), en("Science", "विज्ञान"), en("Social Science", "सामाजिक विज्ञान"), en("Skills", "कौशल")] },
        { id: "senior-secondary", label: en("Secondary & Senior Secondary (14–18 yrs)", "माध्यमिक एवं उच्च माध्यमिक (14–18 वर्ष)"), grades: "Classes IX – XII", summary: en("Board preparation, streams and career guidance.", "बोर्ड तैयारी, विषय-धाराएँ और करियर मार्गदर्शन।"), subjects: [en("Science", "विज्ञान"), en("Commerce", "वाणिज्य"), en("Humanities", "मानविकी"), en("Career counselling", "करियर परामर्श")] }],
      highlights: [en("NEP 2020 aligned 5+3+3+4 structure", "NEP 2020 के अनुरूप 5+3+3+4 संरचना"), en("Competency-based assessment", "योग्यता-आधारित मूल्यांकन")], ...o.extra?.academics } },
    { block_type: "notice_board", variant: null, position: 40, enabled: true, content: { notices: o.extra?.notices ?? [
      { id: "welcome", title: en(`Admissions open for ${session}`, `सत्र ${session} के लिए प्रवेश प्रारम्भ`), date: today, category: "Admissions", classes: [], pinned: true }] } },
    ...(o.hasCbse ? [{ block_type: "cbse_disclosure" as const, variant: null, position: 65, enabled: true, content: {} }] : []),
    { block_type: "admissions", variant: null, position: 60, enabled: true, content: {
      eligibility: en(`Admissions for ${session} are open as per the school's age criteria and seat availability.`, `सत्र ${session} के प्रवेश आयु मानदंड और उपलब्ध सीटों के अनुसार खुले हैं।`),
      ageCriteria: [], steps: [en("Submit the enquiry form", "पूछताछ फ़ॉर्म भरें"), en("Campus visit and counselling", "परिसर भ्रमण और परामर्श"), en("Student interaction", "विद्यार्थी से बातचीत"), en("Document verification and fee payment", "दस्तावेज़ सत्यापन और शुल्क")], feeOverview: [], classesOpen: [] } },
    { block_type: "faculty", variant: null, position: 38, enabled: true, content: { members: [], achievements: [], toppers: [], testimonials: [], ...o.extra?.faculty } },
    { block_type: "gallery", variant: null, position: 35, enabled: true, content: {
      heading: en("Campus Life & Facilities", "कैंपस जीवन एवं सुविधाएँ"),
      facilities: [
        { id: "labs", label: en("Labs", "प्रयोगशालाएँ"), summary: en("Science, computer and language labs for hands-on learning.", "प्रयोग-आधारित शिक्षा के लिए विज्ञान, कंप्यूटर और भाषा प्रयोगशालाएँ।") },
        { id: "library", label: en("Library", "पुस्तकालय"), summary: en("A quiet, well-stocked reading space.", "शांत और समृद्ध पुस्तकालय।") },
        { id: "sports", label: en("Sports", "खेलकूद"), summary: en("Playgrounds and coached sport for every age.", "हर आयु के लिए मैदान और प्रशिक्षित खेल।") },
        { id: "smart-classrooms", label: en("Smart Classrooms", "स्मार्ट कक्षाएँ"), summary: en("Digital boards and blended learning.", "डिजिटल बोर्ड और मिश्रित शिक्षण।") }],
      ...o.extra?.gallery } },
  ];
  const globalBlocks: Blk[] = [
    { block_type: "header", variant: null, position: 0, enabled: true, content: {
      tagline: en("Excellence with values", "मूल्यों के साथ उत्कृष्टता"), bilingual: true, utility: true, whatsappNumber: o.contact.whatsapp, phone: o.contact.phone,
      admissionTicker: en(`Admissions Open ${session}`, `प्रवेश प्रारम्भ ${session}`), affiliationNo: o.affiliationNo,
      announcements: [], nav } },
    { block_type: "footer", variant: null, position: 100, enabled: true, content: {
      contact: { address: o.contact.address, phone: o.contact.phone, email: o.contact.email }, legalLinks: [], social: [] } },
  ];
  return { homeBlocks, globalBlocks };
}
