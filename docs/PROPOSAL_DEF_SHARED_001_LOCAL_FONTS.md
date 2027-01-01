# Proposal: Resolve `DEF-SHARED-001` (Offline-Safe Local Fonts in `app/layout.tsx`)

**Status:** Isolated Proposal (No shared `app/layout.tsx` modified)  
**Defect Reference:** `DEF-SHARED-001`  
**Owner:** Shared Platform / Frontend Architecture (requires approval before modifying `app/layout.tsx`)  
**Date:** 2026-12-24

---

## 1. Problem Statement

`app/layout.tsx` already bundles 7 primary fonts locally via `next/font/local` (`Inter`, `Poppins`, `Manrope`, `Cormorant`, `NotoSerifDevanagari`, `NotoSansDevanagari`, `Fraunces`), but line 4 still imports 6 optional school-website theme fonts from `next/font/google`:

- `Baloo_2` (`--font-baloo`, subsets `latin`, `devanagari`)
- `DM_Serif_Display` (`--font-dmserif`, weight `400`)
- `Montserrat` (`--font-montserrat`)
- `Outfit` (`--font-outfit`)
- `Plus_Jakarta_Sans` (`--font-jakarta`)
- `Space_Grotesk` (`--font-space`)

Because `next/font/google` fetches font manifests and WOFF2 assets from `fonts.googleapis.com` at build time, `next build` fails deterministically in air-gapped, sandboxed, or restricted CI environments without external internet egress.

---

## 2. Exact Files Impacted

1. **`app/layout.tsx`** (lines 4, 44–50, 64) — replace the 6 `next/font/google` imports with either bundled `localFont(...)` declarations pointing to `app/fonts/*.woff2` or CSS custom-property fallback mappings.
2. **`app/globals.css`** (and/or **`lib/site/design.ts`**) — verify fallback stacks for `--font-outfit`, `--font-jakarta`, `--font-space`, `--font-dmserif`, `--font-montserrat`, and `--font-baloo`.
3. **`app/fonts/`** (if Option A is approved) — add verified OFL-licensed variable `.woff2` files for the 6 optional families.

---

## 3. Recommended Resolution Options

### Option A — Self-Host All 6 Optional Fonts via `next/font/local` (Zero Visual Regression)
- Vendor OFL-licensed `.woff2` variable subsets under `app/fonts/`:
  - `Outfit-Variable.woff2`
  - `PlusJakartaSans-Variable.woff2`
  - `SpaceGrotesk-Variable.woff2`
  - `DMSerifDisplay-400.woff2`
  - `Montserrat-Variable.woff2`
  - `Baloo2-Variable.woff2`
- Replace lines 4 and 45–50 in `app/layout.tsx` with `localFont({ src: "./fonts/...", variable: "--font-...", display: "swap", preload: false })`.
- Preserves exact CSS variable names (`--font-outfit`, `--font-jakarta`, `--font-space`, `--font-dmserif`, `--font-montserrat`, `--font-baloo`) and keeps `preload: false` so unused themes incur zero initial transfer cost.

### Option B — Map Optional Theme Variables to Existing Local Fonts (Zero Asset Footprint)
- Remove line 4 and lines 45–50 in `app/layout.tsx`.
- Define fallback CSS variables in `app/globals.css` pointing to already-bundled local fonts:
  - `--font-outfit: var(--font-manrope);`
  - `--font-jakarta: var(--font-inter);`
  - `--font-space: var(--font-manrope);`
  - `--font-dmserif: var(--font-fraunces);`
  - `--font-montserrat: var(--font-poppins);`
  - `--font-baloo: var(--font-devanagari-sans);`
- Immediately unblocks offline `next build` with zero new binary assets in Git, at the trade-off of slightly different optional school-site theme typography.

---

## 4. Verification & Visual Regression Plan

1. Run `next build` with outbound network disabled (`--offline` / blocked DNS) and verify exit code `0`.
2. Run `tsc --noEmit` and `eslint --max-warnings 0`.
3. Capture desktop/mobile visual screenshots across M01 public school-website themes (`lib/site/design.ts`) and verify Hindi/Devanagari rendering (`--font-baloo` / `--font-devanagari-sans`) and zero CSP font-src violations (`font-src 'self'`).
