/**
 * Tabs and filters on school websites (academics stages, notice categories and classes, gallery albums) are plain
 * links and GET forms, so they work without scripts and for search engines. With scripts, components/site/SoftSwap.tsx
 * catches them and swaps in only the section that changed, instead of reloading the whole page (which took seconds on
 * slow connections and dropped visitors at the top of the page).
 *
 * Each control is marked data-soft="<key>", the one query value it changes. The new address is the current one with
 * that value changed, so switching one section never undoes another section's choice made earlier without a reload.
 *
 * These helpers are pure so they can be tested without a browser.
 */

/** The section a tab or filter belongs to: the "#id" at the end of its address, when it names a section on this page. */
export function sectionIdOf(href: string): string | null {
  const i = href.indexOf("#");
  if (i < 0) return null;
  const id = href.slice(i + 1);
  return /^[a-z][a-z0-9-]{0,40}$/i.test(id) ? id : null;
}

/** A query key a control may change: short and plain, so a page's markup cannot steer the request elsewhere. */
export function softKey(key: string | null | undefined): string | null {
  return key && /^[a-z][a-z0-9_-]{0,30}$/i.test(key) ? key : null;
}

/** The current address with one value set, or removed when the value is empty or missing ("All"). The hash is dropped. */
export function withParam(current: string, key: string, value: string | null): URL {
  const url = new URL(current);
  url.hash = "";
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  return url;
}
