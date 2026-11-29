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

/** Renders already entitlement-filtered blocks (see selectRenderableBlocks). Unknown types render nothing. */
export function BlockRenderer({ blocks, env }: { blocks: RenderableBlock[]; env: BlockEnv }) {
  return (
    <>
      {blocks.map((b): ReactNode => {
        const wrap = (n: ReactNode) => (b.type === "header" || b.type === "footer" || b.type === "hero" ? n : <Reveal key={b.id}>{n}</Reveal>);
        // Casts are safe: selectRenderableBlocks has already parsed content with the matching schema.
        const c = b.content as never;
        switch (b.type) {
          case "header": return <HeaderBlock key={b.id} c={c} env={env} />;
          case "hero": return <HeroBlock key={b.id} c={c} variant={b.variant} env={env} />;
          case "principal_desk": return wrap(<PrincipalBlock c={c} env={env} />);
          case "academics": return wrap(<AcademicsBlock c={c} env={env} />);
          case "notice_board": return wrap(<NoticeBoardBlock c={c} env={env} />);
          case "cbse_disclosure": return wrap(<DisclosureTeaser c={c} env={env} />);
          case "admissions": return wrap(<AdmissionsBlock c={c} env={env} />);
          case "faculty": return wrap(<FacultyBlock c={c} env={env} />);
          case "gallery": return wrap(<GalleryBlock c={c} env={env} />);
          case "footer": return <FooterBlock key={b.id} c={c} env={env} />;
          default: return null;
        }
      })}
    </>
  );
}
