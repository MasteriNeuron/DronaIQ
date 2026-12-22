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
        highlights: [{ en: "Atal Tinkering Lab", hi: "अटल टिंकरिंग लैब" }, { en: "24,000-book library", hi: "24,000 पुस्तकों का पुस्तकालय" }, { en: "Inter-house sports league", hi: "अंतर-सदन खेल लीग" }, { en: "Smart classrooms", hi: "स्मार्ट कक्षाएँ" }],
        motto: { en: "Tamaso mā jyotirgamaya", hi: "तमसो मा ज्योतिर्गमय" },
        accent: { en: "character", hi: "चरित्र" },
        announcement: { label: { en: "Admissions open for 2027–28", hi: "सत्र 2027–28 के लिए प्रवेश प्रारंभ" }, href: "/#admissions" },
        slides: [
          { key: "/photos/school/dance-function.webp", alt: "Students performing a classical dance", caption: { en: "Annual function", hi: "वार्षिकोत्सव" } },
          { key: "/photos/school/students-campus.webp", alt: "Students walking across the school campus", caption: { en: "Our campus", hi: "हमारा परिसर" } },
          { key: "/photos/school/robotics.webp", alt: "Students building a robot", caption: { en: "Robotics club", hi: "रोबोटिक्स क्लब" } },
          { key: "/photos/school/sports-triumph.webp", alt: "A student winning a race on sports day", caption: { en: "Annual sports day", hi: "वार्षिक खेल दिवस" } },
        ],
      },
      gallery: {
        heading: { en: "Life at school", hi: "विद्यालय जीवन" },
        videoTitle: { en: "Take a video tour of our campus", hi: "विद्यालय का वीडियो भ्रमण" },
        photos: [
          { key: "/photos/school/science-team.webp", alt: "Students presenting a renewable energy model", caption: { en: "Science exhibition", hi: "विज्ञान प्रदर्शनी" } },
          { key: "/photos/school/holi.webp", alt: "Students celebrating Holi", caption: { en: "Holi", hi: "होली" } },
          { key: "/photos/school/library.webp", alt: "Students reading in the library", caption: { en: "Library", hi: "पुस्तकालय" } },
          { key: "/photos/school/football-match.webp", alt: "Inter-house football match", caption: { en: "Inter-house football", hi: "अंतर-सदन फ़ुटबॉल" } },
          { key: "/photos/school/art-competition.webp", alt: "Students painting at an art competition", caption: { en: "Art competition", hi: "कला प्रतियोगिता" } },
          { key: "/photos/school/diwali-rangoli.webp", alt: "Students making a Diwali rangoli", caption: { en: "Diwali", hi: "दीपावली" } },
          { key: "/photos/school/debate.webp", alt: "A student speaking at a debate", caption: { en: "Debate", hi: "वाद-विवाद" } },
          { key: "/photos/school/eid.webp", alt: "Students celebrating Eid", caption: { en: "Eid", hi: "ईद" } },
          { key: "/photos/school/quiz.webp", alt: "Inter-house quiz competition", caption: { en: "Quiz", hi: "प्रश्नोत्तरी" } },
          { key: "/photos/school/school-bus.webp", alt: "Students boarding the school bus", caption: { en: "Safe transport", hi: "सुरक्षित परिवहन" } },
        ],
      },
      principal: {
        portraitKey: "/photos/school/principal-chaudhary.webp",
        title: { en: "Principal", hi: "प्रधानाचार्य" },
        credentials: [{ en: "Ph.D. (Education)", hi: "पीएच.डी. (शिक्षा)" }, "M.Ed.", { en: "28 years in school leadership", hi: "विद्यालय नेतृत्व में 28 वर्ष" }],
        message: { en: "Every child arrives with a spark. Our work is to protect it, feed it and teach it to carry light for others.", hi: "हर बच्चा एक चिंगारी लेकर आता है। हमारा काम उसे सहेजना, संवारना और दूसरों के लिए उजाला बनना सिखाना है।" },
        vision: { en: "To nurture thoughtful, confident citizens who lead with integrity.", hi: "ऐसे विचारशील, आत्मविश्वासी नागरिक गढ़ना जो सत्यनिष्ठा से नेतृत्व करें।" },
        mission: { en: "Excellent teaching, strong values and a safe campus where every child is known by name.", hi: "उत्कृष्ट शिक्षण, दृढ़ मूल्य और सुरक्षित परिसर जहाँ हर बच्चे को नाम से जाना जाए।" },
        leadership: [{ name: "Mr. Anil Verma", role: { en: "Vice Principal", hi: "उप-प्रधानाचार्य" }, bio: { en: "Physics, 22 years", hi: "भौतिकी, 22 वर्ष" } }, { name: "Ms. Kavita Rao", role: { en: "Academic Coordinator", hi: "शैक्षणिक समन्वयक" }, bio: { en: "English, 18 years", hi: "अंग्रेज़ी, 18 वर्ष" } }],
      },
      notices: [
        { id: "n1", title: { en: "Admissions open for 2027–28: Nursery to IX", hi: "सत्र 2027–28 के लिए प्रवेश प्रारम्भ" }, date: day(now, 1), category: "Admissions", classes: [], pinned: true, url: "https://example.com/admissions.pdf" },
        { id: "n2", title: { en: "Class X pre-board exam date sheet", hi: "कक्षा X प्री-बोर्ड डेट शीट" }, date: day(now, 3), category: "Exams", classes: ["X"], url: "https://example.com/datesheet.pdf" },
        { id: "n3", title: { en: "Winter vacation schedule", hi: "शीतकालीन अवकाश की समय-सारिणी" }, date: day(now, 5), category: "Holidays", classes: [], url: "https://example.com/winter.pdf" },
        { id: "n4", title: { en: "Registration for Nursery closes 15 December", hi: "नर्सरी पंजीकरण 15 दिसंबर को बंद" }, date: day(now, 12), category: "Admissions", classes: [] },
        { id: "n5", title: { en: "Class XII practical examination schedule", hi: "कक्षा XII प्रायोगिक परीक्षा की समय-सारिणी" }, date: day(now, 20), category: "Exams", classes: ["XII"] },
        { id: "n6", title: { en: "Republic Day holiday", hi: "गणतंत्र दिवस का अवकाश" }, date: day(now, 28), category: "Holidays", classes: [] }],
      academics: {},
      faculty: {
        members: [{ name: "Mr. Anil Verma", role: { en: "Vice Principal", hi: "उप-प्रधानाचार्य" }, qualification: "M.Sc., B.Ed.", subject: { en: "Physics", hi: "भौतिकी" } }, { name: "Ms. Kavita Rao", role: { en: "PGT", hi: "पीजीटी" }, qualification: "M.A., B.Ed.", subject: { en: "English", hi: "अंग्रेज़ी" } }, { name: "Mr. Sandeep Joshi", role: { en: "PGT", hi: "पीजीटी" }, qualification: "M.Sc., B.Ed.", subject: { en: "Chemistry", hi: "रसायन विज्ञान" } }],
        achievements: [{ title: { en: "CBSE Cluster Topper, Class XII Science", hi: "CBSE क्लस्टर टॉपर, कक्षा XII विज्ञान" }, year: "2026" }, { title: { en: "National Robotics Olympiad finalists", hi: "राष्ट्रीय रोबोटिक्स ओलंपियाड फाइनलिस्ट" }, year: "2025" }],
        toppers: [{ name: "Aarav M.", exam: { en: "Class XII Science", hi: "कक्षा XII विज्ञान" }, score: "98.2%", year: "2026" }, { name: "Ishita R.", exam: { en: "Class XII Commerce", hi: "कक्षा XII वाणिज्य" }, score: "97.6%", year: "2026" }, { name: "Vihaan S.", exam: { en: "Class X", hi: "कक्षा X" }, score: "99.0%", year: "2026" }, { name: "Anaya K.", exam: { en: "Class X", hi: "कक्षा X" }, score: "98.4%", year: "2026" }],
        testimonials: [{ quote: { en: "My daughter looks forward to school every morning. The teachers genuinely know her.", hi: "मेरी बेटी हर सुबह विद्यालय जाने की प्रतीक्षा करती है। शिक्षक उसे सचमुच जानते हैं।" }, name: { en: "Parent of Class V student", hi: "कक्षा V के विद्यार्थी के अभिभावक" }, relation: { en: "Jaipur", hi: "जयपुर" } }, { quote: { en: "Clear communication, safe transport and real attention to each child.", hi: "स्पष्ट संवाद, सुरक्षित परिवहन और हर बच्चे पर वास्तविक ध्यान।" }, name: { en: "Parent of Class VIII student", hi: "कक्षा VIII के विद्यार्थी के अभिभावक" } }, { quote: { en: "The board preparation was calm, structured and kind.", hi: "बोर्ड की तैयारी शांत, व्यवस्थित और स्नेहपूर्ण रही।" }, name: { en: "Parent of Class X student", hi: "कक्षा X के विद्यार्थी के अभिभावक" } }],
      },
    },
  });
  const [header, footer] = [globalBlocks.find((b) => b.block_type === "header")!, globalBlocks.find((b) => b.block_type === "footer")!];
  footer.content = { ...footer.content,
    transport: { summary: { en: "GPS-tracked buses with trained attendants on every route.", hi: "हर मार्ग पर प्रशिक्षित परिचारक और GPS युक्त बसें।" },
      safetyPoints: [{ en: "Speed governors and CCTV in every bus", hi: "हर बस में स्पीड गवर्नर और CCTV" }, { en: "Female attendant on all routes", hi: "सभी मार्गों पर महिला परिचारिका" }, { en: "Verified drivers; annual medical checks", hi: "सत्यापित चालक; वार्षिक स्वास्थ्य जांच" }] },
    contact: { ...(footer.content.contact as object), mapUrl: "https://maps.google.com/?q=Vidyadhar+Nagar+Jaipur" },
    legalLinks: [{ label: "Privacy Policy", href: "/privacy" }, { label: "Terms", href: "/terms" }], social: [{ label: "YouTube", href: "https://www.youtube.com/@dronaiq" }] };
  header.content = { ...header.content, announcements: [{ en: "Parent–teacher meeting on Saturday", hi: "शनिवार को अभिभावक-शिक्षक बैठक" }],
    // Links with sub-links show as drop-downs on laptops and as indented lists in the phone menu.
    nav: [
      { label: { en: "About us", hi: "हमारे बारे में" }, href: "/#principal", children: [
        { label: { en: "Principal's message", hi: "प्रधानाचार्य का संदेश" }, href: "/#principal" },
        { label: { en: "Mission and vision", hi: "लक्ष्य और दृष्टि" }, href: "/#mission" },
        { label: { en: "Our teachers", hi: "हमारे शिक्षक" }, href: "/#faculty" },
        { label: { en: "What parents say", hi: "अभिभावकों के विचार" }, href: "/#testimonials" }] },
      { label: { en: "Academics", hi: "शैक्षणिक" }, href: "/#academics", children: [
        { label: { en: "Learning stages", hi: "सीखने के चरण" }, href: "/#academics" },
        { label: { en: "Board toppers", hi: "बोर्ड टॉपर्स" }, href: "/#toppers" },
        { label: { en: "Notices", hi: "सूचनाएँ" }, href: "/#notices" }] },
      { label: { en: "Admissions", hi: "प्रवेश" }, href: "/#admissions" },
      { label: { en: "Gallery", hi: "गैलरी" }, href: "/#gallery" },
      { label: { en: "Mandatory Disclosure", hi: "अनिवार्य प्रकटीकरण" }, href: "/mandatory-public-disclosure" },
      { label: { en: "Contact", hi: "संपर्क" }, href: "/#contact" }] };
  const admissions = homeBlocks.find((b) => b.block_type === "admissions")!;
  admissions.content = { ...admissions.content,
    ageCriteria: [{ grade: "Nursery", minAge: { en: "3 years by 31 March", hi: "31 मार्च तक 3 वर्ष" } }, { grade: "Class I", minAge: { en: "6 years by 31 March", hi: "31 मार्च तक 6 वर्ष" } }],
    feeOverview: [{ grade: "Nursery–V", fee: { en: "₹ 9,500 / month", hi: "₹ 9,500 / माह" } }, { grade: "VI–VIII", fee: { en: "₹ 11,000 / month", hi: "₹ 11,000 / माह" } }, { grade: "IX–XII", fee: { en: "₹ 13,000 / month", hi: "₹ 13,000 / माह" } }],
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
