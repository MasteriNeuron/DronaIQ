export function PortalSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
      {/* Header skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-4 w-32 animate-pulse rounded bg-slate-200" />
          <div className="h-7 w-72 animate-pulse rounded bg-slate-200" />
          <div className="h-4 w-56 animate-pulse rounded bg-slate-100" />
        </div>
        <div className="h-9 w-28 animate-pulse rounded-lg bg-slate-200" />
      </div>

      {/* Four KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs"
          >
            <div className="flex items-start justify-between">
              <div className="h-3.5 w-28 animate-pulse rounded bg-slate-200" />
              <div className="h-9 w-9 animate-pulse rounded-lg bg-slate-100" />
            </div>
            <div className="mt-4 h-8 w-24 animate-pulse rounded bg-slate-200" />
            <div className="mt-4 h-3.5 w-40 animate-pulse rounded bg-slate-100" />
          </div>
        ))}
      </div>

      {/* Main workspace grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 lg:col-span-2">
          <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
          <div className="mt-4 space-y-3">
            {[0, 1, 2].map((r) => (
              <div key={r} className="h-16 animate-pulse rounded-lg bg-slate-100" />
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
          <div className="h-5 w-40 animate-pulse rounded bg-slate-200" />
          <div className="mt-4 space-y-3">
            {[0, 1, 2].map((r) => (
              <div key={r} className="h-12 animate-pulse rounded-lg bg-slate-100" />
            ))}
          </div>
        </div>
      </div>

      {/* Lower panels */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {[0, 1].map((p) => (
          <div key={p} className="rounded-xl border border-[#E2E8F0] bg-white p-5">
            <div className="h-5 w-44 animate-pulse rounded bg-slate-200" />
            <div className="mt-4 h-36 animate-pulse rounded-lg bg-slate-100" />
          </div>
        ))}
      </div>
    </div>
  );
}
