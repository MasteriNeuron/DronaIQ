/**
 * Ready-made starting points. A template is only data: a definition the same fixed interpreter runs, with roles instead of named
 * people so it works in any school. Nothing here is installed on its own; an administrator copies one into a draft, changes it,
 * and it still goes through change approval before it runs. Triggers use events that modules really emit today.
 */
export interface WorkflowTemplate { key: string; name: string; description: string; kind: "workflow" | "rule"; module: string; spec: Record<string, unknown> }

const notifyRole = (role: string, title: string, next: string | null = null) => ({ type: "action", action: "notify.in_app", params: { role, title }, next });

export const TEMPLATES: readonly WorkflowTemplate[] = [
  {
    key: "staff_onboarding_tasks", name: "Staff onboarding checklist", kind: "workflow", module: "M2",
    description: "When a staff member is created, the office gets a task to prepare their access, ID card and desk, due in two days.",
    spec: { trigger: { type: "event", event_type: "staff.created" }, start: "t", steps: {
      t: { type: "task", title: "Onboard new staff member", assignee: { role: "admin_staff" }, due_minutes: 2880, next: "n" },
      n: notifyRole("principal", "Staff onboarding finished"),
    } },
  },
  {
    key: "student_enrolled_kit", name: "New student welcome kit", kind: "workflow", module: "M2",
    description: "When a student is enrolled, the office gets a task to issue the ID card and welcome kit.",
    spec: { trigger: { type: "event", event_type: "student.enrolled" }, start: "t", steps: { t: { type: "task", title: "Issue ID card and welcome kit", assignee: { role: "admin_staff" }, due_minutes: 4320, next: null } } },
  },
  {
    key: "large_payment_review", name: "Large fee payment review", kind: "rule", module: "M11",
    description: "A fee payment of INR 1,00,000 or more tells the accountant and the principal so it is reconciled the same day.",
    spec: { trigger: { type: "event", event_type: "fee.payment.received", filter: { op: "gte", path: "trigger.payload.amount", value: 100000 } }, start: "a", steps: {
      a: notifyRole("accountant", "Large fee payment received: please reconcile", "p"),
      p: notifyRole("principal", "Large fee payment received"),
    } },
  },
  {
    key: "document_expiring_followup", name: "Expiring document follow-up", kind: "workflow", module: "M16",
    description: "When a document is about to expire, the office gets a task to renew it, and the principal is told if it is not done in time.",
    spec: { trigger: { type: "event", event_type: "document.expiring" }, start: "t", steps: { t: { type: "task", title: "Renew expiring document", assignee: { role: "admin_staff" }, due_minutes: 7200, next: null } } },
  },
  {
    key: "expense_two_level_approval", name: "Expense approval (accountant, then principal)", kind: "workflow", module: "M17",
    description: "Started by hand with an amount and a purpose. The accountant checks it, then a principal approves it. Neither can be the person who started it.",
    spec: { trigger: { type: "manual" }, start: "a", steps: {
      a: { type: "approval", title: "Expense: {{trigger.payload.purpose}}", subject: { amount: "{{trigger.payload.amount}}", purpose: "{{trigger.payload.purpose}}" },
        chain: [{ approvers: { roles: ["accountant"] }, mode: "any", due_minutes: 1440 }, { approvers: { roles: ["principal"] }, mode: "any", due_minutes: 2880 }], on_approved: "ok", on_rejected: "no" },
      ok: notifyRole("accountant", "Expense approved: release payment", null),
      no: notifyRole("accountant", "Expense rejected", null),
    } },
  },
  {
    key: "breach_response_task", name: "Personal data breach response", kind: "workflow", module: "M25",
    description: "When a data breach is opened, a principal is told at once and an urgent task starts the response.",
    spec: { trigger: { type: "event", event_type: "dpdp.breach.opened" }, start: "n", steps: {
      n: notifyRole("principal", "A personal data breach was opened", "t"),
      t: { type: "task", title: "Contain and assess the data breach", assignee: { role: "principal" }, due_minutes: 240, next: null },
    } },
  },
  {
    key: "daily_office_checklist", name: "Daily office checklist", kind: "workflow", module: "M2",
    description: "Every morning at 08:00 India time the office gets a checklist task.",
    spec: { trigger: { type: "schedule", kind: "daily", at: "08:00" }, start: "t", steps: { t: { type: "task", title: "Morning office checklist", assignee: { role: "admin_staff" }, due_minutes: 240, next: null } } },
  },
];
