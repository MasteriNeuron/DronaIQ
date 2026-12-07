import { ConsoleSkeleton } from "@/components/admin/ConsoleSkeleton";

/* Founder HQ pages: the header stays, the page area shows its outline while the data loads. */
export default function Loading() {
  return <ConsoleSkeleton label="Loading HQ" />;
}
