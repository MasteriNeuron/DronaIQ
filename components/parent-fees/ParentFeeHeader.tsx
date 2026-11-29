import { ShieldCheck } from "lucide-react";

export interface ParentFeeHeaderProps {
  schoolName?: string | null;
  academicSession?: string | null;
  guardianName?: string | null;
}

export function ParentFeeHeader({
  schoolName,
  academicSession,
  guardianName,
}: ParentFeeHeaderProps) {
  return (
    <header className="sticky top-2 z-20 rounded-3xl border border-white/75 bg-white/80 px-5 py-4 shadow-sm backdrop-blur-xl sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EDEBFF] px-3 py-1 text-xs font-bold text-[#1648C7]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>DronaIQ ClearPay</span>
            </span>
            {schoolName?.trim() ? (
              <span className="inline-flex items-center rounded-full border border-[#E4E8F1] bg-white px-3 py-0.5 text-xs font-semibold text-[#17243D]">
                {schoolName.trim()}
              </span>
            ) : null}
            {academicSession?.trim() ? (
              <span className="inline-flex items-center rounded-full border border-[#E4E8F1] bg-[#DDF1FA] px-3 py-0.5 text-xs font-semibold text-[#0E7490]">
                Session {academicSession.trim()}
              </span>
            ) : null}
          </div>

          <h1 className="mt-2 text-xl font-bold tracking-tight text-[#17243D] sm:text-2xl">
            Family Fee Centre
          </h1>
          <p className="mt-0.5 text-xs text-[#64748B] sm:text-sm">
            Your child&apos;s school fees, clearly organised.
          </p>
        </div>

        {guardianName?.trim() ? (
          <div className="shrink-0 rounded-2xl border border-[#E4E8F1] bg-white px-4 py-2.5 text-left sm:text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Guardian Account
            </p>
            <p className="mt-0.5 text-sm font-bold text-[#17243D]">
              {guardianName.trim()}
            </p>
          </div>
        ) : null}
      </div>
    </header>
  );
}
