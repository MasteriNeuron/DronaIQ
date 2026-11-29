import { UserCheck, Users } from "lucide-react";
import type { ParentWardSummary } from "./types";

export interface ParentWardSwitcherProps {
  wards: readonly ParentWardSummary[];
  selectedWard: ParentWardSummary | null;
  onSelectWard?: (studentId: string) => void;
}

function formatWardSubline(ward: ParentWardSummary): string {
  const parts: string[] = [];
  if (ward.className?.trim()) {
    const classLabel = ward.section?.trim()
      ? `${ward.className.trim()} · ${ward.section.trim()}`
      : ward.className.trim();
    parts.push(classLabel);
  }
  if (ward.admissionNo?.trim()) {
    parts.push(`Adm. ${ward.admissionNo.trim()}`);
  }
  if (ward.rollNo?.trim()) {
    parts.push(`Roll ${ward.rollNo.trim()}`);
  }
  return parts.join(" · ");
}

export function ParentWardSwitcher({
  wards,
  selectedWard,
  onSelectWard,
}: ParentWardSwitcherProps) {
  if (wards.length === 0) {
    return null;
  }

  if (wards.length === 1 && selectedWard) {
    const subline = formatWardSubline(selectedWard);
    return (
      <section
        aria-label="Selected student profile"
        className="rounded-3xl border border-white/80 bg-white/75 px-5 py-3.5 shadow-xs backdrop-blur-xl"
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#DDF1FA] text-[#1648C7]">
            <UserCheck className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Viewing Fee Records For
            </p>
            <p className="text-sm font-bold text-[#17243D]">
              {selectedWard.studentName}
              {subline ? (
                <span className="ml-2 font-medium text-[#64748B]">
                  ({subline})
                </span>
              ) : null}
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Select child to view fees"
      className="rounded-3xl border border-white/80 bg-white/75 p-4 shadow-xs backdrop-blur-xl sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#64748B]">
          <Users className="h-4 w-4 text-[#1648C7]" aria-hidden="true" />
          <span>Select Child ({wards.length})</span>
        </div>
        {selectedWard ? (
          <p className="text-xs font-medium text-[#64748B]">
            Showing fees for{" "}
            <strong className="text-[#17243D]">{selectedWard.studentName}</strong>
          </p>
        ) : null}
      </div>

      <div
        role="tablist"
        aria-label="Children linked to guardian account"
        className="mt-3 flex flex-wrap gap-2.5"
      >
        {wards.map((ward) => {
          const isSelected = ward.studentId === selectedWard?.studentId;
          const subline = formatWardSubline(ward);
          return (
            <button
              key={ward.studentId}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => onSelectWard?.(ward.studentId)}
              className={`rounded-2xl border px-4 py-2.5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3978EE] ${
                isSelected
                  ? "border-[#1648C7] bg-[#1648C7] text-white shadow-sm"
                  : "border-[#E4E8F1] bg-white text-[#17243D] hover:border-[#3978EE]"
              }`}
            >
              <span className="block text-sm font-bold">{ward.studentName}</span>
              {subline ? (
                <span
                  className={`mt-0.5 block text-[11px] ${
                    isSelected ? "text-[#DDF1FA]" : "text-[#64748B]"
                  }`}
                >
                  {subline}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
