import { Lotus } from "@/components/marketing/HeritageArt";
import type { Quote } from "@/lib/marketing/catalog";

/** A Sanskrit verse with transliteration, translation and source. Verses are shown with their traditional attribution. */
export function QuoteCard({ q, tone = "light", size = "md", className = "" }: { q: Quote; tone?: "light" | "dark"; size?: "md" | "lg"; className?: string }) {
  const dark = tone === "dark";
  return (
    <figure className={`relative overflow-hidden rounded-3xl p-7 md:p-9 ${dark ? "dq-glass-dark text-white" : "dq-paper"} ${className}`}>
      <Lotus className={`pointer-events-none absolute -right-8 -top-8 h-36 w-36 ${dark ? "text-dq-saffron/25" : "text-dq-saffron/30"}`} />
      <blockquote className="relative">
        <p lang="sa" className={`dq-sanskrit ${size === "lg" ? "text-3xl md:text-5xl" : "text-2xl md:text-3xl"} ${dark ? "text-dq-gold-soft" : "text-dq-navy"}`}>{q.sa}</p>
        {q.sa2 ? <p lang="sa" className={`dq-sanskrit mt-2 text-lg md:text-xl ${dark ? "text-white/80" : "text-dq-navy/80"}`}>{q.sa2}</p> : null}
        <p className={`dq-serif-i mt-5 text-lg md:text-xl ${dark ? "text-dq-gold-soft/90" : "text-dq-saffron-hover"}`}>{q.translit}{q.translit2 ? <><br />{q.translit2}</> : null}</p>
        <p className={`dq-serif mt-4 text-2xl leading-snug md:text-[1.7rem] ${dark ? "text-white" : "text-dq-navy"}`}>&ldquo;{q.en}&rdquo;{q.en2 ? <span className={`mt-1 block text-xl ${dark ? "text-white/80" : "text-dq-charcoal/80"}`}>{q.en2}</span> : null}</p>
      </blockquote>
      <figcaption className={`relative mt-6 border-t pt-4 text-sm ${dark ? "border-white/15 text-white/70" : "border-dq-navy/10 text-dq-charcoal/70"}`}>
        <span className={`font-semibold ${dark ? "text-dq-gold-soft" : "text-dq-navy"}`}>{q.source}</span>
        <span className="mt-1 block">{q.context}</span>
      </figcaption>
    </figure>
  );
}
