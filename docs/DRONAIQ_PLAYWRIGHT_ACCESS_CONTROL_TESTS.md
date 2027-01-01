# DronaIQ Playwright Synthetic Identity & Access Control Test Specification

**Branch:** `qa/playwright-authenticated-browser-qa-neon`  
**Spec File:** `e2e/security/access-control.spec.ts`  
**Identity Registry:** `e2e/fixtures/identities.ts`  
**Date:** 2026-12-25  

## 1. Synthetic Identity Catalogue (`@synth.dronaiq.local`)

Provisioned exclusively on local non-production Supabase via `scripts/qa/setup-local-qa.mjs`:

| Identity Key | Synthetic Email | Base Role | Specialist Duty / Scope | Tenant Slug |
| :--- | :--- | :--- | :--- | :--- |
| `principal` | `principal@synth.dronaiq.local` | `principal` | None (must NOT bypass M22/M34 duty gates) | `qa-synth-cbse` |
| `admin_staff` | `admin@synth.dronaiq.local` | `admin_staff` | None (must NOT bypass M22/M34 duty gates) | `qa-synth-cbse` |
| `accountant` | `accountant@synth.dronaiq.local` | `accountant` | Finance & Fees | `qa-synth-cbse` |
| `teacher` | `teacher@synth.dronaiq.local` | `teacher` | Classroom / Attendance / Marks | `qa-synth-cbse` |
| `parent` | `parent@synth.dronaiq.local` | `parent` | Own-child scope only | `qa-synth-cbse` |
| `student` | `student@synth.dronaiq.local` | `student` | Self scope only | `qa-synth-cbse` |
| `trustee` | `trustee@synth.dronaiq.local` | `trustee` | Read-only governance | `qa-synth-cbse` |
| `medical_officer` | `medical@synth.dronaiq.local` | `admin_staff` | `medical_officer` (M22 authorized) | `qa-synth-cbse` |
| `safeguarding_lead` | `safeguarding@synth.dronaiq.local` | `admin_staff` | `safeguarding_lead` (M34 authorized) | `qa-synth-cbse` |
| `sen_coordinator` | `senco@synth.dronaiq.local` | `teacher` | `sen_coordinator` (M34 SEN authorized) | `qa-synth-cbse` |
| `cross_tenant_principal` | `other-principal@synth.dronaiq.local` | `principal` | Isolated tenant for cross-tenant denial | `qa-synth-other` |
| `other_campus_staff` | `north-campus@synth.dronaiq.local` | `admin_staff` | `campus_scoped_north` (cross-campus denial) | `qa-synth-cbse` |

## 2. Sensitive Module Access Matrix (M22 & M34)

> **Security Principle:** Principal and Admin Staff accounts are **never** assumed to have automatic access to sensitive medical (M22) or safeguarding/SEN (M34) records. Access requires an explicit specialist duty grant and must be isolated by tenant and campus.

| Check Layer | Identity Tested | M22 (`/admin/medical`) Expected | M34 (`/admin/safeguarding`) Expected | Automated Spec |
| :--- | :--- | :--- | :--- | :--- |
| 1. Anonymous denial | Unauthenticated | Redirect to `/login` or `401/403/404` | Redirect to `/login` or `401/403/404` | `access-control.spec.ts` |
| 2a. Authenticated unauthorized (Principal) | `principal` (no duty) | Explicit denial (`403/404` or denied notice) | Explicit denial (`403/404` or denied notice) | `access-control.spec.ts` |
| 2b. Authenticated unauthorized (Admin Staff) | `admin_staff` (no duty) | Explicit denial | Explicit denial | `access-control.spec.ts` |
| 2c. Authenticated unauthorized (Teacher / Parent / Student) | `teacher`, `parent`, `student` | Explicit denial | Explicit denial | `access-control.spec.ts` |
| 3. Authorized duty-holder | `medical_officer` (M22), `safeguarding_lead` / `sen_coordinator` (M34) | `200 OK`, synthetic records accessible | `200 OK`, synthetic records accessible | `access-control.spec.ts` |
| 4. Cross-tenant & cross-campus denial | `cross_tenant_principal`, `other_campus_staff` | Zero visibility of `qa-synth-cbse` / Main Campus records | Zero visibility of `qa-synth-cbse` / Main Campus records | `access-control.spec.ts` |
| 5. Audit behavior | `safeguarding_lead` | Access logged where audit table enabled | `/api/v1/safeguarding/audit` returns non-5xx and records access event | `access-control.spec.ts` |
