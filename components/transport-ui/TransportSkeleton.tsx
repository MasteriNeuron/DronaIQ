export function TransportSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading transport status">
      <div className="h-20 animate-pulse rounded-3xl bg-white" />
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="h-56 animate-pulse rounded-3xl bg-[#103B46]/20 lg:col-span-7" />
        <div className="h-56 animate-pulse rounded-3xl bg-white lg:col-span-5" />
      </div>
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-2xl bg-white" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-3xl bg-white" />
    </div>
  );
}
