import type { ProvisionInput } from "./provision";
import { flagshipBlocks } from "./flagship";

const DAY = 86_400_000;
const iso = (now: number, days: number) => new Date(now + days * DAY).toISOString();
const day = (now: number, ago: number) => new Date(now - ago * DAY).toISOString().slice(0, 10);

/** The flagship template, filled with realistic demo copy. Dates are relative so NEW badges always show on the freshest notices. */
function demoSite(now: number) {
  const contact = { address: "Sector 12, Vidyadhar Nagar, Jaipur 302039", phone: "+91 141 400 0000", email: "office@demo-cbse.example", whatsapp: "9876543210" };
  const { homeBlocks, globalBlocks } = flagshipBlocks({
    name: "Drona Public School", board: "CBSE", city: "Jaipur", state: "Rajasthan", principalName: "Dr. R. C. Chaudhary", contact, hasCbse: true, hasCrm: true, now, affiliationNo: "1730XXX",
    extra: {
      hero: {
        headline: { en: "Where curiosity becomes character", hi: "जहाँ जिज्ञासा बनती है चरित्र" },
        subheadline: { en: "A CBSE school in Jaipur, Nursery to Class XII, with small classes and big ideas.", hi: "जयपुर में CBSE विद्यालय, नर्सरी से कक्षा XII।" },
        stats: [{ value: "1730XXX", label: { en: "CBSE Affiliation No.", hi: "CBSE सम्बद्धता क्र." } }, { value: "25:1", label: { en: "Student–Teacher Ratio", hi: "विद्यार्थी–शिक्षक अनुपात" } },
                { value: "28+", label: { en: "Years of Legacy", hi: "वर्षों की विरासत" } }, { value: "100%", label: { en: "Board Results", hi: "बोर्ड परिणाम" } }],
        highlights: ["Atal Tinkering Lab", "24,000-book library", "Inter-house sports league", "Smart classrooms"],
        motto: { en: "Tamaso mā jyotirgamaya", hi: "तमसो मा ज्योतिर्गमय" },
        announcement: { label: { en: "Admissions open for 2027–28", hi: "सत्र 2027–28 के लिए प्रवेश प्रारंभ" }, href: "/#admissions" },
        slides: [
          { key: "/photos/school/students-campus.webp", alt: "Students walking across the school campus", caption: "Our campus" },
          { key: "/photos/school/classroom.webp", alt: "A teacher with a primary class", caption: "Small classes" },
          { key: "/photos/school/robotics.webp", alt: "Students building a robot", caption: "Robotics club" },
          { key: "/photos/school/sports-triumph.webp", alt: "A student winning a race on sports day", caption: "Annual sports day" },
          { key: "/photos/school/dance-function.webp", alt: "Students performing a classical dance", caption: "Annual function" },
        ],
      },
      gallery: {
        heading: { en: "Life at school", hi: "विद्यालय जीवन" },
        videoTitle: { en: "Take a video tour of our campus", hi: "विद्यालय का वीडियो भ्रमण" },
        photos: [
          { key: "/photos/school/science-team.webp", alt: "Students presenting a renewable energy model", caption: "Science exhibition" },
          { key: "/photos/school/holi.webp", alt: "Students celebrating Holi", caption: "Holi" },
          { key: "/photos/school/library.webp", alt: "Students reading in the library", caption: "Library" },
          { key: "/photos/school/football-match.webp", alt: "Inter-house football match", caption: "Inter-house football" },
          { key: "/photos/school/art-competition.webp", alt: "Students painting at an art competition", caption: "Art competition" },
          { key: "/photos/school/diwali-rangoli.webp", alt: "Students making a Diwali rangoli", caption: "Diwali" },
          { key: "/photos/school/debate.webp", alt: "A student speaking at a debate", caption: "Debate" },
          { key: "/photos/school/eid.webp", alt: "Students celebrating Eid", caption: "Eid" },
          { key: "/photos/school/quiz.webp", alt: "Inter-house quiz competition", caption: "Quiz" },
          { key: "/photos/school/school-bus.webp", alt: "Students boarding the school bus", caption: "Safe transport" },
        ],
      },
      principal: {
        portraitKey: "/photos/school/principal-chaudhary.webp",
        credentials: ["Ph.D. (Education)", "M.Ed.", "28 years in school leadership"],
        message: { en: "Every child arrives with a spark. Our work is to protect it, feed it and teach it to carry light for others.", hi: "हर बच्चा एक चिंगारी लेकर आता है। हमारा काम उसे सहेजना, संवारना और दूसरों के लिए उजाला बनना सिखाना है।" },
        vision: { en: "To nurture thoughtful, confident citizens who lead with integrity.", hi: "ऐसे विचारशील, आत्मविश्वासी नागरिक गढ़ना जो सत्यनिष्ठा से नेतृत्व करें।" },
        mission: { en: "Excellent teaching, strong values and a safe campus where every child is known by name.", hi: "उत्कृष्ट शिक्षण, दृढ़ मूल्य और सुरक्षित परिसर जहाँ हर बच्चे को नाम से जाना जाए।" },
        leadership: [{ name: "Mr. Anil Verma", role: "Vice Principal", bio: "Physics, 22 years" }, { name: "Ms. Kavita Rao", role: "Academic Coordinator", bio: "English, 18 years" }],
      },
      notices: [
        { id: "n1", title: { en: "Admissions open for 2027–28: Nursery to IX", hi: "सत्र 2027–28 के लिए प्रवेश प्रारम्भ" }, date: day(now, 1), category: "Admissions", classes: [], pinned: true, url: "https://example.com/admissions.pdf" },
        { id: "n2", title: { en: "Class X pre-board exam date sheet", hi: "कक्षा X प्री-बोर्ड डेट शीट" }, date: day(now, 3), category: "Exams", classes: ["X"], url: "https://example.com/datesheet.pdf" },
        { id: "n3", title: "Winter vacation schedule", date: day(now, 5), category: "Holidays", classes: [], url: "https://example.com/winter.pdf" },
        { id: "n4", title: "Registration for Nursery closes 15 December", date: day(now, 12), category: "Admissions", classes: [] },
        { id: "n5", title: "Class XII practical examination schedule", date: day(now, 20), category: "Exams", classes: ["XII"] },
        { id: "n6", title: "Republic Day holiday", date: day(now, 28), category: "Holidays", classes: [] }],
      academics: {},
      faculty: {
        members: [{ name: "Mr. Anil Verma", role: "Vice Principal", qualification: "M.Sc., B.Ed.", subject: "Physics" }, { name: "Ms. Kavita Rao", role: "PGT", qualification: "M.A., B.Ed.", subject: "English" }, { name: "Mr. Sandeep Joshi", role: "PGT", qualification: "M.Sc., B.Ed.", subject: "Chemistry" }],
        achievements: [{ title: "CBSE Cluster Topper, Class XII Science", year: "2026" }, { title: { en: "National Robotics Olympiad finalists", hi: "राष्ट्रीय रोबोटिक्स ओलंपियाड फाइनलिस्ट" }, year: "2025" }],
        toppers: [{ name: "Aarav M.", exam: "Class XII Science", score: "98.2%", year: "2026" }, { name: "Ishita R.", exam: "Class XII Commerce", score: "97.6%", year: "2026" }, { name: "Vihaan S.", exam: "Class X", score: "99.0%", year: "2026" }, { name: "Anaya K.", exam: "Class X", score: "98.4%", year: "2026" }],
        testimonials: [{ quote: "My daughter looks forward to school every morning. The teachers genuinely know her.", name: "Parent of Class V student", relation: "Jaipur" }, { quote: { en: "Clear communication, safe transport and real attention to each child.", hi: "स्पष्ट संवाद, सुरक्षित परिवहन और हर बच्चे पर वास्तविक ध्यान।" }, name: "Parent of Class VIII student" }, { quote: "The board preparation was calm, structured and kind.", name: "Parent of Class X student" }],
      },
    },
  });
  const [header, footer] = [globalBlocks.find((b) => b.block_type === "header")!, globalBlocks.find((b) => b.block_type === "footer")!];
  footer.content = { ...footer.content,
    transport: { summary: { en: "GPS-tracked buses with trained attendants on every route.", hi: "हर मार्ग पर प्रशिक्षित परिचारक और GPS युक्त बसें।" },
      safetyPoints: [{ en: "Speed governors and CCTV in every bus", hi: "हर बस में स्पीड गवर्नर और CCTV" }, { en: "Female attendant on all routes", hi: "सभी मार्गों पर महिला परिचारिका" }, { en: "Verified drivers; annual medical checks", hi: "सत्यापित चालक; वार्षिक स्वास्थ्य जांच" }] },
    contact: { ...(footer.content.contact as object), mapUrl: "https://maps.google.com/?q=Vidyadhar+Nagar+Jaipur" },
    legalLinks: [{ label: "Privacy Policy", href: "/privacy" }, { label: "Terms", href: "/terms" }], social: [{ label: "YouTube", href: "https://www.youtube.com/@dronaiq" }] };
  header.content = { ...header.content, announcements: [{ en: "Parent–teacher meeting on Saturday", hi: "शनिवार को अभिभावक-शिक्षक बैठक" }] };
  const admissions = homeBlocks.find((b) => b.block_type === "admissions")!;
  admissions.content = { ...admissions.content,
    ageCriteria: [{ grade: "Nursery", minAge: "3 years by 31 March" }, { grade: "Class I", minAge: "6 years by 31 March" }],
    feeOverview: [{ grade: "Nursery–V", fee: "₹ 9,500 / month" }, { grade: "VI–VIII", fee: "₹ 11,000 / month" }, { grade: "IX–XII", fee: "₹ 13,000 / month" }],
    classesOpen: ["Nursery", "KG", "I", "VI", "IX"] };
  return { globalBlocks, pages: [{ slug: "", title: "Home", status: "published" as const, show_in_nav: false, sort_order: 0,
    seo: { description: "Drona Public School, Jaipur: a CBSE senior secondary school (Nursery–XII)." }, blocks: homeBlocks }] };
}

/** demo-cbse: a realistic CBSE school using ALL 10 blocks and a populated Appendix IX. Dates are relative to `now`
 *  so the certificate-expiry events can be demonstrated at 60 / 30 / 7 days. */
export function demoCbseInput(now = Date.now()): ProvisionInput {
  const d = (section: string, item_key: string, label: string, value: string | null, extra: Record<string, unknown> = {}, order = 0) =>
    ({ section, item_key, label, value, display_order: order, ...extra }) as never;
  return {
    slug: "demo-cbse", name: "Drona Public School", board: "CBSE", city: "Jaipur", state: "Rajasthan", studentBand: "1000-2000",
    themeId: "royal-oxford", status: "trial", planTier: "pro",
    plugins: ["website_core", "cbse_disclosure", "admission_crm", "whatsapp_hub", "dpdp_vault", "fee_recovery", "principal_pulse"],
    contact: { address: "Sector 12, Vidyadhar Nagar, Jaipur 302039", phone: "+91 141 400 0000", email: "office@demo-cbse.example", whatsapp: "9876543210" },
    brandConfig: { allowThemePreview: true, demo: true, social: [{ label: "YouTube", href: "https://www.youtube.com/@dronaiq" }] },
    principalName: "Dr. R. C. Chaudhary",
    overrides: {
      ...demoSite(now),
      disclosures: [
        d("general_information", "school_name", "Name of the school", "Drona Public School", {}, 1),
        d("general_information", "affiliation_no", "Affiliation / Recognition No.", "1730XXX (demo)", {}, 2),
        d("general_information", "school_code", "School code", "24XXX (demo)", {}, 3),
        d("general_information", "postal_address", "Complete address with PIN code", "Sector 12, Vidyadhar Nagar, Jaipur 302039", {}, 4),
        d("general_information", "principal_name", "Principal name and qualification", "Dr. R. C. Chaudhary, Ph.D., M.Ed.", {}, 5),
        d("documents_and_information", "affiliation_letter", "Copy of affiliation letter and recent extension", "Valid upto 31 Mar 2030", { document_url: "https://example.com/aff.pdf", self_attested: true }, 101),
        d("documents_and_information", "fire_safety_certificate", "Valid fire safety certificate", "Issued by Rajasthan Fire Services", { document_url: "https://example.com/fire.pdf", self_attested: true, issued_on: "2025-12-01", expiry_date: iso(now, 6) }, 102),
        d("documents_and_information", "building_safety_certificate", "Valid building safety certificate", "Structural engineer certified", { document_url: "https://example.com/bldg.pdf", self_attested: true, expiry_date: iso(now, 25) }, 103),
        d("documents_and_information", "water_health_sanitation", "Water, health and sanitation certificates", "Municipal Corporation", { document_url: "https://example.com/water.pdf", self_attested: true, expiry_date: iso(now, 55) }, 104),
        d("documents_and_information", "fee_structure", "Fee structure of the school", "As per the admissions section", { document_url: "https://example.com/fee.pdf", self_attested: true }, 105),
        d("results_and_academics", "result_class_x", "Result of Class X (last three years)", "2026: 99% · 2025: 98% · 2024: 97%", {}, 201),
        d("results_and_academics", "result_class_xii", "Result of Class XII (last three years)", "2026: 98% · 2025: 97% · 2024: 96%", {}, 202),
        d("staff_teaching", "total_teachers", "Total number of teachers (PGT / TGT / PRT)", "PGT 22 · TGT 38 · PRT 30", {}, 301),
        d("staff_teaching", "teacher_section_ratio", "Teachers-section ratio", "1.8 : 1", {}, 302),
        d("staff_teaching", "counsellor", "Counsellor and wellness teacher", "Ms. Isha Mehta, M.A. (Psychology)", {}, 303),
        d("school_infrastructure", "campus_area", "Total campus area", "18,000 sq. m", {}, 401),
        d("school_infrastructure", "classrooms", "Number and size of classrooms", "62 classrooms, 55 sq. m each", {}, 402),
        d("school_infrastructure", "labs", "Laboratories (science, computer)", "6 labs, 90 sq. m each", {}, 403),
        d("school_infrastructure", "library", "Library", "24,000 books · 300 sq. m", {}, 404),
        d("school_infrastructure", "washrooms", "Separate washrooms: boys and girls", "48 (24 + 24)", {}, 405),
      ],
      media: [
        { file: "public/library.webp", album: "Campus", caption: "Library", alt_text: "Reading hall with shelves", contains_students: false, is_public: true, sort_order: 1 },
        { file: "public/science-lab.webp", album: "Campus", caption: "Science lab", alt_text: "Empty physics laboratory", contains_students: false, is_public: true, sort_order: 2 },
        { file: "public/annual-day.webp", album: "Events", caption: "Annual Day", alt_text: "Students on stage", contains_students: true, parental_consent_verified: true, is_public: true, sort_order: 3 },
        { file: "public/sports-day-draft.webp", album: "Events", caption: "Sports day (pending consent)", alt_text: "Students racing", contains_students: true, parental_consent_verified: false, is_public: false, sort_order: 4 },
      ],
    },
  };
}
