import { formatIstDate, formatIstDateTime } from "@/lib/portal/format";
import type {
  BoardingStatus,
  FeedFreshnessState,
  TransportShift,
} from "./types";

export { formatIstDate, formatIstDateTime };

export const SHIFT_LABEL: Record<TransportShift, string> = {
  morning_pickup: "Morning Pickup",
  afternoon_drop: "Afternoon Drop",
  custom: "Special / Custom Shift",
};

export const BOARDING_STATUS_META: Record<
  BoardingStatus,
  {
    label: string;
    tone: "mint" | "amber" | "danger" | "slate";
  }
> = {
  boarded: { label: "Boarded", tone: "mint" },
  dropped_off: { label: "Dropped Off", tone: "mint" },
  awaiting_pickup: { label: "Awaiting Pickup", tone: "amber" },
  scheduled: { label: "Scheduled", tone: "slate" },
  absent: { label: "Absent / Not Boarded", tone: "danger" },
  unknown: { label: "Unconfirmed Status", tone: "slate" },
};

/**
 * Formats an ISO timestamp in IST (`hh:mm a`) or returns a concise preformatted HH:MM string verbatim.
 */
export function formatStopClockTime(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "—";
  const trimmed = raw.trim();
  if (!trimmed) return "—";

  if (/^\d{1,2}:\d{2}(\s?[APap][Mm])?$/.test(trimmed)) {
    return trimmed;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }

  return parsed.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

/**
 * Never labels stale or absent telemetry as "Live".
 */
export function describeFeedFreshness(
  freshness: FeedFreshnessState,
  lastUpdatedAt?: string | null
): {
  badgeLabel: string;
  detailText: string;
  isLivePulseAllowed: boolean;
} {
  if (freshness === "fresh" && lastUpdatedAt?.trim()) {
    return {
      badgeLabel: "Verified Fresh Feed",
      detailText: `Location updated at ${formatIstDateTime(lastUpdatedAt)}`,
      isLivePulseAllowed: true,
    };
  }
  if (freshness === "stale" && lastUpdatedAt?.trim()) {
    return {
      badgeLabel: "Stale Feed",
      detailText: `Last location update · ${formatIstDateTime(lastUpdatedAt)}`,
      isLivePulseAllowed: false,
    };
  }
  if (freshness === "stale") {
    return {
      badgeLabel: "Stale Feed",
      detailText: "Location feed has not updated recently.",
      isLivePulseAllowed: false,
    };
  }
  return {
    badgeLabel: "Location Unavailable",
    detailText: "Vehicle location is currently unavailable.",
    isLivePulseAllowed: false,
  };
}
