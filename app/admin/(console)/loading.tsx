import { ConsoleSkeleton } from "@/components/admin/ConsoleSkeleton";

/* Shown at once when a console page is opened: the sidebar stays, the page area shows its outline while the data loads. */
export default function Loading() {
  return <ConsoleSkeleton label="Loading the page" />;
}
