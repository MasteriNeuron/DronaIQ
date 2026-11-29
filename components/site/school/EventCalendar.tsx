"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { EVENTS } from "@/lib/site/school/aarohan";
import { PhotoView } from "./PhotoView";

const MONTHS = ["2026-12", "2027-01", "2027-02", "2027-03"] as const;
const monthLabel = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const monthEvents = (month: string) => EVENTS.filter((event) => event.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date));

/** Editorial event timeline with a selectable featured date and stable image proportions. */
export function EventCalendar({ photos }: { photos: Record<string, string | null> }) {
  const [monthIndex, setMonthIndex] = useState(0);
  const [selected, setSelected] = useState(EVENTS[0]?.date ?? "");
  const month = MONTHS[monthIndex]!;
  const events = useMemo(() => monthEvents(month), [month]);
  const active = events.find((event) => event.date === selected) ?? events[0];

  const changeMonth = (nextIndex: number) => {
    const boundedIndex = Math.max(0, Math.min(MONTHS.length - 1, nextIndex));
    setMonthIndex(boundedIndex);
    setSelected(monthEvents(MONTHS[boundedIndex]!).at(0)?.date ?? "");
  };

  return (
    <div className="event-timeline">
      <div className="event-timeline__feature">
        <div className="event-timeline__month">
          <button type="button" onClick={() => changeMonth(monthIndex - 1)} disabled={monthIndex === 0} aria-label="Previous month"><ChevronLeft aria-hidden="true" /></button>
          <p>{monthLabel(month)}</p>
          <button type="button" onClick={() => changeMonth(monthIndex + 1)} disabled={monthIndex === MONTHS.length - 1} aria-label="Next month"><ChevronRight aria-hidden="true" /></button>
        </div>
        {active ? (
          <figure className="event-timeline__selected" aria-live="polite">
            {photos[active.date] ? <PhotoView key={active.date} src={photos[active.date]!} label={active.title} scene={active.scene} tone={active.tone} className="event-timeline__photo" tag={false} sizes="(min-width:1024px) 48vw, 100vw" /> : null}
            <figcaption>
              <span>{active.festival ? "School celebration" : "School calendar"} · {dayLabel(active.date)}</span>
              <h3>{active.title}</h3>
              <p>{active.text}</p>
            </figcaption>
          </figure>
        ) : <p className="event-timeline__empty">No events are listed for this month.</p>}
      </div>
      <div className="event-timeline__schedule">
        <p className="event-timeline__label">In {monthLabel(month)}</p>
        <ol>
          {events.map((event) => (
            <li key={event.date}>
              <button type="button" aria-pressed={active?.date === event.date} onClick={() => setSelected(event.date)}>
                <span className="event-timeline__date"><strong>{Number(event.date.slice(8))}</strong><small>{new Date(`${event.date}T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" })}</small></span>
                <span className="event-timeline__copy"><strong>{event.title}</strong><small>{event.text}</small></span>
                <ChevronRight className="event-timeline__arrow" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
        <p className="event-timeline__note">All dates are fictional demo entries.</p>
        <Link href="/downloads/drona-academic-calendar-sample.pdf" className="site-text-link"><CalendarDays aria-hidden="true" />View School Calendar<ChevronRight aria-hidden="true" /></Link>
      </div>
    </div>
  );
}
