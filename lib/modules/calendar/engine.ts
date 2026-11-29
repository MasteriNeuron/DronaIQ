import type { CalendarAudience, CalendarEventType } from "./schemas";

export interface CalendarPolicy {
  academic_year_label: string;
  weekly_off_days: number[]; // 0=Sun..6=Sat
  off_saturdays: number[];   // 1..5 (e.g. [2, 4] = 2nd & 4th Saturdays)
  default_start_time?: string;
  default_end_time?: string;
}

export interface CalendarEventRecord {
  id?: string;
  academic_year_label: string;
  title: string;
  title_hi?: string | null;
  description?: string | null;
  event_type: CalendarEventType;
  starts_on: string; // YYYY-MM-DD
  ends_on: string;   // YYYY-MM-DD
  is_school_closed: boolean;
  audience: CalendarAudience;
  target_tags?: string[];
}

export type DayResolutionStatus = "working_day" | "closed" | "weekly_off";

export interface DayEvaluation {
  date: string;
  status: DayResolutionStatus;
  is_working_day: boolean;
  is_half_day: boolean;
  reason: string;
  matching_events: CalendarEventRecord[];
}

export interface WorkingDaysSummary {
  from: string;
  to: string;
  total_days: number;
  working_days: number;
  closed_days: number;
  weekly_off_days: number;
  half_days: number;
  holidays: Array<{ date: string; title: string; event_type: CalendarEventType }>;
  breakdown: DayEvaluation[];
}

export interface EventConflictWarning {
  conflicting_event_id?: string;
  conflicting_title: string;
  overlap_start: string;
  overlap_end: string;
  message: string;
}

/** Parses YYYY-MM-DD into a UTC Date at midnight to avoid local timezone drift. */
export function parseUtcDate(ymd: string): Date {
  const parts = ymd.split("-").map(Number);
  const year = parts[0] ?? 1970;
  const month = parts[1] ?? 1;
  const day = parts[2] ?? 1;
  return new Date(Date.UTC(year, month - 1, day));
}

export function formatUtcDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Returns 1..5 for which occurrence of its weekday this date is in the month (e.g. 2nd Saturday = 2). */
export function nthWeekdayOfMonth(d: Date): number {
  return Math.ceil(d.getUTCDate() / 7);
}

/**
 * Pure working-day evaluator with strict precedence:
 * 1. Explicit `working_saturday` override -> working day (even if 2nd/4th Saturday).
 * 2. Explicit `is_school_closed = true` event (`holiday`, `vacation`, etc.) -> closed.
 * 3. Tenant `weekly_off_days` + `off_saturdays` -> weekly_off.
 * 4. Otherwise -> working day (with `is_half_day` flag if a `half_day` event matches).
 */
export function evaluateDayStatus(
  dateStr: string,
  policy: CalendarPolicy,
  events: readonly CalendarEventRecord[],
): DayEvaluation {
  const matching = events.filter((e) => e.starts_on <= dateStr && dateStr <= e.ends_on);

  const workingSaturdayOverride = matching.find((e) => e.event_type === "working_saturday");
  const isHalfDay = matching.some((e) => e.event_type === "half_day");

  if (workingSaturdayOverride) {
    return {
      date: dateStr,
      status: "working_day",
      is_working_day: true,
      is_half_day: isHalfDay,
      reason: `Working Saturday override: ${workingSaturdayOverride.title}`,
      matching_events: matching,
    };
  }

  const closedEvent = matching.find(
    (e) => e.is_school_closed || e.event_type === "holiday" || e.event_type === "vacation",
  );
  if (closedEvent && closedEvent.is_school_closed) {
    return {
      date: dateStr,
      status: "closed",
      is_working_day: false,
      is_half_day: false,
      reason: closedEvent.title,
      matching_events: matching,
    };
  }

  const d = parseUtcDate(dateStr);
  const dow = d.getUTCDay(); // 0=Sun..6=Sat

  if (policy.weekly_off_days.includes(dow)) {
    return {
      date: dateStr,
      status: "weekly_off",
      is_working_day: false,
      is_half_day: false,
      reason: "Weekly off day",
      matching_events: matching,
    };
  }

  if (dow === 6) {
    const nthSat = nthWeekdayOfMonth(d);
    if (policy.off_saturdays.includes(nthSat)) {
      return {
        date: dateStr,
        status: "weekly_off",
        is_working_day: false,
        is_half_day: false,
        reason: `${nthSat}${nthSat === 1 ? "st" : nthSat === 2 ? "nd" : nthSat === 3 ? "rd" : "th"} Saturday off`,
        matching_events: matching,
      };
    }
  }

  return {
    date: dateStr,
    status: "working_day",
    is_working_day: true,
    is_half_day: isHalfDay,
    reason: isHalfDay ? "Half working day" : "Regular working day",
    matching_events: matching,
  };
}

/** Computes working days, closed days, half days, and per-day breakdown across [fromStr, toStr]. */
export function calculateWorkingDaysRange(
  fromStr: string,
  toStr: string,
  policy: CalendarPolicy,
  events: readonly CalendarEventRecord[],
): WorkingDaysSummary {
  const start = parseUtcDate(fromStr);
  const end = parseUtcDate(toStr);
  const breakdown: DayEvaluation[] = [];
  const holidays: Array<{ date: string; title: string; event_type: CalendarEventType }> = [];

  let workingDays = 0;
  let closedDays = 0;
  let weeklyOffDays = 0;
  let halfDays = 0;

  for (let cur = new Date(start); cur <= end; cur.setUTCDate(cur.getUTCDate() + 1)) {
    const dateStr = formatUtcDate(cur);
    const evalResult = evaluateDayStatus(dateStr, policy, events);
    breakdown.push(evalResult);

    if (evalResult.is_working_day) {
      workingDays += 1;
      if (evalResult.is_half_day) halfDays += 1;
    } else if (evalResult.status === "closed") {
      closedDays += 1;
      const closedEvt = evalResult.matching_events.find((e) => e.is_school_closed);
      if (closedEvt) {
        holidays.push({ date: dateStr, title: closedEvt.title, event_type: closedEvt.event_type });
      }
    } else {
      weeklyOffDays += 1;
    }
  }

  return {
    from: fromStr,
    to: toStr,
    total_days: breakdown.length,
    working_days: workingDays,
    closed_days: closedDays,
    weekly_off_days: weeklyOffDays,
    half_days: halfDays,
    holidays,
    breakdown,
  };
}

/** Warns if a new `exam` or `ptm` event overlaps any `is_school_closed` event. */
export function detectEventConflicts(
  candidate: Pick<CalendarEventRecord, "id" | "event_type" | "starts_on" | "ends_on">,
  existingEvents: readonly CalendarEventRecord[],
): EventConflictWarning[] {
  if (candidate.event_type !== "exam" && candidate.event_type !== "ptm") {
    return [];
  }

  const warnings: EventConflictWarning[] = [];
  for (const evt of existingEvents) {
    if (candidate.id && evt.id === candidate.id) continue;
    if (!evt.is_school_closed) continue;
    if (evt.starts_on <= candidate.ends_on && evt.ends_on >= candidate.starts_on) {
      const overlapStart = evt.starts_on > candidate.starts_on ? evt.starts_on : candidate.starts_on;
      const overlapEnd = evt.ends_on < candidate.ends_on ? evt.ends_on : candidate.ends_on;
      warnings.push({
        conflicting_event_id: evt.id,
        conflicting_title: evt.title,
        overlap_start: overlapStart,
        overlap_end: overlapEnd,
        message: `${candidate.event_type.toUpperCase()} overlaps school-closed event "${evt.title}" (${overlapStart} to ${overlapEnd})`,
      });
    }
  }
  return warnings;
}

/**
 * Pure helper returning standard Indian national & gazetted school holidays for an academic year (April–March).
 * Accepts labels like "2026-27" or "2026-2027".
 */
export function seedIndianNationalHolidays(academicYearLabel: string): CalendarEventRecord[] {
  const match = /^(\d{4})/.exec(academicYearLabel.trim());
  const startYear = match ? Number(match[1]) : new Date().getUTCFullYear();
  const endYear = startYear + 1;

  return [
    {
      academic_year_label: academicYearLabel,
      title: "Ambedkar Jayanti",
      title_hi: "अम्बेडकर जयंती",
      description: "Gazetted national holiday",
      event_type: "holiday",
      starts_on: `${startYear}-04-14`,
      ends_on: `${startYear}-04-14`,
      is_school_closed: true,
      audience: "all",
      target_tags: [],
    },
    {
      academic_year_label: academicYearLabel,
      title: "Independence Day",
      title_hi: "स्वतंत्रता दिवस",
      description: "National Holiday",
      event_type: "holiday",
      starts_on: `${startYear}-08-15`,
      ends_on: `${startYear}-08-15`,
      is_school_closed: true,
      audience: "all",
      target_tags: [],
    },
    {
      academic_year_label: academicYearLabel,
      title: "Gandhi Jayanti",
      title_hi: "गांधी जयंती",
      description: "National Holiday",
      event_type: "holiday",
      starts_on: `${startYear}-10-02`,
      ends_on: `${startYear}-10-02`,
      is_school_closed: true,
      audience: "all",
      target_tags: [],
    },
    {
      academic_year_label: academicYearLabel,
      title: "Children's Day",
      title_hi: "बाल दिवस",
      description: "School celebration day (working)",
      event_type: "event",
      starts_on: `${startYear}-11-14`,
      ends_on: `${startYear}-11-14`,
      is_school_closed: false,
      audience: "all",
      target_tags: [],
    },
    {
      academic_year_label: academicYearLabel,
      title: "Christmas Day",
      title_hi: "क्रिसमस",
      description: "Gazetted holiday",
      event_type: "holiday",
      starts_on: `${startYear}-12-25`,
      ends_on: `${startYear}-12-25`,
      is_school_closed: true,
      audience: "all",
      target_tags: [],
    },
    {
      academic_year_label: academicYearLabel,
      title: "Republic Day",
      title_hi: "गणतंत्र दिवस",
      description: "National Holiday",
      event_type: "holiday",
      starts_on: `${endYear}-01-26`,
      ends_on: `${endYear}-01-26`,
      is_school_closed: true,
      audience: "all",
      target_tags: [],
    },
  ];
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function toIcsDate(ymd: string): string {
  return ymd.replace(/-/g, "");
}

function nextDayIcsDate(ymd: string): string {
  const d = parseUtcDate(ymd);
  d.setUTCDate(d.getUTCDate() + 1);
  return toIcsDate(formatUtcDate(d));
}

/** Generates an RFC 5545 compliant iCalendar (.ics) feed with CRLF line endings. */
export function generateIcsFeed(schoolName: string, events: readonly CalendarEventRecord[]): string {
  const nowStamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//DronaIQ//School Calendar Engine//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(`${schoolName} Academic Calendar`)}`,
  ];

  for (let i = 0; i < events.length; i += 1) {
    const evt = events[i]!;
    const uid = `${evt.id ?? `${evt.starts_on}-${i}`}@dronaiq.in`;
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${escapeIcsText(uid)}`);
    lines.push(`DTSTAMP:${nowStamp}`);
    lines.push(`DTSTART;VALUE=DATE:${toIcsDate(evt.starts_on)}`);
    // RFC 5545 all-day DTEND is exclusive
    lines.push(`DTEND;VALUE=DATE:${nextDayIcsDate(evt.ends_on)}`);
    lines.push(`SUMMARY:${escapeIcsText(evt.title)}`);
    if (evt.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(evt.description)}`);
    }
    lines.push(`CATEGORIES:${escapeIcsText(evt.event_type.toUpperCase())}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}
