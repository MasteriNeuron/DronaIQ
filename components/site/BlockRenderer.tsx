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
import { MissionVision, AchievementsBoard } from "./sections/Showcase";
import type { BlockEnv } from "./types";
import { FacilitiesSection, NumbersStrip, WhySection, whyItems } from "./sections/Sections";
import { AdmissionsBento, ClubsBento, EventsBento } from "./sections/Bento";
import { AccreditationsStudio, NewsStudio } from "./sections/Studio";
import { FaqStudio, TourStudio } from "./sections/StudioClient";
import { AcademicsStudio, AdmissionsFormStudio, FacultyStudio, GalleryStudio, NoticeStudio, PrincipalStudio } from "./sections/Studio2";
import { EnquiryForm } from "./blocks/EnquiryForm";
import { siteImageUrl } from "@/lib/site/mediaUrl";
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
  const headerContent = env.headerContent;
  const tour = (g: BlockContent<"gallery">) => {
    if (!s.tour) return null;
    const stops = g.photos.flatMap((p) => { const src = siteImageUrl(env.tenantId, p.key); return src ? [{ src, name: (p.caption ? tr(p.caption, env.lang) : "") || p.alt, text: p.alt }] : []; }).slice(0, 10);
    return stops.length >= 2 ? <TourStudio stops={stops} design={s.tour} hi={env.lang === "hi"} /> : null;
  };
  return (
    <>
      {blocks.map((b): ReactNode => {
        // data-block lets each layout (public/site-layouts/*.css) restyle a block without touching its markup.
        const wrap = (n: ReactNode) => (b.type === "header" || b.type === "footer" || b.type === "hero" ? n : <Reveal key={b.id} early><div data-block={b.type}>{n}</div></Reveal>);
        // Casts are safe: selectRenderableBlocks has already parsed content with the matching schema.
        const c = b.content as never;
        switch (b.type) {
          case "header": return <HeaderBlock key={b.id} c={c} env={env} />;
          case "hero": {
            const hero = <div key={b.id} data-block="hero"><HeroBlock c={c} variant={b.variant} env={env} /></div>;
            return s.nums || s.why ? <div key={b.id}>{hero}{afterHero(c)}</div> : hero;
          }
          case "principal_desk": {
            // with the mission and vision section, the desk leaves out its own vision and mission boxes
            const p = c as BlockContent<"principal_desk">, d = s.mv ? { ...p, vision: undefined, mission: undefined } : p;
            const desk = wrap(s.desk ? <PrincipalStudio c={d} design={s.desk} env={env} /> : <PrincipalBlock c={d} env={env} />);
            return s.mv ? <div key={b.id}>{desk}<Reveal early><MissionVision c={p} design={s.mv} env={env} /></Reveal></div> : desk;
          }
          case "academics": { const acad = s.acad ? <AcademicsStudio c={c} design={s.acad} env={env} /> : <AcademicsBlock c={c} env={env} />;
            return s.clubs ? <div key={b.id}>{wrap(acad)}<ClubsBento c={c} design={s.clubs} env={env} /></div> : wrap(acad); }
          case "notice_board": { const board = s.achv ? <AchievementsBoard notices={c} faculty={find("faculty")} design={s.achv} env={env} />
              : s.notice ? <NoticeStudio c={c} design={s.notice} env={env} /> : <NoticeBoardBlock c={c} env={env} />;
            return s.events || s.news ? <div key={b.id}>{wrap(board)}
            {s.events ? <EventsBento c={c} design={s.events} env={env} /> : null}
            {s.news ? <NewsStudio notices={c} faculty={find("faculty")} design={s.news} env={env} /> : null}</div> : wrap(board); }
          case "cbse_disclosure": return wrap(<DisclosureTeaser c={c} env={env} />);
          case "admissions": {
            const a = c as BlockContent<"admissions">;
            const faq = s.faq && a.faq.length >= 2 ? <FaqStudio items={a.faq.map((f) => ({ q: tr(f.q, env.lang), a: tr(f.a, env.lang) }))} design={s.faq} title={env.lang === "hi" ? "अभिभावक अक्सर पूछते हैं" : "Questions parents ask"} hi={env.lang === "hi"} /> : null;
            const bento = s.adm ? <AdmissionsBento c={a} header={headerContent} design={s.adm} env={env} /> : null;
            const form = s.admf ? <AdmissionsFormStudio c={a} design={s.admf} env={env} /> : null;
            if (!bento && !faq && !form) return wrap(<AdmissionsBlock c={c} env={env} />);
            // with the admissions bento, the enquiry form follows it (unless the contact section or the admissions form design carries it)
            return <div key={b.id}>{bento}{form ? wrap(form) : bento ? null : wrap(<AdmissionsBlock c={c} env={env} />)}
              {bento && !s.contact && !form ? <section id="enquire" className="mx-auto max-w-xl px-4 pb-14"><EnquiryForm env={env} classes={a.classesOpen} /></section> : null}{faq}</div>;
          }
          case "faculty": {
            // the achievements board shows the toppers, so the faculty section leaves them out
            const f = s.achv ? { ...(c as BlockContent<"faculty">), toppers: [] } : (c as BlockContent<"faculty">);
            const fac = s.facu ? <FacultyStudio c={f} design={s.facu} env={env} /> : <FacultyBlock c={f} env={env} />;
            return s.accr ? <div key={b.id}>{wrap(fac)}<AccreditationsStudio faculty={c} hero={find("hero")} design={s.accr} env={env} /></div> : wrap(fac); }
          case "gallery": {
            const g = c as BlockContent<"gallery">;
            // a chosen gallery design draws the photos; the block then keeps only the video link and the facilities
            const gal = s.gal ? <><GalleryStudio c={g} design={s.gal} env={env} /><GalleryBlock c={g} env={env} withoutPhotos /></> : <GalleryBlock c={g} env={env} />;
            if (!s.fac) return s.tour ? <div key={b.id}>{wrap(gal)}{tour(g)}</div> : wrap(gal);
            return <div key={b.id}><FacilitiesSection items={g.facilities.map((f) => ({ label: tr(f.label, env.lang), summary: tr(f.summary, env.lang) }))} design={s.fac} lang={env.lang} />{wrap(gal)}{tour(g)}</div>;
          }
          case "footer": return <FooterBlock key={b.id} c={c} env={env} />;
          default: return null;
        }
      })}
    </>
  );
}
