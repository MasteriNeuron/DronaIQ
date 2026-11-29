import { Bus } from "lucide-react";
import type { BusRouteSummary, TransportShift, TransportViewMode } from "./types";

export interface RouteSelectorBarProps {
  viewMode: TransportViewMode;
  routes: readonly BusRouteSummary[];
  selectedRouteId: string;
  selectedShift: TransportShift;
  onSelectRoute?: (routeId: string) => void;
  onSelectShift?: (shift: TransportShift) => void;
}

export function RouteSelectorBar({
  viewMode,
  routes,
  selectedRouteId,
  selectedShift,
  onSelectRoute,
  onSelectShift,
}: RouteSelectorBarProps) {
  const hasMorning = routes.some((r) => r.shift === "morning_pickup");
  const hasAfternoon = routes.some((r) => r.shift === "afternoon_drop");
  const customRoute = routes.find((r) => r.shift === "custom");

  const availableShifts: Array<{ value: TransportShift; label: string }> = [];
  if (hasMorning || availableShifts.length === 0) {
    availableShifts.push({ value: "morning_pickup", label: "Morning Pickup" });
  }
  if (hasAfternoon || availableShifts.length > 0) {
    if (hasAfternoon) {
      availableShifts.push({ value: "afternoon_drop", label: "Afternoon Drop" });
    }
  }
  if (customRoute) {
    availableShifts.push({
      value: "custom",
      label: customRoute.customShiftLabel?.trim() || "Custom Shift",
    });
  }

  return (
    <section
      aria-label="Route and shift selection"
      className="flex flex-col gap-3 rounded-3xl border border-white/80 bg-white/75 p-4 shadow-xs backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between"
    >
      {/* Shift Selector */}
      <div
        role="group"
        aria-label="Select transport shift"
        className="inline-flex flex-wrap gap-1.5 rounded-2xl border border-[#E4E8F1] bg-[#F5F8FB] p-1"
      >
        {availableShifts.map((opt) => {
          const active = selectedShift === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => onSelectShift?.(opt.value)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087F8C] ${
                active
                  ? "bg-[#087F8C] text-white shadow-xs"
                  : "text-[#17243D] hover:bg-white"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Route Selector (shown in operations mode or when multiple routes exist) */}
      {(viewMode === "operations" || routes.length > 1) && routes.length > 0 ? (
        <div className="flex items-center gap-2">
          <Bus className="h-4 w-4 shrink-0 text-[#087F8C]" aria-hidden="true" />
          <label className="text-xs font-semibold text-[#64748B]">
            <span className="sr-only">Select bus route</span>
            <select
              value={selectedRouteId}
              onChange={(e) => onSelectRoute?.(e.target.value)}
              className="rounded-xl border border-[#E4E8F1] bg-white px-3.5 py-2 text-xs font-semibold text-[#17243D] focus:border-[#087F8C] focus:outline-none focus:ring-2 focus:ring-[#087F8C]/20"
            >
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.routeCode} · {r.routeName}
                  {r.vehicleLabel ? ` (${r.vehicleLabel})` : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}
    </section>
  );
}
