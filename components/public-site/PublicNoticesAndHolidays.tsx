"use client";

import { useState } from "react";
import { formatIstDate } from "@/lib/portal/format";
import type { PublicHolidayItem, PublicNoticeItem } from "./types";

export interface PublicNoticesAndHolidaysProps {
  notices: readonly PublicNoticeItem[];
  holidays: readonly PublicHolidayItem[];
}

function getIstMonthAndDay(isoOrDate: string): { month: string; day: string } {
  const trimmed = isoOrDate.trim();
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const parsed = ymdMatch
    ? new Date(`${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}T12:00:00+05:30`)
    : new Date(trimmed);

  if (Number.isNaN(parsed.getTime())) {
    return { month: "DATE", day: "--" };
  }

  const month = new Intl.DateTimeFormat("en-IN", {
    month: "short",
    timeZone: "Asia/Kolkata",
  })
    .format(parsed)
    .toUpperCase();

  const day = new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(parsed);

  return { month, day };
}

function formatHolidayRange(startsOn: string, endsOn?: string | null): string {
  const startLabel = formatIstDate(startsOn);
  if (!endsOn?.trim() || endsOn.trim() === startsOn.trim()) {
    return startLabel;
  }
  return `${startLabel} – ${formatIstDate(endsOn)}`;
}

export function PublicNoticesAndHolidays({
  notices,
  holidays,
}: PublicNoticesAndHolidaysProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  function toggleNotice(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <section
      id="notices"
      aria-labelledby="public-notices-heading"
      className="bg-[#F7F8FC] py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left 7 cols: Public Circulars & Noticeboard */}
          <div className="lg:col-span-7">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-[#5867D9]">
                  Official Announcements
                </p>
                <h2
                  id="public-notices-heading"
                  className="mt-2 text-2xl font-bold tracking-tight text-[#202B45] sm:text-3xl"
                >
                  Noticeboard &amp; Circulars
                </h2>
              </div>
              {notices.length > 0 && (
                <span className="inline-flex items-center rounded-full border border-[#E7E9F2] bg-white px-3 py-1 text-xs font-semibold text-[#29365F]">
                  {notices.length} {notices.length === 1 ? "Notice" : "Notices"}
                </span>
              )}
            </div>

            {notices.length === 0 ? (
              <div className="mt-6 rounded-3xl border border-[#E7E9F2] bg-white p-7 text-center">
                <p className="text-sm font-semibold text-[#202B45]">
                  No public notices published yet
                </p>
                <p className="mt-1.5 text-sm text-[#64748B]">
                  Published institutional circulars and parent announcements will appear here.
                </p>
              </div>
            ) : (
              <div className="mt-6 space-y-3.5">
                {notices.map((notice) => {
                  const hasBody = Boolean(notice.body?.trim());
                  const isExpanded = Boolean(expandedIds[notice.id]);

                  return (
                    <article
                      key={notice.id}
                      className="rounded-2xl border border-[#E7E9F2] bg-white p-5 shadow-xs transition hover:border-[#5867D9]/35"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {notice.category?.trim() && (
                            <span className="inline-flex items-center rounded-full bg-[#F2EEFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#202B45]">
                              {notice.category.trim()}
                            </span>
                          )}
                          <time
                            dateTime={notice.publishAt}
                            className="text-xs font-medium text-[#64748B]"
                          >
                            {formatIstDate(notice.publishAt)}
                          </time>
                        </div>

                        {hasBody && (
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => toggleNotice(notice.id)}
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-[#5867D9] transition hover:bg-[#F2EEFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5867D9]"
                          >
                            <span>{isExpanded ? "Hide details" : "Read circular"}</span>
                          </button>
                        )}
                      </div>

                      <h3 className="mt-2.5 text-base font-bold text-[#202B45]">{notice.title}</h3>

                      {hasBody && isExpanded && (
                        <p className="mt-3 border-t border-[#E7E9F2] pt-3 whitespace-pre-line text-sm leading-relaxed text-[#64748B]">
                          {notice.body?.trim()}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right 5 cols: Academic Calendar & Upcoming Holidays */}
          <div id="calendar" className="lg:col-span-5">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-[#5867D9]">
                  School Schedule
                </p>
                <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#202B45] sm:text-3xl">
                  Upcoming Holidays &amp; Events
                </h2>
              </div>
            </div>

            {holidays.length === 0 ? (
              <div className="mt-6 rounded-3xl border border-[#E7E9F2] bg-white p-7 text-center">
                <p className="text-sm font-semibold text-[#202B45]">
                  No upcoming holidays or events scheduled
                </p>
                <p className="mt-1.5 text-sm text-[#64748B]">
                  Upcoming academic calendar dates and gazetted school holidays will display here.
                </p>
              </div>
            ) : (
              <div className="mt-6 space-y-3">
                {holidays.map((holiday) => {
                  const { month, day } = getIstMonthAndDay(holiday.startsOn);
                  return (
                    <div
                      key={holiday.id}
                      className="flex items-start gap-4 rounded-2xl border border-[#E7E9F2] bg-white p-4 shadow-xs"
                    >
                      <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl border border-[#E7E9F2] bg-[#F2EEFF] text-[#202B45]">
                        <span className="text-[10px] font-bold tracking-wider text-[#29365F]">
                          {month}
                        </span>
                        <span className="text-lg font-extrabold leading-tight">{day}</span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-bold text-[#202B45]">{holiday.title}</h3>
                        <p className="mt-1 text-xs font-medium text-[#64748B]">
                          {formatHolidayRange(holiday.startsOn, holiday.endsOn)}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {holiday.eventType?.trim() && (
                            <span className="inline-flex items-center rounded-full border border-[#E7E9F2] bg-[#F7F8FC] px-2.5 py-0.5 text-[11px] font-semibold text-[#29365F]">
                              {holiday.eventType.trim()}
                            </span>
                          )}
                          {holiday.isSchoolClosed === true && (
                            <span className="inline-flex items-center rounded-full border border-[#F18D83]/60 bg-[#F18D83]/25 px-2.5 py-0.5 text-[11px] font-semibold text-[#202B45]">
                              Campus Closed
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
