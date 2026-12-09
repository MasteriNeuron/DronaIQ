import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AlumniJoinForm } from "@/components/alumni/AlumniJoinForm";
import { AlumniDirectory } from "@/components/alumni/AlumniDirectory";

export const metadata: Metadata = { title: "Alumni fixture", robots: { index: false, follow: false } };

/** The alumni form and list without a school host, for browser tests. A 404 unless DQ_UI_FIXTURES=1. The API is faked by the test. */
export default async function Page() {
  await connection();
  if (process.env.DQ_UI_FIXTURES !== "1") notFound();
  return (
    <main>
      <AlumniJoinForm firstYear={1950} lastYear={2026} schoolName="Demo School" />
      <AlumniDirectory rows={[
        { full_name: "Asha Verma", passing_year: 2012, city: "Jaipur", country: "India", occupation: "employed", organisation: "Acme Labs", designation: "Engineer", institution: null, field_or_course: null, achievements: "State topper 2012", linkedin_url: "https://www.linkedin.com/in/asha-verma", instagram_url: null, scholar_url: "https://scholar.google.com/citations?user=abcdEFGH12", website_url: null },
        { full_name: "Ravi Kumar", passing_year: 2018, city: null, country: null, occupation: "student", organisation: null, designation: null, institution: "IIT Delhi", field_or_course: "B.Tech", achievements: null, linkedin_url: null, instagram_url: "https://www.instagram.com/ravi.k/", scholar_url: null, website_url: null },
      ]} />
    </main>
  );
}
