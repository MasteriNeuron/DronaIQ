# Add-ons, entitlements, plans, sign-up

## Plugins (`lib/plugins`)

- `keys.ts`: the 16 sellable plugin keys: `website_core`, `cbse_disclosure`, `dpdp_vault`, `fee_recovery`,
  `whatsapp_hub`, `principal_pulse`, `admission_crm`, `attendance_adms`, `tally_connector`, `transport_compliance`,
  `parent_ai`, `school_erp`, `ai_suite`, `ops_intelligence`, `finance_intelligence`, `academic_intelligence`.
- `registry.ts`: about 30 `core.*` modules (rbac, academics, sis, attendance, exams, accounting, hr, chatbot …) with
  their dependencies, plus the add-on manifests. `assertPluginEnabled` checks a plugin at call time.
- Per school, `tenant_entitlements` rows (plugin key, enabled, expiry) are the truth. In code: `ctx.isActive("<key>")`
  (`lib/entitlements`). A switched-off or expired row counts as inactive.
- Parent AI (`parent_ai`) switches Aira on for a school's website and portals.

## Plans (`lib/plans/catalog.ts`, the single source of truth)

Website + Admissions (₹6,999/yr), Foundation, Growth, Scholar Pro, Enterprise (quoted), plus extras (launch fee,
overflow packs, domain, WhatsApp wallet, SMS, white-label app). The pricing page, FAQ and Eklavya read prices from this
file; HQ applies a plan with it. `tenants.plan` holds the school's plan; a `trial` status counts as premium for looks.
Premium website looks: `lib/site/premium.ts` (see `websites.md`).

## Sign-up and provisioning

- `app/onboarding` + `components/onboarding/OnboardingWizard.tsx`: school details, "Type of school" (school or
  pre-school), design pickers (a design used by another school in the same district cannot be picked:
  `lib/onboarding/designs.ts`), summary.
- `lib/onboarding/input.ts` validates and builds `brand_config` (`schoolKind`, `design`).
- `lib/provisioning/provision.ts` creates the tenant, pages, starter blocks (`flagship.ts`; pre-schools get Playgroup,
  Nursery, LKG, UKG), entitlements. `lib/provisioning/demo.ts` builds the demo school.
- Classes in the ERP are free-form names the school creates; nothing assumes Class I to XII.
