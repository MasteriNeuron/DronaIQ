import { CheckCircle2, Clock, HelpCircle, ShieldCheck } from "lucide-react";
import { BOARDING_STATUS_META, formatIstDateTime } from "./format";
import type { BoardingEventRecord } from "./types";

export interface BoardingEventHistoryProps {
  studentName?: string | null;
  events: readonly BoardingEventRecord[];
}

const EVENT_BADGE_TONE: Record<
  "mint" | "amber" | "danger" | "slate",
  string
> = {
  mint: "border-[#147D58]/35 bg-[#DDF3E9] text-[#147D58]",
  amber: "border-[#B7791F]/35 bg-[#FFF2DA] text-[#B7791F]",
  danger: "border-[#B42336]/35 bg-[#FCE9E5] text-[#B42336]",
  slate: "border-[#E4E8F1] bg-[#F5F8FB] text-[#64748B]",
};

export function BoardingEventHistory({
  studentName,
  events,
}: BoardingEventHistoryProps) {
  return (
    <section
      aria-labelledby="transit-boarding-history-heading"
      className="rounded-3xl border border-[#E4E8F1] bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E8F1] pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#087F8C]">
            Authoritative Boarding Log
          </p>
          <h2
            id="transit-boarding-history-heading"
            className="mt-1 text-lg font-bold text-[#17243D]"
          >
            Boarding Event History
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            {studentName
              ? `Recorded boarding events for ${studentName}.`
              : "Recorded student boarding confirmations."}
          </p>
        </div>
      </div>

      {events.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-[#E4E8F1] bg-[#F5F8FB] p-6 text-center">
          <Clock className="mx-auto h-6 w-6 text-[#64748B]" aria-hidden="true" />
          <p className="mt-2 text-sm font-bold text-[#17243D]">
            No confirmed boarding event has been recorded yet.
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Boarding confirmation appears only after an authorised scan or attendant record
            is saved.
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {events.map((evt) => {
            const statusMeta =
              BOARDING_STATUS_META[evt.status] ?? BOARDING_STATUS_META.unknown;

            return (
              <li
                key={evt.id}
                className="rounded-2xl border border-[#E4E8F1] bg-white p-4 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${EVENT_BADGE_TONE[statusMeta.tone]}`}
                      >
                        {evt.confirmed ? (
                          <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                        ) : (
                          <HelpCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {evt.confirmed
                            ? statusMeta.label
                            : `${statusMeta.label} (Unconfirmed)`}
                        </span>
                      </span>

                      {evt.sourceLabel?.trim() ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#F5F8FB] px-2.5 py-0.5 text-[11px] font-medium text-[#64748B]">
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          <span>{evt.sourceLabel.trim()}</span>
                        </span>
                      ) : null}
                    </div>

                    <p className="mt-2 text-sm font-bold text-[#17243D]">
                      {evt.label}
                    </p>
                    {evt.stopName?.trim() ? (
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        Stop: {evt.stopName.trim()}
                      </p>
                    ) : null}
                    {evt.note?.trim() ? (
                      <p className="mt-1 text-xs text-[#64748B]">{evt.note.trim()}</p>
                    ) : null}
                  </div>

                  <time
                    dateTime={evt.timestampIso}
                    className="shrink-0 text-xs font-medium text-[#64748B] tabular-nums"
                  >
                    {formatIstDateTime(evt.timestampIso)}
                  </time>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
