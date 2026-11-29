import { Bus, RefreshCw } from "lucide-react";
import { SHIFT_LABEL } from "./format";
import type { TransportShift, TransportViewMode } from "./types";

export interface TransportHeaderProps {
  viewMode: TransportViewMode;
  schoolName?: string | null;
  selectedWardName?: string | null;
  selectedShift: TransportShift;
  customShiftLabel?: string | null;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

export function TransportHeader({
  viewMode,
  schoolName,
  selectedWardName,
  selectedShift,
  customShiftLabel,
  onRefresh,
  isRefreshing = false,
}: TransportHeaderProps) {
  const shiftLabel =
    selectedShift === "custom" && customShiftLabel?.trim()
      ? customShiftLabel.trim()
      : SHIFT_LABEL[selectedShift];

  return (
    <header className="sticky top-2 z-20 rounded-3xl border border-white/75 bg-white/80 px-5 py-4 shadow-sm backdrop-blur-xl sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E5F6F7] px-3 py-1 text-xs font-bold tracking-wide text-[#103B46]">
              <Bus className="h-3.5 w-3.5 text-[#087F8C]" aria-hidden="true" />
              <span>DRONAIQ TRANSIT</span>
            </span>
            {schoolName?.trim() ? (
              <span className="inline-flex items-center rounded-full border border-[#E4E8F1] bg-white px-3 py-0.5 text-xs font-semibold text-[#17243D]">
                {schoolName.trim()}
              </span>
            ) : null}
            <span className="inline-flex items-center rounded-full bg-[#DDEBFA] px-3 py-0.5 text-xs font-semibold text-[#17243D]">
              {shiftLabel}
            </span>
            {viewMode === "family" && selectedWardName ? (
              <span className="inline-flex items-center rounded-full bg-[#F1EAFE] px-3 py-0.5 text-xs font-semibold text-[#17243D]">
                {selectedWardName}
              </span>
            ) : viewMode === "operations" ? (
              <span className="inline-flex items-center rounded-full bg-[#103B46] px-3 py-0.5 text-xs font-semibold text-white">
                Fleet Operations Mode
              </span>
            ) : null}
          </div>

          <p className="mt-2 text-sm font-medium text-[#64748B]">
            {viewMode === "operations"
              ? "Route sequences, telemetry freshness, and verified campus transit exceptions."
              : "Your child's school journey, clearly connected."}
          </p>
        </div>

        {onRefresh ? (
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-[#E4E8F1] bg-white px-4 py-2 text-xs font-semibold text-[#17243D] shadow-xs transition hover:border-[#087F8C] hover:text-[#087F8C] disabled:opacity-60 sm:self-center"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isRefreshing ? "Refreshing..." : "Refresh"}</span>
          </button>
        ) : null}
      </div>
    </header>
  );
}
