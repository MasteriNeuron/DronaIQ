# School and pre-school websites

Every school gets a public website at `dronaiq.in/s/<slug>` (rewritten to `app/sites/[tenantSlug]`), or on its own
domain (`proxy.ts` maps the host to the tenant). Pages are built from **blocks** stored in the database and drawn in one
of many looks.

## How a page is made

- `lib/site/load.ts` (`loadSite`) resolves the tenant, its published page and blocks (through the one-minute cache in
  `lib/site/repository.ts` and `memo.ts`), the look (layout, palette, hero design, pre-school design) and the plugins.
- `components/site/SiteFrame.tsx` draws the frame: layout CSS, the school's colours in a `<style nonce>`, header and
  footer blocks, Aira, the round WhatsApp and call buttons (desktop), the phone action bar, JSON-LD.
- `components/site/BlockRenderer.tsx` draws each block. Block types and their content schemas (zod) are in
  `lib/site/blocks.ts`: `header`, `hero`, `principal_desk`, `academics`, `notice_board`, `cbse_disclosure`,
  `admissions`, `faculty`, `gallery`, `footer`. `site_blocks.block_type` has a database check constraint: a new block
  type needs a migration. New optional fields inside a block need none (content is jsonb).
- Pre-schools (`brand_config.schoolKind = "preschool"`) get a different home page: see "Pre-school sites" below.
  Their other pages still use `SiteFrame`.

## Looks

| Piece | Source | CSS |
|---|---|---|
| 12 layouts × 147 palettes | `lib/site/design.ts` (`LAYOUTS`, `ALL_PALETTE_SEEDS`, `designStyle`) | `public/site-layouts/base.css` + `<layout>.css` |
| 33 hero designs | `lib/site/heroes/catalog.ts`, `components/site/HeroDesign.tsx`, `HeroSlider.tsx` | `public/site-heroes/base.css` + `<design>.css` |
| 79 pre-school designs | `lib/site/preschool/` | `public/preschool/` |

- Saved choice: `brand_config.design` = `{ layout, palette, hero, preschool }`.
- Premium looks (`lib/site/premium.ts`): premium palettes and hero designs need Foundation or above, or a trial. The
  Website + Admissions plan keeps the 12 layouts, the base palettes, and 3 showcase hero designs and 3 showcase
  palettes. `allowedLooks` drops a premium choice the plan does not include.
- **Bump the CSS version constants** (`LAYOUT_CSS_VERSION`, `HERO_CSS_VERSION` in `SiteFrame.tsx`,
  `PRESCHOOL_CSS_VERSION`, `PRESCHOOL_CHROME_CSS_VERSION`) whenever you change those CSS files, or browsers keep the
  old ones.
- Layout CSS must not reach into the new hero: layout rules on the hero are scoped `[data-block="hero"]:not(:has(.hd))`.

## Theme picker (demo and sandbox schools)

`components/site/SitePreview.tsx`, shown when `brand_config.allowThemePreview` is true (the demo school). Palette
swatches switch colours in place; layout links are **plain `<a>` links** (full page load) because the colours sit in a
nonce'd `<style>` and a client-side navigation would bring a nonce the page rejects (test:
`tests/site-nonce-navigation.test.ts`). Query parameters a demo or sandbox school may use: `layout`, `palette`, `hero`,
`design` (pre-school).

## Pre-school sites (79 designs)

- Source designs: the owner's kit (19 themed designs, `e-<name>`, and 60 classic ones, `k-01`…`k-60`), converted by
  `scripts/preschool/convert.py` into `lib/site/preschool/templates/<id>.ts` (HTML with `{{slot}}`s and
  `<!--?key-->…<!--/key-->` conditionals) and `public/preschool/<id>.css`. Re-run the converter rather than editing
  the generated files. `scripts/preschool/colours.py` writes each design's main colour to `colours.ts`.
- `catalog.ts` (designs, showcase, `allowedPreschoolDesign`), `content.ts` (school blocks → template values; sections
  the school has not filled in are hidden, never shown with sample text), `fill.ts` (escaping, safe CSS URLs).
- `components/site/preschool/`: `PreschoolSite` (home page), `PreschoolPage` (template + nonce'd photo CSS),
  `PreschoolChrome` (call, WhatsApp, apply, portal login, round buttons; Aira), `PreschoolEnhance` (enquiry form posts
  to `/api/public/<slug>/enquiry`; sends the class name alone, max 20 characters).
- Premium rule: 3 designs on every plan (Balloon Parade, Space Explorers, Meadow Arch), the rest need Foundation or
  above or a trial.
- Gallery: `/demo/preschool`, full page with `?design=<id>`.
- Sign-up: the "Type of school" choice and `components/onboarding/PreschoolPicker.tsx`; a design used by another
  pre-school in the same district cannot be picked.

## Demo

`/demo` serves the `demo-cbse` school (only tenants with `brand_config.demo`). Content lives in the production database;
change it only with the owner's yes.

## Not built yet

- An admin page where a school picks its layout, palette, hero or pre-school design and edits its website content.
  Today these are set in `brand_config` and `site_blocks` directly (the owner said the admin console waits).
- Editors for the pre-school-only fields (`academics.why`, `day`, `activities`, `admissions.faq`, `footer.contact.hours`,
  `principal_desk.heading`): until then those sections stay hidden for real schools.

## Checking your work

The app cannot always run in a Claude workspace. What worked: bundle the real components with esbuild, render them to
HTML with `react-dom/server`, compile Tailwind with its JavaScript core (`tailwindcss/dist/lib.mjs` `compile`) and
screenshot with Playwright at 1440 and 390 wide, with a CSP meta tag that blocks inline styles.
