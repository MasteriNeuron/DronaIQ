/** A sample school pack, used by tests, previews and the admin "try it" panel before a school fills in its own facts. */
import type { KnowledgePack } from "./engine";

export function samplePack(now = new Date()): KnowledgePack {
  const day = (n: number) => new Date(now.getTime() + n * 86_400_000).toISOString();
  const ymd = (n: number) => day(n).slice(0, 10);
  return {
    tenantId: "00000000-0000-4000-8000-000000000de0", schoolName: "Drona Public School", assistantName: "Vidya",
    handover: true, leadCapture: true, builtAt: now.getTime(),
    contact: { phone: "+919876543210", email: "office@dronapublic.edu.in", whatsapp: "+919876543210", address: "B-12, Sector 62, Noida, Uttar Pradesh 201301", mapUrl: "https://maps.app.goo.gl/dronaDemo", hours: "Mon–Sat, 8:00 am – 2:00 pm" },
    facts: [
      { id: "f-adm", topic: "admissions", question: "What are the admission steps for preschool?", keywords: ["admission process", "how to apply", "preschool admission"], audience: "public",
        answer: "Here are the preschool admission steps:\n1. Enquiry / Express Interest\n2. School Visit & Interaction\n3. Application Form\n4. Document Submission\n5. Admission Confirmation" },
      { id: "f-age", topic: "eligibility", question: "What is the age criteria?", keywords: ["age", "eligibility", "how old"], audience: "public",
        answer: "Pre-Nursery: 2–3 years, Nursery: 3–4 years, LKG: 4–5 years and UKG: 5–6 years, as on 31 March of the admission year." },
      { id: "f-docs", topic: "documents", question: "Which documents are required for admission?", keywords: ["documents", "papers", "birth certificate"], audience: "public",
        answer: "- Birth certificate\n- Child's Aadhaar card\n- Parent's ID proof\n- 4 passport-size photographs\n- Address proof" },
      { id: "f-fee", topic: "fees", question: "What is the fee structure?", keywords: ["fees", "tuition", "monthly fee"], audience: "public",
        answer: "Tuition is ₹3,500 a month for Pre-Nursery to UKG, payable quarterly. There is a one-time admission fee of ₹10,000." },
      { id: "f-bus", topic: "transport", question: "Is school bus transport available?", keywords: ["bus", "van", "transport fee", "route"], audience: "public",
        answer: "Yes. GPS-tracked buses cover Sectors 18–76 in Noida. Transport is ₹1,800 a month." },
      { id: "f-time", topic: "timings", question: "What are the school timings?", keywords: ["timing", "hours", "school time"], audience: "public",
        answer: "Classes run from 8:30 am to 12:30 pm, Monday to Friday. The office is open until 2:00 pm, Monday to Saturday." },
      { id: "f-fac", topic: "facilities", question: "What facilities does the school have?", keywords: ["facilities", "playground", "activity room"], audience: "public",
        answer: "Air-conditioned classrooms, a soft-play area, a splash pool, a music and dance room, CCTV throughout and a trained nurse on campus." },
      { id: "f-prog", topic: "programmes", question: "Which classes do you offer?", keywords: ["classes", "programmes", "nursery", "lkg", "ukg"], audience: "public",
        answer: "Pre-Nursery (2–3 years), Nursery (3–4 years), LKG (4–5 years) and UKG (5–6 years), plus a day-care programme until 6 pm." },
      { id: "f-staff", topic: "general", question: "Staff room WiFi password", keywords: ["wifi"], audience: "staff_only", answer: "Ask the IT desk." },
    ],
    notices: [
      { id: "n-ptm", title: "Parent-Teacher Meeting on Saturday", body: "PTM for all classes on Saturday, 9:00 am to 12:00 noon. Please bring the progress folder.", category: "ptm", priority: "important", publish_at: day(-1), expires_at: day(5), audience_roles: ["all"] },
      { id: "n-old", title: "School closed for Diwali", body: "School remains closed.", category: "holiday", priority: "urgent", publish_at: day(-60), expires_at: day(-40), audience_roles: ["all"] },
      { id: "n-exam", title: "Term 1 assessment schedule", body: "Term 1 assessments run from 15 to 20 December. Timetable is in the parent portal.", category: "exam_schedule", priority: "normal", publish_at: day(-3), expires_at: null, audience_roles: ["all"], circular_no: "DPS/2026/41" },
    ],
    events: [{ id: "e-xmas", title: "Christmas", event_type: "holiday", starts_on: ymd(14), ends_on: ymd(14), audience: "all" }],
    passages: [],
  };
}
