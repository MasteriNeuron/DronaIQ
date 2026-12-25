import { requireAdmin } from "@/lib/admin/server";
import MentorshipConsole from "./MentorshipConsole";

export default async function AlumniMentorshipPage() {
  await requireAdmin("/admin/alumni/mentorship");
  return <MentorshipConsole />;
}
