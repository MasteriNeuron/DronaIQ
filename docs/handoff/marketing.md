# Marketing site, Eklavya, SEO

- Pages: `app/(marketing)` (home, pricing, platform, solutions, websites gallery, resources, support, legal …),
  shared pieces in `components/marketing`, copy and data in `lib/marketing`.
- Colours: navy, saffron, ivory and gold. Do not change them.
- Honesty: no invented reviews, quotes, logos or statistics; counts must come from real data. Do not name
  infrastructure vendors (hosting, database, storage, AI provider) on public pages.
- Prices come from `lib/plans/catalog.ts` only.
- The website designs gallery (`components/marketing/DesignGallery.tsx`) links to the pre-school gallery
  (`/demo/preschool`).
- Eklavya, the public guide (`lib/eklavya`, `components/eklavya`): answers from DronaIQ's own facts; uses the AI model
  only when `DEEPSEEK_API_KEY` is set (`lib/eklavya/model.ts`). No OTP or Google sign-in, strict validation of every
  input. FAQ in `lib/eklavya/faq.ts`.
- SEO: `lib/seo`, `app/sitemap.ts`, `app/robots.ts`; strategy in `docs/SEO_STRATEGY_AND_OPERATIONS.md`. Portal, admin
  and HQ paths are `noindex` (`proxy.ts`). Each school site has its own sitemap and robots.
