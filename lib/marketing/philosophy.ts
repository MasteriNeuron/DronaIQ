import { QUOTES, type Quote } from "@/lib/marketing/catalog";

/**
 * Verses and page extras for the /philosophy pages. Every verse is a classical text (public domain), shown in Devanagari with
 * IAST transliteration, a plain-English meaning and its traditional source. Where a verse is a popular saying (subhashita)
 * rather than from one text, the source says so.
 */
const q = (v: Quote) => v;

export const VERSES: Record<string, Quote> = {
  ...QUOTES,
  saha: q({
    id: "saha",
    sa: "ॐ सह नाववतु। सह नौ भुनक्तु। सह वीर्यं करवावहै।",
    sa2: "तेजस्वि नावधीतमस्तु मा विद्विषावहै॥",
    translit: "Oṃ saha nāvavatu. Saha nau bhunaktu. Saha vīryaṃ karavāvahai.",
    translit2: "Tejasvi nāvadhītam astu mā vidviṣāvahai.",
    en: "May we be protected together. May we be nourished together. May we work together with energy.",
    en2: "May our learning shine, and may we never turn against each other.",
    source: "Shanti mantra of the Taittiriya and Katha Upanishads",
    context: "Recited by teacher and student together before a lesson. Both are learners; both are responsible.",
  }),
  gushabda: q({
    id: "gushabda",
    sa: "गुशब्दस्त्वन्धकारः स्यात् रुशब्दस्तन्निरोधकः।",
    sa2: "अन्धकारनिरोधित्वात् गुरुरित्यभिधीयते॥",
    translit: "Gu-śabdas tv andhakāraḥ syāt ru-śabdas tan-nirodhakaḥ.",
    translit2: "Andhakāra-nirodhitvāt gurur ity abhidhīyate.",
    en: "The syllable 'gu' means darkness, and 'ru' is that which removes it.",
    en2: "Because the teacher removes darkness, the teacher is called guru.",
    source: "Advayataraka Upanishad 16",
    context: "The traditional meaning of the word guru: one who leads the learner out of darkness.",
  }),
  tadviddhi: q({
    id: "tadviddhi",
    sa: "तद्विद्धि प्रणिपातेन परिप्रश्नेन सेवया।",
    sa2: "उपदेक्ष्यन्ति ते ज्ञानं ज्ञानिनस्तत्त्वदर्शिनः॥",
    translit: "Tad viddhi praṇipātena paripraśnena sevayā.",
    translit2: "Upadekṣyanti te jñānaṃ jñāninas tattva-darśinaḥ.",
    en: "Learn it through humility, through sincere questions and through service.",
    en2: "The wise, who have seen the truth, will teach you.",
    source: "Bhagavad Gita 4.34",
    context: "The three things a student brings: respect, questions, and willingness to help.",
  }),
  pada: q({
    id: "pada",
    sa: "आचार्यात् पादमादत्ते पादं शिष्यः स्वमेधया।",
    sa2: "पादं सब्रह्मचारिभ्यः पादं कालक्रमेण च॥",
    translit: "Ācāryāt pādam ādatte pādaṃ śiṣyaḥ svamedhayā.",
    translit2: "Pādaṃ sabrahmacāribhyaḥ pādaṃ kālakrameṇa ca.",
    en: "A student learns a quarter from the teacher, a quarter by their own intelligence,",
    en2: "a quarter from fellow students, and a quarter with the passing of time.",
    source: "Traditional subhashita",
    context: "Learning comes from many places: the teacher, the self, classmates and experience.",
  }),
  vidyadhanam: q({
    id: "vidyadhanam",
    sa: "न चोरहार्यं न च राजहार्यं न भ्रातृभाज्यं न च भारकारि।",
    sa2: "व्यये कृते वर्धत एव नित्यं विद्याधनं सर्वधनप्रधानम्॥",
    translit: "Na cora-hāryaṃ na ca rāja-hāryaṃ na bhrātṛ-bhājyaṃ na ca bhārakāri.",
    translit2: "Vyaye kṛte vardhata eva nityaṃ vidyā-dhanaṃ sarva-dhana-pradhānam.",
    en: "No thief can steal it, no king can seize it, no brother can claim a share, and it is never a burden.",
    en2: "It grows every time it is spent. Knowledge is the greatest wealth of all.",
    source: "Traditional subhashita",
    context: "Why families in India have always put education first.",
  }),
  bhadra: q({
    id: "bhadra",
    sa: "आ नो भद्राः क्रतवो यन्तु विश्वतः।",
    translit: "Ā no bhadrāḥ kratavo yantu viśvataḥ.",
    en: "Let noble thoughts come to us from every side.",
    source: "Rigveda 1.89.1",
    context: "An open mind: good ideas are welcome, wherever they come from.",
  }),
  charaiveti: q({
    id: "charaiveti",
    sa: "चरैवेति चरैवेति।",
    translit: "Caraiveti caraiveti.",
    en: "Keep moving. Keep moving forward.",
    source: "Aitareya Brahmana 7.15",
    context: "Advice to the young traveller Rohita: progress belongs to those who keep going.",
  }),
  udyamena: q({
    id: "udyamena",
    sa: "उद्यमेन हि सिध्यन्ति कार्याणि न मनोरथैः।",
    sa2: "न हि सुप्तस्य सिंहस्य प्रविशन्ति मुखे मृगाः॥",
    translit: "Udyamena hi sidhyanti kāryāṇi na manorathaiḥ.",
    translit2: "Na hi suptasya siṃhasya praviśanti mukhe mṛgāḥ.",
    en: "Work is achieved through effort, not by wishing.",
    en2: "Deer do not walk into the mouth of a sleeping lion.",
    source: "Hitopadesha",
    context: "Good intentions need steady work behind them.",
  }),
  satyam: q({
    id: "satyam",
    sa: "सत्यं वद। धर्मं चर। स्वाध्यायान्मा प्रमदः।",
    translit: "Satyaṃ vada. Dharmaṃ cara. Svādhyāyān mā pramadaḥ.",
    en: "Speak the truth. Live rightly. Never neglect your own study.",
    source: "Taittiriya Upanishad 1.11.1",
    context: "From the teacher's parting words to students completing their studies.",
  }),
  kaushalam: q({
    id: "kaushalam",
    sa: "योगः कर्मसु कौशलम्।",
    translit: "Yogaḥ karmasu kauśalam.",
    en: "Excellence in action is yoga.",
    source: "Bhagavad Gita 2.50",
    context: "Doing every task, however small, with skill and care.",
  }),
};

export interface TimelineItem { era: string; title: string; text: string; icon: string }
export interface ValueItem { term: string; sa: string; icon: string; meaning: string; text: string; dronaiq: string }

export interface PhilosophyExtra {
  /** the verse in the hero */
  verse: string;
  /** the picture beside the hero title; contain for cut-out art */
  hero: { src: string; alt: string; fit?: "contain" };
  /** pictures for chapters, by chapter index */
  images?: Record<number, { src: string; alt: string }>;
  timeline?: { title: string; intro: string; items: TimelineItem[] };
  values?: { title: string; intro: string; items: ValueItem[] };
  /** verse cards shown on the page */
  verses: string[];
}

export const PHILOSOPHY_EXTRA: Record<string, PhilosophyExtra> = {
  "indian-educational-heritage": {
    verse: "vimuktaye",
    hero: { src: "/photos/charan.webp", alt: "Illustration of a pair of ornamented footprints, a symbol of reverence for the teacher", fit: "contain" },
    images: {
      0: { src: "/photos/lotus.jpg", alt: "Sculpted white and gold lotus ornaments" },
      1: { src: "/photos/school/library.webp", alt: "Students reading together in a bright school library" },
      2: { src: "/photos/school/robotics.webp", alt: "Students building a robot together at a school robotics competition" },
      3: { src: "/photos/school/students-campus.webp", alt: "A group of smiling students walking together across a school campus" },
    },
    timeline: {
      title: "Three thousand years of learning, in nine moments",
      intro: "India's story of education is long, and it never stood still. Each age kept what worked and added something new.",
      items: [
        { era: "From c. 1500 BCE", title: "The Vedic gurukul", text: "Knowledge passes by voice from teacher to student. Methods of recitation are so exact that the Vedas survive, syllable for syllable, to this day.", icon: "BookOpen" },
        { era: "c. 5th century BCE", title: "Takshashila", text: "Students travel from distant kingdoms to study grammar, medicine, law and statecraft. Tradition links it with Chanakya and with Jivaka, the physician.", icon: "Landmark" },
        { era: "c. 4th century BCE", title: "Panini's grammar", text: "The Ashtadhyayi describes Sanskrit in nearly 4,000 compact rules, one of the most precise works on language ever written.", icon: "FileText" },
        { era: "5th century CE", title: "Nalanda", text: "A residential university with lecture halls, hostels and a great library. For some seven centuries, scholars come from across Asia to learn here.", icon: "Library" },
        { era: "499 CE", title: "Aryabhata", text: "At twenty-three, Aryabhata completes the Aryabhatiya, on mathematics and astronomy, written in verse.", icon: "Compass" },
        { era: "628 CE", title: "Brahmagupta and zero", text: "The Brahmasphutasiddhanta sets out rules for calculating with zero, an idea that changed mathematics everywhere.", icon: "Calculator" },
        { era: "1848", title: "A school for girls", text: "Savitribai and Jyotirao Phule open a school for girls in Pune, at a time when few girls in India could go to school.", icon: "Users" },
        { era: "1901", title: "Santiniketan", text: "Rabindranath Tagore begins a school under the open sky, where learning follows the child's curiosity and the seasons.", icon: "Sunrise" },
        { era: "2020", title: "The National Education Policy", text: "India's new policy puts holistic, multilingual and experiential learning at the centre, much as the old tradition did.", icon: "GraduationCap" },
      ],
    },
    values: {
      title: "Six ideas from the tradition, and what they mean in a school today",
      intro: "These words are old, but the needs they describe are the same in every school we visit. Each one shaped a part of DronaIQ.",
      items: [
        { term: "Vidya", sa: "विद्या", icon: "BookOpen", meaning: "Knowledge that frees", text: "Learning should open minds, not fill registers.", dronaiq: "Roll-call, marks and report cards take minutes, so teachers' time goes back to teaching." },
        { term: "Guru", sa: "गुरु", icon: "UserCheck", meaning: "The teacher at the centre", text: "The teacher is the heart of the school, not its clerk.", dronaiq: "The Teacher Workspace opens on today's classes, roll-call and homework, nothing else." },
        { term: "Svadhyaya", sa: "स्वाध्याय", icon: "Lightbulb", meaning: "Self-study", text: "A good student takes charge of their own learning.", dronaiq: "Students see their own homework, marks and progress in the Student Workspace." },
        { term: "Satya", sa: "सत्य", icon: "BadgeCheck", meaning: "Truth", text: "A school runs on trust, and trust runs on accurate records.", dronaiq: "Every figure traces back to a record. When data is missing, DronaIQ says so instead of guessing." },
        { term: "Seva", sa: "सेवा", icon: "HeartHandshake", meaning: "Service", text: "A school serves families, and families deserve clear answers.", dronaiq: "Parents see attendance, fees and notices themselves, in English or Hindi, at any hour." },
        { term: "Kutumb", sa: "कुटुम्ब", icon: "Users", meaning: "One family", text: "Teachers, parents, students and leaders are one community.", dronaiq: "Everyone works from one shared set of school records, each with the right view." },
      ],
    },
    verses: ["vimuktaye", "vinayam", "pada", "vidyadhanam", "jyoti", "matru"],
  },
  "guru-shishya-tradition": {
    verse: "gushabda",
    hero: { src: "/photos/school/classroom.webp", alt: "A smiling teacher in a yellow saree reading to a class of young students with their hands raised" },
    images: {
      1: { src: "/photos/school/debate.webp", alt: "A student speaking confidently at a school debate competition" },
      3: { src: "/photos/school/library.webp", alt: "Students reading together in a bright school library" },
      4: { src: "/photos/school/classroom.webp", alt: "A teacher reading to an eager class of young students" },
    },
    values: {
      title: "What the teacher gives, what the student brings",
      intro: "The Guru-Shishya bond is a promise that runs both ways. These are its six threads.",
      items: [
        { term: "Shraddha", sa: "श्रद्धा", icon: "HeartHandshake", meaning: "Trust", text: "The student trusts the teacher enough to try, fail and try again.", dronaiq: "Parents and students see marks and feedback clearly, so trust is built on facts." },
        { term: "Paripraśna", sa: "परिप्रश्न", icon: "HelpCircle", meaning: "Sincere questions", text: "Learning grows from honest questions, asked without fear.", dronaiq: "Students and parents can ask the School AI anything about notices, homework or fees, at any hour." },
        { term: "Seva", sa: "सेवा", icon: "Handshake", meaning: "Service", text: "The student helps; the teacher gives time freely.", dronaiq: "Busywork moves to DronaIQ, so the teacher's time is free for the student." },
        { term: "Dhairya", sa: "धैर्य", icon: "Clock", meaning: "Patience", text: "A good teacher waits for understanding, and does not rush it.", dronaiq: "Homework and marks for each child sit in one place, so a teacher sees progress over weeks, not one test." },
        { term: "Udaharana", sa: "उदाहरण", icon: "Award", meaning: "Example", text: "Teachers teach most by how they live and work.", dronaiq: "Clear, fair and recorded processes for fees, leave and approvals model the same values." },
        { term: "Parampara", sa: "परम्परा", icon: "Workflow", meaning: "An unbroken line", text: "What one teacher knows is handed on, never lost.", dronaiq: "Circulars, handbooks and policies live in the school's Knowledge Studio for the next teacher." },
      ],
    },
    verses: ["guru", "saha", "tadviddhi", "pada", "matru", "satyam"],
  },
  "the-future-of-education": {
    verse: "bhadra",
    hero: { src: "/photos/school/robotics.webp", alt: "Students building a robot together at a school robotics competition" },
    images: {
      0: { src: "/photos/school/classroom.webp", alt: "A teacher reading to a class of young students with their hands raised" },
      2: { src: "/photos/product/ai-assistant.webp", alt: "The DronaIQ AI assistant answering a teacher, with shortcuts for lesson plans, question papers and notices" },
      3: { src: "/photos/product/principal-command-centre.webp", alt: "The DronaIQ Principal Command Centre on a desktop screen" },
      4: { src: "/photos/school/students-campus.webp", alt: "A group of smiling students walking together across a school campus" },
    },
    values: {
      title: "Six promises for the school of tomorrow",
      intro: "Technology will keep changing. These are the commitments we hold to while it does.",
      items: [
        { term: "Satya", sa: "सत्य", icon: "BadgeCheck", meaning: "Truthful AI", text: "School AI answers from the school's own records and circulars.", dronaiq: "When the answer is not in the records, it says so rather than invent one." },
        { term: "Viveka", sa: "विवेक", icon: "Scale", meaning: "Human judgement", text: "AI drafts; people decide.", dronaiq: "Circulars, replies and reports drafted by AI wait for a person's approval." },
        { term: "Raksha", sa: "रक्षा", icon: "ShieldCheck", meaning: "Protection", text: "Children's data is held with the greatest care.", dronaiq: "Names are removed before any AI model sees a record, and school data is never used to train one." },
        { term: "Sulabhata", sa: "सुलभता", icon: "Languages", meaning: "Open to all", text: "Every family should understand the school, in their own language.", dronaiq: "DronaIQ works in English and Hindi, on the phone a parent already has." },
        { term: "Sangathan", sa: "संगठन", icon: "Network", meaning: "One connected school", text: "The website, office, classroom and home should share one truth.", dronaiq: "Admissions, attendance, fees, accounts and compliance run on one set of records." },
        { term: "Charaiveti", sa: "चरैवेति", icon: "Rocket", meaning: "Keep moving", text: "A good school keeps learning, as its students do.", dronaiq: "Every module shows an honest status: available, add-on, in development or planned." },
      ],
    },
    verses: ["bhadra", "charaiveti", "udyamena", "satyam", "kaushalam", "jyoti"],
  },
};
