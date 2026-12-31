import type { Metadata } from "next";
import { renderTeacher } from "@/components/teacher/serverPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Teacher portal | DronaIQ", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ section: string }> }) {
  return renderTeacher((await params).section);
}
