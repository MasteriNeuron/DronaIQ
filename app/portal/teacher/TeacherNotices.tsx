import { Megaphone } from "lucide-react";
import { CircularItem } from "@/components/portal/CircularItem";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { SectionCard } from "@/components/portal/SectionCard";
import { formatIstDate } from "@/lib/portal/format";
import type { AnnouncementItem } from "@/lib/portal/types";

export interface TeacherNoticesProps {
  items: readonly AnnouncementItem[];
  unavailableReason: string | null;
}

function formatAudienceLabel(roles: readonly string[]): string {
  if (roles.includes("all")) return "Whole school";
  return roles.map((r) => r.replace(/_/g, " ")).join(", ");
}

export function TeacherNotices({ items, unavailableReason }: TeacherNoticesProps) {
  return (
    <SectionCard
      id="notices"
      title="School Circulars & Notices"
      description="Published announcements visible to teaching staff"
      action={
        items.length > 0 ? (
          <span className="inline-flex items-center rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-xs font-semibold text-[#1648C7] tabular-nums">
            {items.length} recent
          </span>
        ) : undefined
      }
      empty={{
        isEmpty: Boolean(unavailableReason) || items.length === 0,
        content: unavailableReason ? (
          <PortalEmptyState
            icon={<Megaphone className="h-5 w-5 text-[#F59A3A]" />}
            title="Notices unavailable"
            message={unavailableReason}
          />
        ) : (
          <PortalEmptyState
            icon={<Megaphone className="h-5 w-5 text-[#2563D9]" />}
            message="No new school notices."
          />
        ),
      }}
      className="rounded-[18px] border-[#E4E8F1]"
    >
      <div>
        {items.map((item) => (
          <CircularItem
            key={item.id}
            title={item.localized_title || item.title}
            preview={item.localized_body || item.body}
            publishedDate={formatIstDate(item.publish_at)}
            audienceLabel={formatAudienceLabel(item.audience_roles)}
            categoryLabel={item.category}
            priority={item.priority}
            circularNo={item.circular_no}
            isPinned={item.is_pinned}
          />
        ))}
      </div>
    </SectionCard>
  );
}
