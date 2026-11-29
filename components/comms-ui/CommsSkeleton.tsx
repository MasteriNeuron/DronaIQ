export function CommsSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading DronaIQ Comms">
      <div className="h-24 animate-pulse rounded-3xl bg-[#183A37]/20" />
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-2xl bg-white" />
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="h-36 animate-pulse rounded-3xl bg-white" />
        <div className="h-36 animate-pulse rounded-3xl bg-white" />
      </div>
      <div className="h-64 animate-pulse rounded-3xl bg-white" />
    </div>
  );
}
