import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  validateWorkflowSpec,
  formatWorkflowError,
  WorkflowApiError,
  escapeCsvCell,
  formatDurationMinutes,
  formatIstDateTime,
  type WorkflowCatalog,
  type WorkflowSpec,
} from "@/app/admin/(console)/workflows/_lib/api";

const ROOT = process.cwd();

const MOCK_CATALOG: WorkflowCatalog = {
  trigger_types: [
    { type: "event", fields: ["event_type", "filter"] },
    { type: "record_status", fields: ["event_type", "status_field", "to", "filter"] },
    { type: "schedule", fields: ["kind", "every_minutes", "at", "weekday"] },
    { type: "manual", fields: ["roles"] },
  ],
  step_types: ["action", "condition", "approval", "parallel", "task", "wait", "end", "noop", "use"],
  operators: ["eq", "neq", "gt", "gte", "lt", "lte", "in", "contains", "exists", "all", "any", "not"],
  actions: {
    "notify.in_app": { module: "M18", as: "run_as", params: { title: "string!", role: "string", user_id: "uuid", body: "string", url: "string" } },
    "facility.request_decide": { module: "M23", as: "last_approver", params: { id: "uuid!", decision: "string!", note: "string" } },
  },
  approver_roles: ["super_admin", "principal", "trustee", "admin_staff", "accountant", "teacher"],
  known_event_types: ["fee.payment.received", "staff.created"],
  limits: { steps: 60, approval_levels: 5, parallel_branches: 8, max_attempts: 10, wait_minutes: 43200, delegation_days: 90, event_chain_depth: 3 },
};

describe("M29 Workflow Automation & Governance Frontend", () => {
  it("validates valid declarative workflow specs cleanly", () => {
    const validSpec: WorkflowSpec = {
      trigger: { type: "event", event_type: "fee.payment.received" },
      start: "approve_step",
      steps: {
        approve_step: {
          type: "approval",
          title: "Approve large fee receipt",
          chain: [{ approvers: { roles: ["principal"] }, mode: "any", due_minutes: 1440 }],
          on_approved: "notify_done",
          on_rejected: null,
        },
        notify_done: {
          type: "action",
          action: "notify.in_app",
          params: { role: "accountant", title: "Approved" },
          next: null,
        },
      },
    };
    expect(validateWorkflowSpec(validSpec, MOCK_CATALOG)).toEqual([]);
  });

  it("blocks unallowlisted actions, missing required params, dangling step refs, and invalid schedules", () => {
    const badSpec: WorkflowSpec = {
      trigger: { type: "schedule", kind: "daily", at: "99:99" },
      start: "missing_start",
      steps: {
        s1: { type: "action", action: "sql.exec_raw", params: {}, next: "ghost_step" },
        s2: { type: "action", action: "notify.in_app", params: { forbidden_param: "x" }, next: null },
        s3: { type: "parallel", branches: ["only_one"], join: null },
      },
    };
    const issues = validateWorkflowSpec(badSpec, MOCK_CATALOG);
    const messages = issues.map((i) => i.message).join(" | ");
    expect(messages).toContain("HH:MM");
    expect(messages).toContain("Start step must reference an existing step key");
    expect(messages).toContain("not on the backend allowlist");
    expect(messages).toContain('References missing step "ghost_step"');
    expect(messages).toContain('Parameter "forbidden_param" is not allowed');
    expect(messages).toContain('Required parameter "title" is missing');
    expect(messages).toContain("2 to 8 branch steps");
  });

  it("maps M29 maker-checker and authorization 403/409 errors into clear user guidance", () => {
    expect(formatWorkflowError(new WorkflowApiError(403, "forbidden", "self_approval"))).toContain("Maker-checker restriction");
    expect(formatWorkflowError(new WorkflowApiError(403, "forbidden", "not_an_approver"))).toContain("not an assigned approver");
    expect(formatWorkflowError(new WorkflowApiError(403, "forbidden", "not_eligible"))).toContain("eligibility");
    expect(formatWorkflowError(new WorkflowApiError(409, "conflict", "conflict"))).toContain("Conflict");
  });

  it("neutralizes spreadsheet formula prefixes in CSV exports and formats durations/IST timestamps", () => {
    expect(escapeCsvCell("=SUM(A1:A2)")).toBe(`"'=SUM(A1:A2)"`);
    expect(escapeCsvCell("+1234")).toBe(`"'+1234"`);
    expect(escapeCsvCell("normal")).toBe(`"normal"`);
    expect(formatDurationMinutes(45)).toBe("45m");
    expect(formatDurationMinutes(180)).toBe("3.0h");
    expect(formatDurationMinutes(4320)).toBe("3.0d");
    expect(formatIstDateTime("2026-12-23T09:00:00.000Z")).toContain("2026");
  });

  it("contains all 21 M29 frontend screen and foundation files", () => {
    const expectedFiles = [
      "app/admin/(console)/workflows/layout.tsx",
      "app/admin/(console)/workflows/_styles/workflows.css",
      "app/admin/(console)/workflows/_lib/api.ts",
      "app/admin/(console)/workflows/_components/WorkflowUI.tsx",
      "app/admin/(console)/workflows/_components/WorkflowSubNav.tsx",
      "app/admin/(console)/workflows/page.tsx",
      "app/admin/(console)/workflows/WorkflowDashboardConsole.tsx",
      "app/admin/(console)/workflows/builder/page.tsx",
      "app/admin/(console)/workflows/builder/WorkflowBuilderConsole.tsx",
      "app/admin/(console)/workflows/governance/page.tsx",
      "app/admin/(console)/workflows/governance/GovernanceConsole.tsx",
      "app/admin/(console)/workflows/approvals/page.tsx",
      "app/admin/(console)/workflows/approvals/ApprovalsConsole.tsx",
      "app/admin/(console)/workflows/tasks/page.tsx",
      "app/admin/(console)/workflows/tasks/TasksConsole.tsx",
      "app/admin/(console)/workflows/executions/page.tsx",
      "app/admin/(console)/workflows/executions/ExecutionsConsole.tsx",
      "app/admin/(console)/workflows/dead-letters/page.tsx",
      "app/admin/(console)/workflows/dead-letters/DeadLettersConsole.tsx",
      "app/admin/(console)/workflows/reports/page.tsx",
      "app/admin/(console)/workflows/reports/ReportsConsole.tsx",
    ];
    for (const rel of expectedFiles) {
      expect(fs.existsSync(path.join(ROOT, rel)), `Missing file: ${rel}`).toBe(true);
    }
  });

  it("maps 1-to-1 to all 29 actual M29 backend routes and never exposes /api/cron/workflow", () => {
    const apiSource = fs.readFileSync(path.join(ROOT, "app/admin/(console)/workflows/_lib/api.ts"), "utf8");
    expect(apiSource).not.toContain("/api/cron/workflow");

    const expectedRoutes = [
      "app/api/v1/workflow/catalog/route.ts",
      "app/api/v1/workflow/templates/route.ts",
      "app/api/v1/workflow/definitions/route.ts",
      "app/api/v1/workflow/definitions/[id]/route.ts",
      "app/api/v1/workflow/definitions/[id]/status/route.ts",
      "app/api/v1/workflow/definitions/[id]/versions/route.ts",
      "app/api/v1/workflow/versions/[id]/route.ts",
      "app/api/v1/workflow/versions/[id]/submit/route.ts",
      "app/api/v1/workflow/versions/[id]/decision/route.ts",
      "app/api/v1/workflow/components/route.ts",
      "app/api/v1/workflow/components/[id]/route.ts",
      "app/api/v1/workflow/runs/route.ts",
      "app/api/v1/workflow/runs/[id]/route.ts",
      "app/api/v1/workflow/runs/[id]/cancel/route.ts",
      "app/api/v1/workflow/runs/[id]/retry/route.ts",
      "app/api/v1/workflow/runs/[id]/discard/route.ts",
      "app/api/v1/workflow/approvals/route.ts",
      "app/api/v1/workflow/approvals/[id]/decision/route.ts",
      "app/api/v1/workflow/delegations/route.ts",
      "app/api/v1/workflow/delegations/[id]/route.ts",
      "app/api/v1/workflow/tasks/route.ts",
      "app/api/v1/workflow/tasks/[id]/route.ts",
      "app/api/v1/workflow/tasks/[id]/reassign/route.ts",
      "app/api/v1/workflow/sla/route.ts",
      "app/api/v1/workflow/policy/route.ts",
      "app/api/v1/workflow/dashboard/route.ts",
      "app/api/v1/workflow/metrics/route.ts",
      "app/api/v1/workflow/events/route.ts",
      "app/api/v1/workflow/governance-report/route.ts",
    ];
    for (const rel of expectedRoutes) {
      expect(fs.existsSync(path.join(ROOT, rel)), `Backend route missing: ${rel}`).toBe(true);
    }
  });
});
