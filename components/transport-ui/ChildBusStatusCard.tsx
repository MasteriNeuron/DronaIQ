import {
  AlertCircle,
  Bus,
  CheckCircle2,
  Clock,
  HelpCircle,
  MapPin,
  Users,
} from "lucide-react";
import { BOARDING_STATUS_META, formatIstDateTime } from "./format";
import type {
  BoardingStatus,
  BusRouteSummary,
  ChildTransportAssignment,
} from "./types";

export interface ChildBusStatusCardProps {
  assignments: readonly ChildTransportAssignment[];
  selectedAssignment: ChildTransportAssignment | null;
  assignedRoute: BusRouteSummary | null;
  onSelectWard?: (studentId: string) => void;
}

const BADGE_CLASSES: Record<"mint" | "amber" | "danger" | "slate", string> = {
  mint: "border-[#147D58]/35 bg-[#DDF3E9] text-[#147D58]",
  amber: "border-[#B7791F]/35 bg-[#FFF2DA] text-[#B7791F]",
  danger: "border-[#B42336]/35 bg-[#FCE9E5] text-[#B42336]",
  slate: "border-[#E4E8F1] bg-[#F5F8FB] text-[#64748B]",
};

function renderBoardingIcon(status: BoardingStatus) {
  if (status === "boarded" || status === "dropped_off") {
    return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (status === "awaiting_pickup") {
    return <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (status === "absent") {
    return <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  return <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

export function ChildBusStatusCard({
  assignments,
  selectedAssignment,
  assignedRoute,
  onSelectWard,
}: ChildBusStatusCardProps) {
  if (assignments.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="transit-child-card-heading"
      className="rounded-3xl border border-white/80 bg-white/85 p-5 shadow-xs backdrop-blur-xl sm:p-6"
    >
      {/* Multi-child selector when > 1 linked ward */}
      {assignments.length > 1 ? (
        <div className="mb-4 border-b border-[#E4E8F1] pb-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#64748B]">
            <Users className="h-3.5 w-3.5 text-[#087F8C]" aria-hidden="true" />
            <span>Select Child ({assignments.length})</span>
          </div>
          <div
            role="tablist"
            aria-label="Children assigned to transport"
            className="mt-2.5 flex flex-wrap gap-2"
          >
            {assignments.map((child) => {
              const active = child.studentId === selectedAssignment?.studentId;
              return (
                <button
                  key={child.studentId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectWard?.(child.studentId)}
                  className={`rounded-2xl border px-3.5 py-2 text-left text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087F8C] ${
                    active
                      ? "border-[#087F8C] bg-[#087F8C] text-white"
                      : "border-[#E4E8F1] bg-white text-[#17243D] hover:border-[#087F8C]"
                  }`}
                >
                  <span className="block font-bold">{child.studentName}</span>
                  {child.className ? (
                    <span
                      className={`text-[11px] ${
                        active ? "text-[#E5F6F7]" : "text-[#64748B]"
                      }`}
                    >
                      {[child.className, child.section].filter(Boolean).join(" · ")}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {selectedAssignment ? (
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#087F8C]">
                Child Transport Profile
              </p>
              <h2
                id="transit-child-card-heading"
                className="mt-1 text-xl font-bold text-[#17243D]"
              >
                {selectedAssignment.studentName}
              </h2>
              {selectedAssignment.className || selectedAssignment.section ? (
                <p className="mt-0.5 text-xs font-medium text-[#64748B]">
                  {[selectedAssignment.className, selectedAssignment.section]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              ) : null}
            </div>

            {(() => {
              const meta =
                BOARDING_STATUS_META[selectedAssignment.boardingStatus] ??
                BOARDING_STATUS_META.unknown;
              return (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold ${BADGE_CLASSES[meta.tone]}`}
                >
                  {renderBoardingIcon(selectedAssignment.boardingStatus)}
                  <span>{meta.label}</span>
                </span>
              );
            })()}
          </div>

          <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#E4E8F1] bg-white p-3.5">
              <dt className="flex items-center gap-1.5 text-[11px] font-medium text-[#64748B]">
                <Bus className="h-3.5 w-3.5 text-[#087F8C]" aria-hidden="true" />
                <span>Assigned Route &amp; Vehicle</span>
              </dt>
              <dd className="mt-1 text-sm font-bold text-[#17243D]">
                {assignedRoute
                  ? `${assignedRoute.routeCode} · ${assignedRoute.routeName}`
                  : "Unassigned"}
              </dd>
              {selectedAssignment.vehicleLabel || assignedRoute?.vehicleLabel ? (
                <dd className="mt-0.5 text-xs text-[#64748B]">
                  {selectedAssignment.vehicleLabel ?? assignedRoute?.vehicleLabel}
                </dd>
              ) : null}
            </div>

            <div className="rounded-2xl border border-[#E4E8F1] bg-white p-3.5">
              <dt className="flex items-center gap-1.5 text-[11px] font-medium text-[#64748B]">
                <MapPin className="h-3.5 w-3.5 text-[#087F8C]" aria-hidden="true" />
                <span>Morning Pickup Stop</span>
              </dt>
              <dd className="mt-1 text-sm font-bold text-[#17243D]">
                {selectedAssignment.morningStopName?.trim() || "Not specified"}
              </dd>
            </div>

            <div className="rounded-2xl border border-[#E4E8F1] bg-white p-3.5">
              <dt className="flex items-center gap-1.5 text-[11px] font-medium text-[#64748B]">
                <MapPin className="h-3.5 w-3.5 text-[#0E7490]" aria-hidden="true" />
                <span>Afternoon Drop Stop</span>
              </dt>
              <dd className="mt-1 text-sm font-bold text-[#17243D]">
                {selectedAssignment.afternoonStopName?.trim() || "Not specified"}
              </dd>
            </div>

            <div className="rounded-2xl border border-[#E4E8F1] bg-white p-3.5">
              <dt className="flex items-center gap-1.5 text-[11px] font-medium text-[#64748B]">
                <Clock className="h-3.5 w-3.5 text-[#087F8C]" aria-hidden="true" />
                <span>Latest Recorded Event</span>
              </dt>
              <dd className="mt-1 text-xs font-bold text-[#17243D]">
                {selectedAssignment.lastEventAt
                  ? formatIstDateTime(selectedAssignment.lastEventAt)
                  : "No event recorded yet"}
              </dd>
              {selectedAssignment.lastEventNote?.trim() ? (
                <dd className="mt-0.5 text-xs text-[#64748B]">
                  {selectedAssignment.lastEventNote.trim()}
                </dd>
              ) : null}
            </div>
          </dl>
        </div>
      ) : null}
    </section>
  );
}
