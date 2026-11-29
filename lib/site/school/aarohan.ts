/**
 * Demo school content: everything on the sandbox school website is data here, so a real school's name, contact details,
 * navigation, notices, events, news, gallery and parent links can be swapped without touching the components.
 * ALL content is fictional demonstration material. Nothing here describes a real institution.
 */

export type Scene = "campus" | "class" | "library" | "lab" | "computer" | "sports" | "art" | "music" | "assembly" | "bus" | "medical" | "event" | "prize" | "dance" | "reading" | "smart" | "garden";
export type Tone = "a" | "b" | "c" | "d";

export const SCHOOL = {
  name: "Drona Public School",
  short: "Drona",
  tagline: "Learn Today. Lead Tomorrow.",
  philosophy: "Nurturing Knowledge, Character and Confidence.",
  type: "Co-educational English-medium school",
  classes: "Nursery to Class XII",
  session: "2026–27",
  nextSession: "2027–28",
  city: "Lucknow, Uttar Pradesh, India",
  address: "12, Gomti Vihar Road, Lucknow, Uttar Pradesh (Demo address)",
  phone: "+91 98765 43210",
  email: "info@dronapublicschool.example",
  mottoSa: "ज्ञानम् परमम् बलम्",
  mottoEn: "Knowledge is the Greatest Strength",
  principal: { name: "Dr. R.C. Chaudhary", title: "Principal" },
  chair: { name: "Dr. Vikram Sharma", title: "Chairman" },
} as const;

export interface NavItem { label: string; href: string; desc?: string }
export interface NavGroup { label: string; href: string; items?: NavItem[] }

export const NAV: NavGroup[] = [
  { label: "Home", href: "#top" },
  { label: "About Us", href: "#about", items: [
    { label: "School Overview", href: "#about", desc: "Who we are and what we believe." },
    { label: "Vision & Mission", href: "#about", desc: "Our purpose and promise." },
    { label: "Chairman's Message", href: "#messages", desc: "A note from our Chairman." },
    { label: "Principal's Message", href: "#messages", desc: "A note from our Principal." },
    { label: "Our Philosophy", href: "#about", desc: "Knowledge, character, confidence." },
    { label: "School Infrastructure", href: "#facilities", desc: "Classrooms, labs and grounds." },
  ] },
  { label: "Academics", href: "#academics", items: [
    { label: "Curriculum", href: "#academics", desc: "CBSE-style learning framework (demo)." },
    { label: "Pre-Primary", href: "#academics", desc: "Nursery to Class II." },
    { label: "Primary School", href: "#academics", desc: "Classes III to V." },
    { label: "Middle School", href: "#academics", desc: "Classes VI to VIII." },
    { label: "Secondary School", href: "#academics", desc: "Classes IX and X." },
    { label: "Senior Secondary", href: "#academics", desc: "Classes XI and XII." },
    { label: "Academic Calendar", href: "/downloads/drona-academic-calendar-sample.pdf", desc: "Sample PDF." },
    { label: "Syllabus & Booklist", href: "/downloads/drona-booklist-sample.pdf", desc: "Sample PDF." },
  ] },
  { label: "Admissions", href: "#admissions", items: [
    { label: "Admission Open 2027–28", href: "#admissions", desc: "Nursery to Class IX." },
    { label: "Admission Procedure", href: "/downloads/drona-admission-procedure-sample.pdf", desc: "Sample PDF." },
    { label: "Eligibility & Age Criteria", href: "#admissions", desc: "Age guide by class." },
    { label: "Documents Required", href: "#admissions", desc: "What to bring." },
    { label: "Fee Structure (Demo)", href: "/downloads/drona-fee-structure-sample.pdf", desc: "Sample PDF." },
    { label: "Enquiry Form", href: "#enquiry", desc: "Ask us anything." },
  ] },
  { label: "Facilities", href: "#facilities", items: [
    { label: "Smart Classrooms", href: "#facilities" }, { label: "Library", href: "#facilities" }, { label: "Science Laboratories", href: "#facilities" }, { label: "Computer Laboratory", href: "#facilities" },
    { label: "Sports Facilities", href: "#facilities" }, { label: "Transport", href: "#facilities" }, { label: "Medical Room", href: "#facilities" }, { label: "Activity Rooms", href: "#facilities" },
  ] },
  { label: "Student Life", href: "#student-life", items: [
    { label: "Sports", href: "#student-life" }, { label: "Cultural Activities", href: "#student-life" }, { label: "Clubs & Societies", href: "#student-life" },
    { label: "Competitions", href: "#events" }, { label: "Celebrations", href: "#festivals" }, { label: "Student Achievements", href: "#achievers" },
  ] },
  { label: "Gallery", href: "#gallery" },
  { label: "Contact", href: "#contact", items: [
    { label: "Notice Board", href: "#notices", desc: "Announcements and circulars." },
    { label: "News & Events", href: "#news", desc: "Stories from school." },
    { label: "Circulars", href: "#notices", desc: "Latest circulars." },
    { label: "Downloads", href: "#parents", desc: "Sample documents." },
    { label: "Parent Information", href: "#parents", desc: "Timings, rules and more." },
    { label: "Photo Gallery", href: "#gallery", desc: "Life at school." },
  ] },
];

export const HIGHLIGHTS = ["Learning with Purpose", "Growing with Values", "Preparing for Tomorrow"] as const;

export const SLIDES: { key: string; label: string; scene: Scene; tone: Tone }[] = [
  { key: "hero-campus", label: "Our campus on a bright morning", scene: "campus", tone: "a" },
  { key: "hero-classroom", label: "Curious minds at work", scene: "class", tone: "b" },
  { key: "hero-sports", label: "The finish line on Annual Sports Day", scene: "sports", tone: "c" },
  { key: "hero-dance", label: "Our young performers at the annual function", scene: "dance", tone: "d" },
];

export interface Notice {
  id: string; category: "Admissions" | "Parents" | "Events" | "Important" | "Academics" | "Holiday" | "Circular";
  title: string; body: string; date: string; pinned?: boolean; isNew?: boolean; pdf?: string; archived?: boolean;
}

export const NOTICES: Notice[] = [
  { id: "n1", category: "Admissions", title: "Admissions Open for Academic Session 2027–28", date: "2026-11-28", pinned: true, isNew: true, pdf: "/downloads/drona-notice-admissions-sample.pdf",
    body: "Applications are invited for Nursery to Class IX. Parents may submit an online enquiry or contact the admission office for further information." },
  { id: "n4", category: "Important", title: "Revised Winter School Timings", date: "2026-11-27", pinned: true, isNew: true, pdf: "/downloads/drona-notice-winter-timings-sample.pdf",
    body: "The winter timetable will be followed from 1 December. Parents are requested to check the updated schedule." },
  { id: "n2", category: "Parents", title: "Parent–Teacher Interaction Day", date: "2026-12-05", pdf: "/downloads/drona-notice-ptm-sample.pdf",
    body: "Parents of Classes I–VIII are invited to meet class teachers and discuss students' academic progress." },
  { id: "n3", category: "Events", title: "Annual Sports Meet — Udaan 2026", date: "2026-12-12", pdf: "/downloads/drona-notice-sports-meet-sample.pdf",
    body: "Students are invited to participate in track events, team games and inter-house competitions." },
  { id: "n5", category: "Academics", title: "Young Innovators Science Exhibition", date: "2026-12-18", pdf: "/downloads/drona-notice-science-exhibition-sample.pdf",
    body: "Students of Classes VI–XII will showcase working models, science experiments and innovative ideas." },
  { id: "n6", category: "Holiday", title: "Winter Break Schedule", date: "2026-12-20", pdf: "/downloads/drona-notice-winter-break-sample.pdf",
    body: "The winter vacation schedule and reopening information will be shared with parents through the school circular." },
  { id: "n7", category: "Events", title: "Festival Calendar 2026–27: Holi and Eid Celebrations in March", date: "2026-11-25", body: "Classes will celebrate Holi and Eid in March with dry colours, music and a shared feast. Dress guidelines will follow by circular." },
  { id: "n8", category: "Events", title: "Basant Panchami: Saraswati Vandana Assembly", date: "2026-11-24", body: "A special morning assembly of songs and prayers on Basant Panchami. Parents are welcome to attend." },
  { id: "a1", category: "Circular", title: "Uniform guidelines for the winter season", date: "2026-11-12", archived: true, body: "Students may wear the approved winter blazer and plain navy sweater. Details are in the uniform guidelines." },
  { id: "a2", category: "Academics", title: "Half-yearly assessment: result distribution", date: "2026-11-05", archived: true, body: "Progress reports will be shared during the Parent–Teacher Interaction Day." },
  { id: "a3", category: "Events", title: "Constitution Day special assembly", date: "2026-11-26", archived: true, body: "Students of Classes VI–X presented a special assembly on the values of the Constitution." },
  { id: "a4", category: "Circular", title: "Library membership renewal", date: "2026-10-30", archived: true, body: "Students are requested to renew their library membership at the school library desk." },
];

export const NOTICE_CATEGORIES = ["Admissions", "Parents", "Events", "Important", "Academics", "Holiday", "Circular"] as const;

export const STAGES: { name: string; classes: string; text: string; scene: Scene; tone: Tone }[] = [
  { name: "Foundational Stage", classes: "Nursery – Class II", text: "Building curiosity, language, creativity and confidence through playful, activity-based learning.", scene: "art", tone: "a" },
  { name: "Preparatory Stage", classes: "Classes III – V", text: "Strengthening essential concepts, communication, collaboration and independent thinking.", scene: "reading", tone: "b" },
  { name: "Middle Stage", classes: "Classes VI – VIII", text: "Encouraging exploration, scientific thinking, problem-solving and deeper subject understanding.", scene: "lab", tone: "c" },
  { name: "Secondary & Senior Secondary", classes: "Classes IX – XII", text: "Developing academic confidence, subject expertise, responsible decision-making and future readiness.", scene: "smart", tone: "d" },
];

export const FACILITIES: { key: string; name: string; text: string; scene: Scene; tone: Tone; span: string }[] = [
  { key: "fac-smart", name: "Smart Classrooms", text: "Interactive and engaging learning spaces.", scene: "smart", tone: "a", span: "md:col-span-2 md:row-span-2" },
  { key: "fac-library", name: "Library", text: "A welcoming space for reading and discovery.", scene: "library", tone: "b", span: "" },
  { key: "fac-science", name: "Science Laboratories", text: "Opportunities to experiment and explore.", scene: "lab", tone: "c", span: "" },
  { key: "fac-computer", name: "Computer Laboratory", text: "Developing digital confidence.", scene: "computer", tone: "d", span: "" },
  { key: "fac-sports", name: "Sports Ground", text: "Encouraging teamwork and physical fitness.", scene: "sports", tone: "b", span: "md:col-span-2" },
  { key: "fac-art", name: "Art & Music Rooms", text: "Creative expression and imagination.", scene: "art", tone: "a", span: "" },
  { key: "fac-transport", name: "Transport", text: "School transport information and safety procedures.", scene: "bus", tone: "c", span: "" },
  { key: "fac-medical", name: "Medical Room", text: "Basic health support and first-aid arrangements.", scene: "medical", tone: "d", span: "" },
];

export const ACTIVITIES: { name: string; scene: Scene; tone: Tone; span: string }[] = [
  { name: "Morning Assembly", scene: "assembly", tone: "a", span: "md:col-span-2 md:row-span-2" },
  { name: "Sports & Athletics", scene: "sports", tone: "b", span: "" },
  { name: "Dance & Music", scene: "dance", tone: "c", span: "" },
  { name: "Science & Innovation", scene: "lab", tone: "a", span: "md:col-span-2" },
  { name: "Art & Creativity", scene: "art", tone: "d", span: "md:col-span-2" },
  { name: "Literary Activities", scene: "reading", tone: "c", span: "md:col-span-2" },
];

export interface SchoolEvent { date: string; title: string; text: string; scene: Scene; tone: Tone; festival?: boolean }
export const EVENTS: SchoolEvent[] = [
  { date: "2026-12-05", title: "Parent–Teacher Meeting", text: "Meet class teachers and discuss progress.", scene: "class", tone: "a" },
  { date: "2026-12-12", title: "Annual Sports Meet — Udaan", text: "Track events, team games and inter-house contests.", scene: "sports", tone: "b" },
  { date: "2026-12-18", title: "Science Exhibition", text: "Working models and experiments by Classes VI–XII.", scene: "lab", tone: "c" },
  { date: "2026-12-22", title: "Christmas Celebration", text: "Carols, craft and a festive assembly.", scene: "event", tone: "d", festival: true },
  { date: "2027-01-26", title: "Republic Day Celebration", text: "Flag hoisting, parade and cultural programme.", scene: "assembly", tone: "a" },
  { date: "2027-01-13", title: "Lohri Celebration", text: "Bonfire, folk songs and sweets with the primary classes.", scene: "event", tone: "c", festival: true },
  { date: "2027-02-10", title: "Annual Cultural Fest", text: "Dance, music, drama and art showcase.", scene: "dance", tone: "b" },
  { date: "2027-02-11", title: "Basant Panchami: Saraswati Vandana", text: "A morning assembly of songs and prayers to begin the spring term of learning.", scene: "music", tone: "a", festival: true },
  { date: "2027-03-10", title: "Eid Celebration", text: "Greetings, stories and a shared feast across the school.", scene: "event", tone: "d", festival: true },
  { date: "2027-03-22", title: "Holi Celebration", text: "Dry colours, music and games on the school ground.", scene: "event", tone: "b", festival: true },
];

export const NEWS: { category: string; date: string; title: string; text: string; scene: Scene; tone: Tone }[] = [
  { category: "Academics", date: "2026-11-24", title: "Drona Students Shine at Inter-School Science Quiz", text: "Our Class IX team answered with speed and confidence to reach the finals.", scene: "lab", tone: "a" },
  { category: "Arts", date: "2026-11-20", title: "Young Artists Celebrate Creativity at Colour Carnival", text: "Hundreds of paintings, collages and clay models filled the corridors.", scene: "art", tone: "b" },
  { category: "Sports", date: "2026-11-17", title: "Our Football Team Reaches the Inter-House Final", text: "A thrilling semi-final on the school ground ended in a penalty shoot-out.", scene: "sports", tone: "c" },
  { category: "Science", date: "2026-11-14", title: "Students Present Innovative Models at Science Week", text: "From water filters to solar toys, students explained their ideas to visitors.", scene: "smart", tone: "d" },
  { category: "Literary", date: "2026-11-10", title: "School Literary Club Hosts Creative Writing Competition", text: "Poems and short stories in English and Hindi were read aloud in the library.", scene: "reading", tone: "a" },
  { category: "Assembly", date: "2026-11-26", title: "Drona Celebrates Constitution Day with a Special Assembly", text: "Students read the Preamble and spoke about rights and duties.", scene: "assembly", tone: "b" },
];

export const TOPPERS: { name: string; cls: string; score: string; scene: Scene }[] = [
  { name: "Ananya Verma", cls: "Class X", score: "96.8%", scene: "reading" },
  { name: "Aarav Singh", cls: "Class XII", score: "96.2%", scene: "lab" },
  { name: "Meera Sharma", cls: "Class X", score: "95.6%", scene: "art" },
  { name: "Rohan Gupta", cls: "Class XII", score: "95.1%", scene: "computer" },
];
export const ACHIEVEMENT_AREAS = ["Academics", "Sports", "Arts", "Science", "Literary competitions"] as const;

export type GalleryCat = "Campus Life" | "Classroom Activities" | "Annual Function" | "Sports Day" | "Science Exhibition";
export const GALLERY_CATS: GalleryCat[] = ["Campus Life", "Classroom Activities", "Annual Function", "Sports Day", "Science Exhibition"];
/** Every entry has a photograph (see SLOT_PHOTO). Festival pictures live in the Festivals section, not here. */
export const GALLERY: { id: string; cat: GalleryCat; caption: string; scene: Scene; tone: Tone; aspect: "tall" | "wide" | "square" }[] = [
  { id: "g1", cat: "Campus Life", caption: "Students on their way to class", scene: "campus", tone: "a", aspect: "wide" },
  { id: "g30", cat: "Campus Life", caption: "A reading hour in the school library", scene: "library", tone: "c", aspect: "wide" },
  { id: "g31", cat: "Campus Life", caption: "Boarding the school bus, with a safety attendant", scene: "bus", tone: "d", aspect: "wide" },
  { id: "g32", cat: "Campus Life", caption: "The school medical room", scene: "medical", tone: "a", aspect: "wide" },
  { id: "g3", cat: "Classroom Activities", caption: "Group work in the classroom", scene: "class", tone: "c", aspect: "wide" },
  { id: "g4", cat: "Classroom Activities", caption: "Robotics: build, test, improve", scene: "computer", tone: "d", aspect: "wide" },
  { id: "g5", cat: "Classroom Activities", caption: "The inter-house quiz finale", scene: "reading", tone: "a", aspect: "wide" },
  { id: "g6", cat: "Classroom Activities", caption: "Spell Bee in the spotlight", scene: "reading", tone: "b", aspect: "wide" },
  { id: "g7", cat: "Classroom Activities", caption: "Young artists at the painting competition", scene: "art", tone: "c", aspect: "wide" },
  { id: "g8", cat: "Annual Function", caption: "Classical dance on the annual function stage", scene: "dance", tone: "d", aspect: "wide" },
  { id: "g9", cat: "Annual Function", caption: "A year of celebrations", scene: "event", tone: "a", aspect: "wide" },
  { id: "g10", cat: "Annual Function", caption: "The cultural fest on stage", scene: "event", tone: "b", aspect: "wide" },
  { id: "g11", cat: "Sports Day", caption: "Finish-line joy", scene: "sports", tone: "c", aspect: "wide" },
  { id: "g12", cat: "Sports Day", caption: "Breaking the tape", scene: "sports", tone: "d", aspect: "wide" },
  { id: "g13", cat: "Sports Day", caption: "Inter-house football action", scene: "sports", tone: "a", aspect: "wide" },
  { id: "g15", cat: "Sports Day", caption: "The sprint to the finish", scene: "sports", tone: "c", aspect: "wide" },
  { id: "g16", cat: "Science Exhibition", caption: "Renewable energy models", scene: "lab", tone: "d", aspect: "wide" },
  { id: "g17", cat: "Science Exhibition", caption: "Working models on display", scene: "smart", tone: "a", aspect: "wide" },
];

export const PARENT_LINKS: { label: string; href: string; note: string }[] = [
  { label: "Academic Calendar", href: "/downloads/drona-academic-calendar-sample.pdf", note: "Sample PDF" },
  { label: "School Timings", href: "/downloads/drona-timings-sample.pdf", note: "Sample PDF" },
  { label: "Holiday List", href: "/downloads/drona-holiday-list-sample.pdf", note: "Sample PDF" },
  { label: "Uniform Guidelines", href: "/downloads/drona-uniform-sample.pdf", note: "Sample PDF" },
  { label: "Booklist", href: "/downloads/drona-booklist-sample.pdf", note: "Sample PDF" },
  { label: "Parent–Teacher Meeting Schedule", href: "/downloads/drona-ptm-schedule-sample.pdf", note: "Sample PDF" },
  { label: "Transport Information", href: "/downloads/drona-transport-sample.pdf", note: "Sample PDF" },
  { label: "Fee Information", href: "/downloads/drona-fee-structure-sample.pdf", note: "Sample PDF" },
  { label: "School Rules", href: "/downloads/drona-school-rules-sample.pdf", note: "Sample PDF" },
  { label: "Mandatory Public Disclosure", href: "/demo/mandatory-public-disclosure", note: "Demo page" },
];

export const TESTIMONIALS: { quote: string; who: string }[] = [
  { quote: "Watching our child become more confident and independent has been a wonderful experience. We appreciate the encouragement and attention given to every child.", who: "Demo Parent, Class IV" },
  { quote: "The teachers listen. When our son struggled with mathematics, the class teacher met us, made a plan and checked in every week.", who: "Demo Parent, Class VII" },
  { quote: "Sports, music and science all get time here. Our daughter looks forward to school every morning.", who: "Demo Parent, Class II" },
];

export const AGE_CRITERIA: [string, string][] = [["Nursery", "3+ years"], ["KG", "4+ years"], ["Class I", "5+ years"], ["Class VI and above", "Based on previous class"]];
export const DOCUMENTS = ["Birth certificate", "Previous report card (Class II onwards)", "Transfer certificate (where applicable)", "Passport-size photographs", "Address proof of parent or guardian"] as const;
export const ADMISSION_STEPS = ["Submit the enquiry form", "Visit the school and meet the admission office", "Interaction with the child (age-appropriate)", "Document verification and confirmation"] as const;

export const FESTIVALS: { slot: string; name: string; when: string; state: "done" | "soon"; text: string; scene: Scene; tone: Tone; span: string }[] = [
  { slot: "fest-diwali", name: "Diwali Utsav", when: "November", state: "done", text: "Rangoli, lanterns and diyas, made by every class.", scene: "art", tone: "a", span: "md:col-span-2 md:row-span-2" },
  { slot: "fest-holi", name: "Holi", when: "March", state: "soon", text: "Dry colours, music and games.", scene: "event", tone: "b", span: "" },
  { slot: "fest-eid", name: "Eid", when: "March", state: "soon", text: "Greetings, stories and a shared feast.", scene: "event", tone: "c", span: "" },
  { slot: "fest-dussehra", name: "Dussehra Ramleela", when: "October", state: "done", text: "A stage retelling by Class V.", scene: "event", tone: "d", span: "md:col-span-2" },
  { slot: "fest-ganesh", name: "Ganesh Chaturthi", when: "September", state: "done", text: "Aarti, flowers and clay modelling.", scene: "event", tone: "a", span: "" },
  { slot: "fest-janmashtami", name: "Janmashtami", when: "September", state: "done", text: "Little Krishnas and Radhas on stage.", scene: "event", tone: "b", span: "" },
  { slot: "fest-rakhi", name: "Raksha Bandhan", when: "August", state: "done", text: "Rakhi making and a classroom celebration.", scene: "event", tone: "c", span: "" },
  { slot: "fest-christmas", name: "Christmas", when: "December", state: "soon", text: "Carols, craft and a festive assembly.", scene: "event", tone: "d", span: "" },
];
