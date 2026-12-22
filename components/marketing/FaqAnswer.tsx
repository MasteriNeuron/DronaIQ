import Link from "@/components/marketing/MLink";
import { parseBlocks } from "@/lib/eklavya/validate";

/** Answer text with its [label](/path) links rendered as real links (the same safe parser the chat uses). */
export function FaqAnswer({ text }: { text: string }) {
  return (
    <>
      {parseBlocks(text).map((b, i) => (
        <p key={i} className="mt-3 text-[15px] leading-relaxed text-dq-navy/75">
          {b.pieces.map((p, j) => p.t === "link" ? <Link key={j} href={p.href} className="font-medium text-dq-saffron-hover underline decoration-dq-saffron/40 underline-offset-2 hover:decoration-dq-saffron">{p.v}</Link> : p.t === "bold" ? <strong key={j}>{p.v}</strong> : <span key={j}>{p.v}</span>)}
        </p>
      ))}
    </>
  );
}
