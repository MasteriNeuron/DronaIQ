import { AlertCircle, AlertTriangle, Info, Radio } from "lucide-react";
import { formatIstDateTime } from "./format";
import type {
  FeedFreshnessState,
  TransportNoticeItem,
  TransportNoticeSeverity,
  TransportViewMode,
} from "./types";

export interface TransportNoticePanelProps {
  viewMode: TransportViewMode;
  notices: readonly TransportNoticeItem[];
  feedFreshness?: FeedFreshnessState;
  lastLocationUpdatedAt?: string | null;
}

const SEVERITY_STYLE: Record<
  TransportNoticeSeverity,
  { badgeLabel: string; cardClass: string; badgeClass: string }
> = {
  exception: {
    badgeLabel: "Verified Exception",
    cardClass: "border-[#B42336]/35 bg-[#FCE9E5]/45",
    badgeClass: "border-[#B42336]/35 bg-[#FCE9E5] text-[#B42336]",
  },
  attention: {
    badgeLabel: "Route Advisory",
    cardClass: "border-[#B7791F]/35 bg-[#FFF2DA]/45",
    badgeClass: "border-[#B7791F]/35 bg-[#FFF2DA] text-[#B7791F]",
  },
  info: {
    badgeLabel: "Information",
    cardClass: "border-[#E4E8F1] bg-white",
    badgeClass: "border-[#E4E8F1] bg-[#E5F6F7] text-[#103B46]",
  },
};

export function TransportNoticePanel({
  viewMode,
  notices,
  feedFreshness,
  lastLocationUpdatedAt,
}: TransportNoticePanelProps) {
  const showFeedNotice =
    feedFreshness === "stale" || feedFreshness === "unavailable";

  return (
    <section
      aria-labelledby="transit-notices-heading"
      className="rounded-3xl border border-[#E4E8F1] bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="border-b border-[#E4E8F1] pb-4">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#087F8C]">
          {viewMode === "operations"
            ? "Route & Feed Advisories"
            : "Safety & Route Information"}
        </p>
        <h2
          id="transit-notices-heading"
          className="mt-1 text-lg font-bold text-[#17243D]"
        >
          {viewMode === "operations"
            ? "Verified Operational Notices & Exceptions"
            : "Route Notices & Safety Updates"}
        </h2>
      </div>

      {/* Neutral Telemetry Feed Notice — NEVER labelled as an emergency or danger */}
      {showFeedNotice ? (
        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#E4E8F1] bg-[#F5F8FB] p-4 text-xs text-[#64748B]">
          <Radio className="mt-0.5 h-4 w-4 shrink-0 text-[#0E7490]" aria-hidden="true" />
          <div>
            <p className="font-bold text-[#17243D]">
              {feedFreshness === "stale"
                ? "Telemetry Feed Delayed / Stale"
                : "Vehicle Location Feed Unavailable"}
            </p>
            <p className="mt-0.5">
              {feedFreshness === "stale" && lastLocationUpdatedAt
                ? `Last location update · ${formatIstDateTime(lastLocationUpdatedAt)}. A stale location feed does not by itself indicate a route disruption.`
                : "Vehicle GPS telemetry is currently unavailable. Boarding confirmations and route announcements remain authoritative."}
            </p>
          </div>
        </div>
      ) : null}

      {notices.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-[#E4E8F1] bg-[#F5F8FB] p-6 text-center">
          <Info className="mx-auto h-6 w-6 text-[#64748B]" aria-hidden="true" />
          <p className="mt-2 text-sm font-bold text-[#17243D]">
            No route exceptions or notices published
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Verified delays, stop changes, or school transport announcements will appear
            here if issued.
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {notices.map((notice) => {
            const style = SEVERITY_STYLE[notice.severity] ?? SEVERITY_STYLE.info;
            return (
              <li
                key={notice.id}
                className={`rounded-2xl border p-4 ${style.cardClass}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${style.badgeClass}`}
                  >
                    {notice.severity === "exception" ? (
                      <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                    ) : notice.severity === "attention" ? (
                      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
                    )}
                    <span>{style.badgeLabel}</span>
                  </span>

                  <time
                    dateTime={notice.timestampIso}
                    className="text-[11px] font-medium text-[#64748B]"
                  >
                    {formatIstDateTime(notice.timestampIso)}
                  </time>
                </div>

                <h3 className="mt-2 text-sm font-bold text-[#17243D]">
                  {notice.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                  {notice.message}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
