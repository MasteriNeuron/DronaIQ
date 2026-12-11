import type { ReactNode } from "react";
import type { RenderableBlock } from "@/lib/site/blocks";
import { AcademicsBlock } from "./blocks/AcademicsBlock";
import { AdmissionsBlock } from "./blocks/AdmissionsBlock";
import { DisclosureTeaser } from "./blocks/DisclosureBlock";
import { FacultyBlock } from "./blocks/FacultyBlock";
import { FooterBlock } from "./blocks/FooterBlock";
import { GalleryBlock } from "./blocks/GalleryBlock";
import { HeaderBlock } from "./blocks/HeaderBlock";
import { HeroBlock } from "./blocks/HeroBlock";
import { NoticeBoardBlock } from "./blocks/NoticeBoardBlock";
import { PrincipalBlock } from "./blocks/PrincipalBlock";
import { Reveal } from "@/components/marketing/Reveal";
import type { BlockEnv } from "./types";
import { FacilitiesSection, NumbersStrip, WhySection, whyItems } from "./sections/Sections";
import { tr, type BlockContent } from "@/lib/site/blocks";

/** Renders already entitlement-filtered blocks (see selectRenderableBlocks). Unknown types render nothing. */
export function BlockRenderer({ blocks, env }: { blocks: RenderableBlock[]; env: BlockEnv }) {
  const s = env.sections ?? {};
  const find = <T extends RenderableBlock["type"]>(t: T) => blocks.find((b) => b.type === t)?.content as BlockContent<T> | undefined;
  // The numbers strip and "why choose us" follow the hero; facilities come before the gallery. Only when chosen.
  const afterHero = (hero: BlockContent<"hero">) => <>
    {s.nums ? <NumbersStrip stats={hero.stats} design={s.nums} lang={env.lang} school={env.tenantName} /> : null}
    {s.why ? <WhySection items={whyItems(find("academics"), hero, env.lang)} design={s.why} lang={env.lang} school={env.tenantName} /> : null}
  </>;
  return (
    <>
      {blocks.map((b): ReactNode => {
        // data-block lets each layout (public/site-layouts/*.css) restyle a block without touching its markup.
        const wrap = (n: ReactNode) => (b.type === "header" || b.type === "footer" || b.type === "hero" ? n : <Reveal key={b.id}><div data-block={b.type}>{n}</div></Reveal>);
        // Casts are safe: selectRenderableBlocks has already parsed content with the matching schema.
        const c = b.content as never;
        switch (b.type) {
          case "header": return <HeaderBlock key={b.id} c={c} env={env} />;
          case "hero": {
            const hero = <div key={b.id} data-block="hero"><HeroBlock c={c} variant={b.variant} env={env} /></div>;
            return s.nums || s.why ? <div key={b.id}>{hero}{afterHero(c)}</div> : hero;
          }
          case "principal_desk": return wrap(<PrincipalBlock c={c} env={env} />);
          case "academics": return wrap(<AcademicsBlock c={c} env={env} />);
          case "notice_board": return wrap(<NoticeBoardBlock c={c} env={env} />);
          case "cbse_disclosure": return wrap(<DisclosureTeaser c={c} env={env} />);
          case "admissions": return wrap(<AdmissionsBlock c={c} env={env} />);
          case "faculty": return wrap(<FacultyBlock c={c} env={env} />);
          case "gallery": { const g = c as BlockContent<"gallery">; if (!s.fac) return wrap(<GalleryBlock c={c} env={env} />); return <div key={b.id}>{s.fac ? <FacilitiesSection items={g.facilities.map((f) => ({ label: tr(f.label, env.lang), summary: tr(f.summary, env.lang) }))} design={s.fac} lang={env.lang} /> : null}{wrap(<GalleryBlock c={c} env={env} />)}</div>; }
          case "footer": return <FooterBlock key={b.id} c={c} env={env} />;
          default: return null;
        }
      })}
    </>
  );
}
