import Image from "next/image";

const SIZES = { sm: { px: 28, text: "text-sm" }, md: { px: 44, text: "text-xl" }, lg: { px: 72, text: "text-3xl" } } as const;

/** Round logo badge (the full logo sits inside the circle) + crisp HTML wordmark ("Drona" + saffron "IQ"). No inline styles (strict CSP). */
export function BrandWordmark({ size = "md", onDark = false }: { size?: keyof typeof SIZES; onDark?: boolean }) {
  const s = SIZES[size];
  return (
    <span className="inline-flex items-center gap-2.5" aria-label="DronaIQ">
      <Image src="/brand/dronaiq-badge.webp" alt="" width={s.px} height={s.px} className="rounded-full" />
      <span className={`font-brand font-bold tracking-tight ${s.text}`}>
        <span className={onDark ? "text-white" : "text-dq-navy"}>Drona</span>
        <span className="text-dq-saffron">IQ</span>
      </span>
    </span>
  );
}
