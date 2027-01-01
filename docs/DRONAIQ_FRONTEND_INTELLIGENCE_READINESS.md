# DronaIQ — Frontend Intelligence Fabric Readiness Report

- **Assurance Branch:** `feat/frontend-assurance-program-neon`
- **Last Updated:** 2026-12-24
- **Architecture Rule:** DronaIQ integrates ONE shared **DronaIQ Intelligence Fabric** (owned by Claude Code) — never 38 disconnected chatbots, never fake AI recommendations, never hardcoded insights.

## 1. Shared Frontend Intelligence Integration Architecture
When Claude Code publishes the backend Intelligence Fabric API contracts, all eligible modules will consume a single shared client slot (`IntelligenceDrawer` / `IntelligenceContextProvider`) rather than per-module chat widgets:

| Capability | Required Frontend Contract (Pending Claude Code Backend) | Frontend UX & Safety Requirement |
| --- | --- | --- |
| **Role-Specific Copilot** | `POST /api/v1/intelligence/sessions`, `POST .../messages` scoped by verified M27 role/duties + M28 campus scope | Never pass raw client-side role flags; server derives persona and scope from verified session. |
| **Context-Aware Assistance** | Opaque route/entity reference `{ module, entity_type, entity_id }` (IDs only — never raw PII or sensitive narratives in client prompt payloads) | Client passes only structural context IDs; backend fetches authorised context. |
| **Evidence-Backed Recommendations & Citations** | Structured `{ claim, confidence, uncertainty_note, citations: [{ module, record_id, label, href }] }` | Render clickable verified source chips + explicit confidence/uncertainty badge; never hide uncertainty. |
| **Human-Approved Actions** | Proposed action payload `{ action_id, summary, impact, requires_mfa, expires_at }` → explicit human confirmation → backend execution | Never auto-execute mutations; display exact impact and require human confirmation (plus MFA where required). |
| **Feedback & Correction** | `POST /api/v1/intelligence/feedback` (`helpful | inaccurate | unsafe | out_of_scope`, optional note) | Available on every response card without exposing sensitive record contents. |

## 2. Hard Privacy & Exclusion Boundaries (Non-Negotiable)
| Module | Boundary | Frontend Enforcement Requirement |
| --- | --- | --- |
| **M34 — Safeguarding** | **STRICT EXCLUSION** | Never mount general Intelligence/Copilot drawers on `/admin/safeguarding/**`. Never include safeguarding case narratives, reporter identities, or named-person details in any prompt, context payload, or analytics query. |
| **M22 — Medical & Clinical** | **CLINICAL ISOLATION** | Exclude clinical notes, diagnoses, and counselling narratives from general assistant context; only aggregated non-PII operational counts may surface where explicitly authorised. |
| **M04 — Custody & Protective Holds** | **CUSTODY CONFIDENTIALITY** | Never interpolate court order text, issuer details, or dispute notes into AI prompts or assistant replies. |
| **M27 & M28 — IAM & Campus Scope** | **SERVER-DERIVED SCOPE** | Assistant responses and natural-language analytics must respect `campus_scope_state` and immediate M27 revocation/suspension. |
| **M38 — Helpdesk** | **INTERNAL NOTES ISOLATION** | Requester-facing assistant must never access or summarize `internal` agent notes or restricted attachments. |

## 3. Current Readiness Status Across 38 Modules
- **Existing launcher:** `EklavyaLauncher` is mounted in `app/layout.tsx` (suppressed on school public websites via `x-dq-tenant-slug`).
- **Missing Backend Contracts:** Shared Intelligence Fabric session, citation, natural-language analytics, human-approval, and feedback endpoints are **not yet published** on `integration/dronaiq-platform-hardening-claude` (`4bbab270`).
- **Frontend Readiness Action:** Zero fake AI widgets added. As each Batch 1–5 module is hardened, every page uses clean semantic data structures and explicit server-side permission boundaries so the shared Intelligence Fabric slot can attach cleanly without leaking unauthorised data.

## 4. Phase 8 Hardening Alignment (2026-12-24)
- All 28 Neon-owned module frontends (including newly hardened M01, M02, M05–M07, M10–M15, M23–M24, M26–M33, M34–M38) now enforce server-side `requireAdmin` per route and strict CSP (0 inline `style={`), ensuring no unauthenticated client shell or inline-style bypass can interfere when the shared DronaIQ Intelligence Fabric slot is attached.
- Hard privacy exclusions (M34 Safeguarding, M22 Clinical, M04 Custody, M38 Internal Notes) remain intact with zero fake AI widgets added.
