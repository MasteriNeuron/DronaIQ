/** Fixed lists shared by the Aira widget, the admin console and the server. Labels only; no school data here. */

export const QUICK_ACTIONS = [
  { id: "admissions", label: "Admissions", hi: "प्रवेश", icon: "cap", topic: "admissions", ask: "What are the admission steps?" },
  { id: "programmes", label: "Classes & Programmes", hi: "कक्षाएँ", icon: "book", topic: "programmes", ask: "Which classes and programmes do you offer?" },
  { id: "fees", label: "Fee Information", hi: "फ़ीस", icon: "rupee", topic: "fees", ask: "What is the fee structure?" },
  { id: "facilities", label: "School Facilities", hi: "सुविधाएँ", icon: "school", topic: "facilities", ask: "What facilities does the school have?" },
  { id: "events", label: "Events & Activities", hi: "कार्यक्रम", icon: "calendar", topic: "events", ask: "What are the upcoming events?" },
  { id: "location", label: "Location & Map", hi: "पता", icon: "pin", topic: "contact", ask: "Where is the school located?" },
  { id: "contact", label: "Contact School", hi: "संपर्क", icon: "phone", topic: "contact", ask: "How can I contact the school?" },
  { id: "support", label: "Parent Support", hi: "अभिभावक सहायता", icon: "people", topic: "parent_support", ask: "I need help as a parent." },
  { id: "transport", label: "Transport", hi: "परिवहन", icon: "bus", topic: "transport", ask: "Is school transport available?" },
  { id: "calendar", label: "School Calendar", hi: "कैलेंडर", icon: "calendar", topic: "calendar", ask: "Show the school calendar." },
  { id: "exams", label: "Examinations", hi: "परीक्षा", icon: "exam", topic: "exams", ask: "When are the examinations?" },
  { id: "holidays", label: "Holidays", hi: "छुट्टियाँ", icon: "sun", topic: "calendar", ask: "What are the upcoming holidays?" },
  { id: "campus", label: "Campus", hi: "परिसर", icon: "campus", topic: "campus", ask: "Tell me about the campus." },
  { id: "visit", label: "Book a Visit", hi: "विज़िट बुक करें", icon: "visit", topic: "admissions", ask: "" },
  { id: "callback", label: "Request a Callback", hi: "कॉलबैक", icon: "phone", topic: "contact", ask: "" },
] as const;
export type QuickActionId = (typeof QUICK_ACTIONS)[number]["id"];
export const QUICK_ACTION_IDS = QUICK_ACTIONS.map((q) => q.id) as QuickActionId[];
export const quickAction = (id: string) => QUICK_ACTIONS.find((q) => q.id === id);

export const FACT_TOPICS = [
  ["contact", "Contact details"], ["admissions", "Admissions process"], ["eligibility", "Eligibility & age criteria"],
  ["documents", "Required documents"], ["fees", "Fee structure"], ["timings", "School timings"], ["calendar", "Academic calendar"],
  ["programmes", "Classes & programmes"], ["transport", "Transport routes"], ["facilities", "Facilities"], ["campus", "Campus"],
  ["exams", "Examinations"], ["uniform", "Uniform"], ["events", "Events"], ["parent_support", "Parent support"],
  ["faq", "Frequently asked"], ["general", "General"],
] as const;
export type FactTopic = (typeof FACT_TOPICS)[number][0];
export const FACT_TOPIC_IDS = FACT_TOPICS.map(([id]) => id) as FactTopic[];

export const LANGUAGES = [
  ["en", "English", "English"], ["hi", "Hindi", "हिन्दी"], ["mr", "Marathi", "मराठी"], ["bn", "Bengali", "বাংলা"],
  ["ta", "Tamil", "தமிழ்"], ["te", "Telugu", "తెలుగు"], ["gu", "Gujarati", "ગુજરાતી"], ["kn", "Kannada", "ಕನ್ನಡ"],
  ["ml", "Malayalam", "മലയാളം"], ["pa", "Punjabi", "ਪੰਜਾਬੀ"], ["or", "Odia", "ଓଡ଼ିଆ"], ["ur", "Urdu", "اردو"],
] as const;
export type LanguageCode = (typeof LANGUAGES)[number][0];
export const LANGUAGE_CODES = LANGUAGES.map(([c]) => c) as LanguageCode[];

export const PERSONAS = [
  ["friendly", "Friendly", "Warm and simple, like a helpful school receptionist."],
  ["professional", "Professional", "Precise and formal, for senior schools."],
  ["playful", "Playful", "Cheerful and light, for pre-schools."],
  ["calm", "Calm", "Gentle and reassuring."],
] as const;
export type Persona = (typeof PERSONAS)[number][0];

/** The 20 notice categories (plus the older seven, still valid for existing notices). */
export const NOTICE_CATEGORIES = [
  ["general", "General announcement"], ["holiday", "School holiday"], ["emergency_holiday", "Emergency holiday"],
  ["exam_schedule", "Examination schedule"], ["exam_results", "Examination results"], ["ptm", "Parent-teacher meeting"],
  ["admissions", "Admission announcement"], ["fee_reminder", "Fee payment reminder"], ["fee_due_change", "Fee due-date change"],
  ["event", "School event"], ["sports_day", "Sports day"], ["annual_function", "Annual function"], ["school_trip", "School trip"],
  ["transport", "Transport change"], ["weather_closure", "Weather-related closure"], ["document_deadline", "Document deadline"],
  ["timing_change", "School timing change"], ["uniform", "Uniform update"], ["health_camp", "Vaccination / health camp"],
  ["urgent_admin", "Urgent administrative"],
] as const;
export const LEGACY_NOTICE_CATEGORIES = ["academic", "exam", "fee", "emergency"] as const;
export type NoticeCategory = (typeof NOTICE_CATEGORIES)[number][0] | (typeof LEGACY_NOTICE_CATEGORIES)[number];
export const NOTICE_CATEGORY_IDS = [...NOTICE_CATEGORIES.map(([id]) => id), ...LEGACY_NOTICE_CATEGORIES] as NoticeCategory[];
export const noticeCategoryLabel = (id: string) => NOTICE_CATEGORIES.find(([c]) => c === id)?.[1] ?? id.replace(/_/g, " ");
/** Categories that mean "the school is closed or the day changes" - checked first for "is school open tomorrow?". */
export const CLOSURE_CATEGORIES = new Set(["holiday", "emergency_holiday", "weather_closure", "timing_change", "emergency", "urgent_admin"]);

export const SAFETY_NOTICE =
  "Conversations may be processed by automated safety systems and reviewed by authorised school administrators when necessary. Please do not share passwords, payment credentials or sensitive personal information.";

export const HANDOVER_CONSENT =
  "I agree that the school may contact me on this number about my request. My details are shared only with this school.";
