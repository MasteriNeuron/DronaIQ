# School website design: rules and lessons

These are the decisions behind the school website templates (`lib/site/design.ts`, `public/site-layouts/`). Read this before changing a layout, a palette or a hero.

## Working rules with the owner

- Run everything locally first, show previews, and push only after the owner says yes. Never merge or deploy without an explicit yes.
- DronaIQ deploys are run by the owner in the `dronaiq_1` account; GateIQ deploys in `gateiq_i1`. Keep the two products separate.
- Keep each portal's colours and logo when redesigning.

## The standard: genuine, clean, premium

The reference is DronaIQ's own sites (and GateIQ, UGC NET, AptitudeXpress, Pariksha): white space, one restrained accent, soft shadows, consistent radii, sentence case.

Never use these; the owner rejected them as cartoon:
- tilted or rotated photos, cards or tiles; polaroid scatter
- hard offset shadows, thick black borders (neo-brutalism)
- shape-morphing blobs, bouncy pop-in, card "deal", blur-in transitions
- spinning rainbow borders, scan lines, sun-ray or clip-art ornaments
- all-caps headlines, rainbow-coloured numbers, gradient-filled headline text
- dark page backgrounds (no dark palettes at all; a test enforces this)

Motion allowed: dissolve, slow zoom (Ken Burns), slow pan, clean wipe, gentle rise. One moving hero per page. Everything respects `prefers-reduced-motion`, and every auto-moving area has a pause switch (WCAG 2.2.2).

## Colour

- 12 layouts x 10 palettes. Each palette is built from 4 seeds (primary, accent, secondary, background) in `buildPalette`.
- Every background is warmed slightly toward `#FFF6E8`: pages should feel warm, healthy and fresh.
- Two pop colours per palette, picked by hue distance with a bias toward saffron and sunshine yellow, away from green. Pops are for icons, small bars, glows and tags. Never for body text or numbers.
- Buttons use `--cta`: the accent only when it carries white text; otherwise the deep primary. Never fill a button with a neon or pastel colour. Header, hero and video buttons always match.
- Ghost buttons, section labels and hero titles use the deep primary.
- Captions over photos sit on a near-solid dark pill (`rgb(15 23 42 / 0.8)`).
- Check: every button and label must reach 4.5:1 (3:1 for large text and icons). `tests/site-design.test.ts` checks the palettes; the local contrast script in the preview kit checks the rendered pages.

## Layouts

| Layout | Hero photos | Motion | Surface |
|---|---|---|---|
| Aurora | full-width wash | slow zoom | frosted glass |
| Heritage | engraved double frame | dissolve | double rules |
| Bloom | soft rounded frame | gentle zoom | soft pastel tints |
| Clarity | clean frame, dotted grid | wipe | flat, hairlines |
| Prestige | full-width wash | slow pan | gold edges |
| Campus | 3-photo mosaic | staggered zoom | solid stats bar |
| Spectrum | clean frame, colour band | upward wipe | crisp rectangles |
| Achiever | diagonal-cut wash | diagonal wipe | bold tinted chips |
| Gurukul | arch window | gentle rise | ornamental, quiet |
| Nova | gradient-edged frame | gentle rise | soft glow |
| Serene | soft arch | gentle fade | neumorphic |
| Bento | bento photo tiles | slow zoom | bento tiles |

## What the Lucknow school market does (studied December 2026)

Sites studied: CMS, Amity Viraj Khand, Millennium, Birla Open Minds, DPS Jankipuram, La Martiniere, Sharp Global, Excellia, Pioneer Montessori (from a list of about 250).

Common: full-screen admission pop-up posters, banner sliders, news tickers, vision/mission/motto, chairperson and principal messages, stage-wise curriculum, event cards, stats bands, video tours, galleries, social links, WhatsApp buttons.

Weak: heavy pages (3.9 MB, 86 to 133 scripts, 285 images), generic WordPress builders, stock copy, all-caps and repeated headings, intrusive pop-ups, no Hindi, CBSE disclosure hard to find.

Our edge: zero client JavaScript for the site, two small stylesheets, CBSE disclosure built in, Hindi, class-filtered notices, validated enquiries, WhatsApp, a quiet admissions pill instead of a pop-up, and a video tour card that loads no player until clicked.

## Previewing locally

Render real blocks with esbuild into static HTML (aliases for `server-only`, `next/link`, `next/image`), link the live compiled CSS plus `public/site-layouts/base.css` and the layout file, then screenshot with Playwright at 1366px and 390px. Check all 120 looks before pushing.

## Add-on: School Magazine & Social Media Studio

- Page: `app/(marketing)/platform/school-magazine-studio/page.tsx` (its own showcase; excluded from the generic module page). Catalog entry with status `addon` in `lib/marketing/catalog.ts`.
- 56 magazine styles from the owner's style workbook live in `lib/magazine/styles.ts`: five colours plus a font pair, grouped by mood. Readable text colours are derived, not hand-picked.
- Covers are drawn in CSS (`components/marketing/MagazineCover.tsx`); colours come from one class per style in `public/magazine/magazine.css` (the site blocks inline styles). Regenerate the stylesheet from the data when styles change; `tests/magazine-styles.test.ts` fails if they drift.
- Marketing pages keep DronaIQ's navy, saffron, ivory and gold. Shared components made for dark heroes (breadcrumbs, `dq-btn-ghost`) need light-background overrides on ivory heroes.
- Copy rules: always say the add-on is priced separately with a written quote; the school owns its social accounts; nothing is published without the principal's approval; only consented photos are used (DPDP). No invented statistics.
