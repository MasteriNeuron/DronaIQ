import type { Metadata } from "next";
import { renderStaffLeave } from "@/components/family/serverPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Student leave | DronaIQ", robots: { index: false, follow: false } };

export default async function Page() {
  return renderStaffLeave("principal");
}
