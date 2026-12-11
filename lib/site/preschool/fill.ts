/**
 * Fills a pre-school design's slots. Templates are DronaIQ's own markup (generated from the design kit); every value put
 * into them is the school's content, escaped here, so no school content can add markup.
 *
 *   {{key}}                         the value, HTML-escaped (also inside attributes)
 *   <!--?key--> ... <!--/key-->     kept only when the key has a value; nested blocks use different keys
 */
export type Values = Readonly<Record<string, string | undefined>>;

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };
export const escapeHtml = (s: string): string => s.replace(/[&<>"'`]/g, (c) => ESC[c] as string);

const BLOCK = /<!--\?([\w.-]+)-->([\s\S]*?)<!--\/\1-->/g;

export function fill(template: string, values: Values): string {
  let out = template;
  for (let i = 0; i < 6; i++) {
    const next = out.replace(BLOCK, (_, key: string, inner: string) => (values[key] ? inner : ""));
    if (next === out) break;
    out = next;
  }
  return out.replace(/\{\{([\w.-]+)\}\}/g, (_, key: string) => escapeHtml(values[key] ?? ""));
}

/** A URL that may sit inside CSS url(...): our own paths or https, with no characters that could end the url() or rule. */
export function cssSafeUrl(u: string | undefined): string {
  if (!u) return "";
  if (!/^(\/[\w./-]+|https:\/\/[\w.-]+\/[\w./%-]+)(\?[\w=&.%-]*)?$/.test(u)) return "";
  return u;
}

/** Fill the CSS rules that carry photos; a photo whose URL is not safe in CSS simply drops its rule. */
export function fillCss(css: string, values: Values): string {
  return css
    .split("\n")
    .map((rule) => {
      let bad = false;
      const r = rule.replace(/\{\{(photo\.\d+\.url)\}\}/g, (_, k: string) => {
        const u = cssSafeUrl(values[k]);
        if (!u) bad = true;
        return u;
      });
      return bad ? "" : r;
    })
    .filter(Boolean)
    .join("\n");
}
