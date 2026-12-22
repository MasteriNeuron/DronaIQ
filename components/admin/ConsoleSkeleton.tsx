/** What a console page looks like while its data is on the way: same header and card grid, so nothing jumps when it arrives. */
export function ConsoleSkeleton({ label = "Loading" }: { label?: string }) {
  return (
    <div aria-busy="true" aria-label={label} role="status">
      <div className="mb-5 space-y-2">
        <div className="h-8 w-56 animate-pulse rounded-md bg-slate-200" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-slate-100" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-xl border border-adm-line bg-white p-4 shadow-sm sm:p-5">
            <div className="h-3.5 w-24 animate-pulse rounded bg-slate-200" />
            <div className="mt-4 h-7 w-20 animate-pulse rounded bg-slate-200" />
            <div className="mt-3 h-3 w-32 animate-pulse rounded bg-slate-100" />
          </div>
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="rounded-xl border border-adm-line bg-white p-4 shadow-sm sm:p-5">
            <div className="h-3.5 w-36 animate-pulse rounded bg-slate-200" />
            <div className="mt-4 space-y-3">
              {[0, 1, 2, 3].map((j) => <div key={j} className="h-4 animate-pulse rounded bg-slate-100" />)}
            </div>
          </div>
        ))}
      </div>
      <span className="sr-only">{label}…</span>
    </div>
  );
}
