import Image from "next/image";
import type { MagazineStyle } from "@/lib/magazine/styles";

/**
 * One magazine cover drawn in CSS from a Magazine Studio style. Colours come from the style's class in
 * public/magazine/magazine.css, so no inline styles are needed. With a photo it is a full cover; without,
 * a light abstract cover for the style gallery.
 */
export function MagazineCover({ style, masthead = "The Chronicle", issue = "Annual Magazine", year = "2026–27", headline, chip, photo, priority = false, className = "" }: {
  style: MagazineStyle; masthead?: string; issue?: string; year?: string; headline: string; chip?: string;
  photo?: { src: string; alt: string }; priority?: boolean; className?: string;
}) {
  return (
    <div className={`mz-cover mz-${style.id} ${className}`} role="img" aria-label={`${style.name} magazine cover: ${headline}`}>
      <div className="mz-band" aria-hidden><span className="mz-seal">DPS</span><span className="mz-mast">{masthead}</span></div>
      <div className="mz-issue" aria-hidden><span>{issue}</span><span>{year}</span></div>
      <div className="mz-art" aria-hidden>
        {photo ? <Image src={photo.src} alt="" fill sizes="(min-width:1024px) 22rem, 60vw" priority={priority} className="mz-art-img" />
          : <><span className="mz-orb" /><span className="mz-orb2" /></>}
      </div>
      {chip ? <span className="mz-chip" aria-hidden>{chip}</span> : null}
      <p className="mz-head" aria-hidden>{headline}</p>
      <div className="mz-lines" aria-hidden><i /><i /><i /></div>
      <span className="mz-foot" aria-hidden />
    </div>
  );
}
