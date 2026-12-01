/** A link is current when it is this page (a link with #section never is: it scrolls within a page). The home of a workspace matches only itself. */
export function isCurrentHref(pathname: string, href: string, home: string): boolean {
  if (href.includes("#")) return false;
  if (href === home) return pathname === home;
  return pathname === href || pathname.startsWith(`${href}/`);
}
