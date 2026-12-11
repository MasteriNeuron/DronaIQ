import { headers } from "next/headers";
import { LOADERS } from "@/lib/site/preschool/templates/registry";
import { fill, fillCss, type Values } from "@/lib/site/preschool/fill";
import type { PreschoolDesign } from "@/lib/site/preschool/catalog";
import { PreschoolEnhance } from "./PreschoolEnhance";

/** Bump when public/preschool/*.css changes, so browsers fetch the new files. */
export const PRESCHOOL_CSS_VERSION = "1";

/**
 * A pre-school's whole home page in one of the 79 designs. The design's markup is DronaIQ's own (generated from the design
 * kit); every value placed in it is escaped by fill(). Photo backgrounds go in a nonce'd style element because the
 * Content-Security-Policy blocks inline style attributes.
 */
export async function PreschoolPage({ design, values, enquirySlug, demo, extraCss = "" }: { design: PreschoolDesign; values: Values; enquirySlug: string | null; demo: boolean; extraCss?: string }) {
  const load = LOADERS[design.id];
  if (!load) return null;
  const tpl = await load();
  const html = fill(tpl.html, values);
  const css = fillCss(tpl.dynamicCss, values) + extraCss;
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const v = PRESCHOOL_CSS_VERSION;
  return (
    <>
      <link rel="stylesheet" href={`/preschool/${design.shared}.css?v=${v}`} precedence="default" />
      <link rel="stylesheet" href={`/preschool/${design.id}.css?v=${v}`} precedence="default" />
      {css ? <style nonce={nonce} dangerouslySetInnerHTML={{ __html: css }} /> : null}
      <div className="pz-page" data-design={design.id} dangerouslySetInnerHTML={{ __html: html }} />
      <PreschoolEnhance slug={enquirySlug} demo={demo} />
    </>
  );
}
