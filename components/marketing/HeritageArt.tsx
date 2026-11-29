/**
 * Restrained heritage line art (fine gold strokes): lotus, cusped temple arch, manuscript leaf and ornamental divider.
 * Purely decorative, hidden from assistive tech. No inline styles: colour comes from `currentColor`.
 */
const PETAL = "M0 0 C 9 -16 9 -38 0 -56 C -9 -38 -9 -16 0 0 Z";

export function Lotus({ className = "" }: { className?: string }) {
  const outer = Array.from({ length: 12 }, (_, i) => i * 30);
  const inner = Array.from({ length: 8 }, (_, i) => i * 45 + 22.5);
  return (
    <svg viewBox="-70 -70 140 140" className={className} fill="none" stroke="currentColor" strokeWidth="0.9" strokeLinejoin="round" aria-hidden>
      {outer.map((a) => (<path key={`o${a}`} d={PETAL} transform={`rotate(${a}) scale(1.1)`} />))}
      {inner.map((a) => (<path key={`i${a}`} d={PETAL} transform={`rotate(${a}) scale(0.72)`} />))}
      <circle r="9" /><circle r="4" />
      {Array.from({ length: 12 }, (_, i) => (<circle key={i} cx={+(Math.cos((i * Math.PI) / 6) * 14).toFixed(3)} cy={+(Math.sin((i * Math.PI) / 6) * 14).toFixed(3)} r="0.8" fill="currentColor" stroke="none" />))}
    </svg>
  );
}

/** A cusped temple / jharokha arch outline. Use as a frame behind a product screen or photograph. */
export function ArchFrame({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 420 540" className={className} fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M16 540 V230 C16 140 90 80 210 10 C330 80 404 140 404 230 V540" />
      <path d="M36 540 V232 C36 150 104 96 210 32 C316 96 384 150 384 232 V540" opacity="0.7" />
      <path d="M56 540 V236 C56 160 118 112 210 56 C302 112 364 160 364 236 V540" opacity="0.45" />
      <circle cx="210" cy="10" r="4" fill="currentColor" stroke="none" />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => { const x = 66 + i * 48; return <path key={i} d={`M${x} 232 q 12 -22 24 0`} opacity="0.55" />; })}
      <path d="M150 52 q 60 -34 120 0" opacity="0.6" />
    </svg>
  );
}

export function ManuscriptLeaf({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 260 340" className={className} fill="none" stroke="currentColor" strokeWidth="1" aria-hidden>
      <rect x="6" y="6" width="248" height="328" rx="6" />
      <rect x="18" y="18" width="224" height="304" rx="3" opacity="0.6" />
      {Array.from({ length: 11 }, (_, i) => (<path key={i} d={`M38 ${70 + i * 20} H222`} opacity={i % 5 === 4 ? 0.25 : 0.55} />))}
      <circle cx="130" cy="42" r="11" opacity="0.8" /><circle cx="130" cy="42" r="4" opacity="0.8" />
      <path d="M38 300 H222" opacity="0.5" /><path d="M96 312 H164" opacity="0.4" />
    </svg>
  );
}

/** Gold hairline with a small lotus at the centre. */
export function OrnamentDivider({ className = "" }: { className?: string }) {
  return (
    <div className={`dq-ornament ${className}`} role="presentation" aria-hidden>
      <Lotus className="h-7 w-7" />
    </div>
  );
}
