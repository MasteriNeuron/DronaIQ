# Role portals and the school admin console

## Portals (`app/portal/<role>`)

| Portal | Who | Notes |
|---|---|---|
| `principal` | Principal / school leadership | Command Centre plus `aira` (Aira admin), `knowledge` (AI knowledge base), `operations`, `transport`, `comms`, `ai` (AI workspace), `billing` (plan and billing). Menu: `components/portal-nav/principalNav.tsx` |
| `teacher` | Teachers | Today's schedule, sections, homework, parent messages, notices |
| `parent` | Parents | Child switcher, attendance and fees, homework and exams, circulars, payments, transport, preferences |
| `student` | Students | Dashboard |
| `driver`, `gate`, `desk`, `cards`, `alumni`, `print` | Bus drivers, gate staff, front desk, ID/admit cards, alumni, print views | See `docs/CARDS_AND_GATE.md` |

- Shell and navigation: `components/portal/PortalShell.tsx`, `components/portal-nav/`. On phones a dock carries the main
  actions; its "School AI" button opens Aira (`window` event `school-ai:open`).
- Portal data calls go to `app/api/v1/...` through `lib/portal/api.ts` (`portalFetchJson`).
- Aira runs in the portals too (mounted in `app/portal/layout.tsx`, scope "portal"). The old `SchoolChatbotCompanion`
  is no longer mounted; its files remain.

## School admin console (`app/admin/(console)`, served at `/dashboard`)

Sections: overview, `people`, `admissions`, `fees`, `compliance`, `integrations`, `billing`, `website` (opens the live
site). The menu comes from `navFor(role)`; an item locks when its plugin is not active. **Do not change this interface
unless the owner asks** (they plan to redo it). There is no website-content editor yet.

## Platform HQ (`app/hq`)

DronaIQ's own staff: schools, billing, support. Plans are applied to schools from here.

## API rules (`app/api/v1`)

Every handler goes through `tenantRoute` with a declared permission and a registered plugin; the tenant is never taken
from the request body; public routes are rate limited. `tests/security/api-v1-guard.test.ts` enforces this: a new
route that skips the wrapper fails CI.
