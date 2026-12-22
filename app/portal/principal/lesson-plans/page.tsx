import type { Metadata } from "next";
import { renderPlanReview } from "@/components/teacher/serverPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Lesson plans | DronaIQ", robots: { index: false, follow: false } };

export default async function Page() {
  return renderPlanReview();
}
