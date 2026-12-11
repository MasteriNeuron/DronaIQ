import Link from "next/link";
import type { ComponentProps } from "react";

/**
 * The marketing site's link. School pages (/demo, /s/<slug>) carry their colours in a <style> with the request's CSP
 * nonce; a client-side navigation (next/link) into them brings a new nonce that the already-loaded page's policy
 * rejects, so the colours and the palette swatches go blank. Links into school pages are therefore plain links (a full
 * page load); every other link stays a fast client-side link.
 */
const SCHOOL_PAGE = /^\/(demo(?:[/?#]|$)|s\/)/;
export const isSchoolPageHref = (href: string) => SCHOOL_PAGE.test(href);

export default function MLink(props: ComponentProps<typeof Link>) {
  const { href } = props;
  if (typeof href === "string" && isSchoolPageHref(href)) {
    const rest: Record<string, unknown> = { ...props };
    for (const k of ["href", "prefetch", "replace", "scroll", "shallow", "passHref", "legacyBehavior", "locale", "onNavigate"]) delete rest[k];
    return <a href={href} {...(rest as ComponentProps<"a">)} />;
  }
  return <Link {...props} />;
}
