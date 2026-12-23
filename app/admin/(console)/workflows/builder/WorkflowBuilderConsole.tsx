"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  workflowApi,
  validateWorkflowSpec,
  formatWorkflowError,
  ADAPTER_VERIFICATION_STATUS,
  type WorkflowCatalog,
  type WorkflowTemplate,
  type WorkflowDefinition,
  type WorkflowDefinitionDetail,
  type WorkflowVersionDetail,
  type WorkflowComponent,
  type WorkflowSpec,
  type WorkflowStep,
  type WorkflowKind,
  type TriggerType,
  type StepType,
  type StaffRole,
  type ConditionOp,
  type TaskPriority,
} from "../_lib/api";
import {
  WfAlert,
  WfBadge,
  WfEmptyState,
  WfLoadingBlock,
  WfModal,
  WfPageHeader,
  WfPanel,
  statusTone,
} from "../_components/WorkflowUI";

const DEFAULT_SPEC: WorkflowSpec = {
  trigger: { type: "manual", roles: ["super_admin", "principal", "admin_staff"] },
  start: "step_1",
  steps: {
    step_1: {
      type: "action",
      action: "notify.in_app",
      params: { role: "principal", title: "Workflow notification" },
      next: null,
    },
  },
};

const ALL_STAFF_ROLES: StaffRole[] = ["super_admin", "principal", "trustee", "admin_staff", "accountant", "teacher"];
const CONDITION_OPS: ConditionOp[] = ["eq", "neq", "gt", "gte", "lt", "lte", "in", "contains", "exists"];

function newStepTemplate(type: StepType): WorkflowStep {
  switch (type) {
    case "action":
      return { type: "action", action: "notify.in_app", params: { role: "principal", title: "Action title" }, next: null };
    case "condition":
      return { type: "condition", if: { op: "eq", path: "trigger.payload.status", value: "approved" }, then: null, else: null };
    case "approval":
      return {
        type: "approval",
        title: "Approval required",
        chain: [{ approvers: { roles: ["principal"] }, mode: "any", due_minutes: 1440 }],
        on_approved: null,
        on_rejected: null,
      };
    case "parallel":
      return { type: "parallel", branches: [], join: null, wait: "all" };
    case "task":
      return { type: "task", title: "Follow-up task", assignee: { role: "admin_staff" }, priority: "normal", due_minutes: 1440, next: null };
    case "wait":
      return { type: "wait", minutes: 60, next: null };
    case "end":
      return { type: "end", outcome: "completed" };
    case "use":
      return { type: "use", component: "", next: null };
    default:
      return { type: "noop", next: null };
  }
}

export default function WorkflowBuilderConsole() {
  const searchParams = useSearchParams();
  const initialDefId = searchParams.get("definitionId") || "";

  const [catalog, setCatalog] = useState<WorkflowCatalog | null>(null);
  const [templates, setTemplates] = useState<WorkflowTemplate[]>([]);
  const [definitions, setDefinitions] = useState<WorkflowDefinition[]>([]);
  const [components, setComponents] = useState<WorkflowComponent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Active definition / version state
  const [selectedDefId, setSelectedDefId] = useState<string>(initialDefId);
  const [defDetail, setDefDetail] = useState<WorkflowDefinitionDetail | null>(null);
  const [activeVersion, setActiveVersion] = useState<WorkflowVersionDetail | null>(null);

  // New definition metadata
  const [defKey, setDefKey] = useState("new_school_workflow");
  const [defName, setDefName] = useState("New School Workflow");
  const [defDescription, setDefDescription] = useState("");
  const [defKind, setDefKind] = useState<WorkflowKind>("workflow");
  const [campusIdsInput, setCampusIdsInput] = useState("");
  const [runAsUser, setRunAsUser] = useState("");

  // Editable spec & canvas selection
  const [spec, setSpec] = useState<WorkflowSpec>(DEFAULT_SPEC);
  const [selectedNode, setSelectedNode] = useState<string>("__trigger__");
  const [newStepKey, setNewStepKey] = useState("");
  const [newStepType, setNewStepType] = useState<StepType>("action");

  // Modals: Templates & Reusable Components
  const [showTemplates, setShowTemplates] = useState(false);
  const [showComponents, setShowComponents] = useState(false);
  const [compKey, setCompKey] = useState("");
  const [compName, setCompName] = useState("");
  const [compEntry, setCompEntry] = useState("step_1");
  const [compStepsJson, setCompStepsJson] = useState(
    JSON.stringify({ step_1: { type: "action", action: "notify.in_app", params: { role: "principal", title: "Notice" }, next: null } }, null, 2),
  );

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cat, tmpl, defs, comps] = await Promise.all([
        workflowApi.getCatalog(),
        workflowApi.getTemplates(),
        workflowApi.listDefinitions(),
        workflowApi.listComponents(),
      ]);
      setCatalog(cat);
      setTemplates(tmpl.templates ?? []);
      setDefinitions(Array.isArray(defs) ? defs : []);
      setComponents(Array.isArray(comps) ? comps : []);
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadBootstrap();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadBootstrap]);

  const loadDefinition = useCallback(async (id: string) => {
    if (!id) {
      setDefDetail(null);
      setActiveVersion(null);
      return;
    }
    setError(null);
    try {
      const detail = await workflowApi.getDefinition(id);
      setDefDetail(detail);
      setDefKey(detail.key);
      setDefName(detail.name);
      setDefDescription(detail.description ?? "");
      setDefKind(detail.kind);
      setCampusIdsInput((detail.campus_ids ?? []).join(", "));
      const targetVersionId = detail.open_version?.id ?? detail.current_version_id ?? detail.versions?.[0]?.id;
      if (targetVersionId) {
        const ver = await workflowApi.getVersion(targetVersionId);
        setActiveVersion(ver);
        setSpec(ver.spec);
        setRunAsUser(ver.run_as_user ?? "");
        setSelectedNode("__trigger__");
      }
    } catch (e) {
      setError(formatWorkflowError(e));
    }
  }, []);

  useEffect(() => {
    if (!selectedDefId) return;
    const id = window.setTimeout(() => {
      void loadDefinition(selectedDefId);
    }, 0);
    return () => window.clearTimeout(id);
  }, [selectedDefId, loadDefinition]);

  const isReadOnly = Boolean(activeVersion && activeVersion.state !== "draft");
  const stepKeys = useMemo(() => Object.keys(spec.steps ?? {}), [spec.steps]);
  const validationIssues = useMemo(() => validateWorkflowSpec(spec, catalog), [spec, catalog]);

  function startNewWorkflow() {
    const suffix = definitions.length + 1;
    setSelectedDefId("");
    setDefDetail(null);
    setActiveVersion(null);
    setDefKey(`school_workflow_${suffix}`);
    setDefName("New School Workflow");
    setDefDescription("");
    setDefKind("workflow");
    setCampusIdsInput("");
    setRunAsUser("");
    setSpec(structuredClone(DEFAULT_SPEC));
    setSelectedNode("__trigger__");
    setNotice(null);
    setError(null);
  }

  function applyTemplate(t: WorkflowTemplate) {
    const suffix = definitions.length + 1;
    setSelectedDefId("");
    setDefDetail(null);
    setActiveVersion(null);
    setDefKey(`${t.key}_${suffix}`);
    setDefName(t.name);
    setDefDescription(t.description);
    setDefKind(t.kind);
    setSpec(structuredClone(t.spec));
    setSelectedNode("__trigger__");
    setShowTemplates(false);
    setNotice(`Loaded template "${t.name}" as a new unsaved draft. Review steps, save, and submit for approval.`);
  }

  function addStep() {
    const clean = newStepKey.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
    const key = clean || `step_${stepKeys.length + 1}`;
    if (spec.steps[key]) {
      setError(`Step key "${key}" already exists.`);
      return;
    }
    setError(null);
    setSpec((prev) => ({
      ...prev,
      steps: { ...prev.steps, [key]: newStepTemplate(newStepType) },
    }));
    setSelectedNode(key);
    setNewStepKey("");
  }

  function updateStep(key: string, patch: Partial<WorkflowStep>) {
    setSpec((prev) => {
      const existing = prev.steps[key];
      if (!existing) return prev;
      return {
        ...prev,
        steps: {
          ...prev.steps,
          [key]: { ...existing, ...patch },
        },
      };
    });
  }

  function removeStep(key: string) {
    if (stepKeys.length <= 1) {
      setError("A workflow must retain at least 1 step.");
      return;
    }
    setSpec((prev) => {
      const nextSteps = { ...prev.steps };
      delete nextSteps[key];
      const nextStart = prev.start === key ? Object.keys(nextSteps)[0] ?? "" : prev.start;
      return { ...prev, start: nextStart, steps: nextSteps };
    });
    if (selectedNode === key) setSelectedNode("__trigger__");
  }

  async function handleSaveDraft() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (!selectedDefId) {
        const campus_ids = campusIdsInput
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const created = await workflowApi.createDefinition({
          key: defKey.trim(),
          name: defName.trim(),
          description: defDescription.trim() || null,
          kind: defKind,
          campus_ids,
          spec,
          ...(runAsUser.trim() ? { run_as: runAsUser.trim() } : {}),
        });
        setNotice(`Draft created for "${created.name}" (v1). Submit for change approval when ready.`);
        await loadBootstrap();
        setSelectedDefId(created.id);
      } else if (activeVersion && activeVersion.state === "draft") {
        await workflowApi.updateVersion(activeVersion.id, {
          spec,
          ...(runAsUser.trim() ? { run_as: runAsUser.trim() } : {}),
        });
        setNotice(`Saved draft v${activeVersion.version} for "${defDetail?.name ?? defName}".`);
        await loadDefinition(selectedDefId);
      }
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateNewDraftVersion() {
    if (!selectedDefId) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const created = await workflowApi.createVersion(selectedDefId, {
        spec,
        ...(runAsUser.trim() ? { run_as: runAsUser.trim() } : {}),
      });
      setNotice(`Created new editable draft v${created.version}.`);
      await loadDefinition(selectedDefId);
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitVersion() {
    if (!activeVersion) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await workflowApi.submitVersion(activeVersion.id);
      setNotice(
        res.state === "published"
          ? `Version v${activeVersion.version} was published immediately (change approval policy is off).`
          : `Version v${activeVersion.version} submitted for change approval. A different principal or super admin must approve it.`,
      );
      await loadDefinition(selectedDefId);
      await loadBootstrap();
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveComponent() {
    setError(null);
    try {
      const parsed = JSON.parse(compStepsJson) as Record<string, WorkflowStep>;
      await workflowApi.saveComponent({
        key: compKey.trim(),
        name: compName.trim(),
        entry: compEntry.trim(),
        steps: parsed,
      });
      const updated = await workflowApi.listComponents();
      setComponents(Array.isArray(updated) ? updated : []);
      setCompKey("");
      setCompName("");
      setNotice("Reusable component saved.");
    } catch (e) {
      setError(formatWorkflowError(e));
    }
  }

  async function handleDeleteComponent(key: string) {
    setError(null);
    try {
      await workflowApi.deleteComponent(key);
      const updated = await workflowApi.listComponents();
      setComponents(Array.isArray(updated) ? updated : []);
      setNotice(`Deleted reusable component "${key}".`);
    } catch (e) {
      setError(formatWorkflowError(e));
    }
  }

  const selectedStep = selectedNode !== "__trigger__" ? spec.steps[selectedNode] : null;
  const actionEntries = useMemo(() => Object.entries(catalog?.actions ?? {}), [catalog]);

  return (
    <div>
      <WfPageHeader
        kicker="Module 29 · Visual Workflow Studio"
        title="Workflow Builder"
        description="Compose declarative, database-validated workflows using only allowlisted backend actions, explicit branching, multi-level maker-checker approvals, and reusable step components."
        actions={
          <>
            <button type="button" className="wf-btn wf-btn-gold" onClick={startNewWorkflow}>
              + Blank Workflow
            </button>
            <button type="button" className="wf-btn wf-btn-ghost-dark" onClick={() => setShowTemplates(true)}>
              Templates ({templates.length})
            </button>
            <button type="button" className="wf-btn wf-btn-ghost-dark" onClick={() => setShowComponents(true)}>
              Components ({components.length})
            </button>
          </>
        }
      />

      {error ? (
        <WfAlert tone="danger" title="Builder error">
          {error}
        </WfAlert>
      ) : null}

      {notice ? (
        <WfAlert tone="ok" title="Saved">
          {notice}
        </WfAlert>
      ) : null}

      {loading ? (
        <WfLoadingBlock label="Loading action catalogue and workflow definitions..." />
      ) : (
        <>
          <WfPanel
            title="Definition & Version Control"
            subtitle="Drafts are editable only by their author; published versions are immutable and require a new draft for edits."
            actions={
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
                {activeVersion ? (
                  <WfBadge tone={statusTone(activeVersion.state)}>
                    v{activeVersion.version} · {activeVersion.state}
                  </WfBadge>
                ) : (
                  <WfBadge tone="gold">Unsaved Draft</WfBadge>
                )}
                {isReadOnly && selectedDefId ? (
                  <button
                    type="button"
                    className="wf-btn wf-btn-primary wf-btn-sm"
                    onClick={() => void handleCreateNewDraftVersion()}
                    disabled={saving}
                  >
                    Create New Draft Version
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="wf-btn wf-btn-primary wf-btn-sm"
                      onClick={() => void handleSaveDraft()}
                      disabled={saving || validationIssues.length > 0}
                    >
                      {saving ? "Saving..." : selectedDefId ? "Save Draft" : "Create Draft"}
                    </button>
                    {activeVersion?.state === "draft" ? (
                      <button
                        type="button"
                        className="wf-btn wf-btn-gold wf-btn-sm"
                        onClick={() => void handleSubmitVersion()}
                        disabled={saving || validationIssues.length > 0}
                      >
                        Submit for Approval
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            }
          >
            {isReadOnly ? (
              <WfAlert tone="warn" title={`Read-only ${activeVersion?.state} version`}>
                Version v{activeVersion?.version} is <strong>{activeVersion?.state}</strong> and cannot be modified in place. Click &ldquo;Create New Draft Version&rdquo; to fork an editable draft that goes through change approval.
              </WfAlert>
            ) : null}

            <div className="wf-form-grid">
              <div className="wf-field">
                <label className="wf-label" htmlFor="wf-select-def">
                  Load Existing Definition
                </label>
                <select
                  id="wf-select-def"
                  className="wf-select"
                  value={selectedDefId}
                  onChange={(e) => setSelectedDefId(e.target.value)}
                >
                  <option value="">— Create New Definition —</option>
                  {definitions.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.key}) · {d.status}
                    </option>
                  ))}
                </select>
              </div>
              {defDetail && defDetail.versions.length > 0 ? (
                <div className="wf-field">
                  <label className="wf-label" htmlFor="wf-select-ver">
                    Inspect Version
                  </label>
                  <select
                    id="wf-select-ver"
                    className="wf-select"
                    value={activeVersion?.id ?? ""}
                    onChange={async (e) => {
                      const vid = e.target.value;
                      if (!vid) return;
                      try {
                        const v = await workflowApi.getVersion(vid);
                        setActiveVersion(v);
                        setSpec(v.spec);
                        setRunAsUser(v.run_as_user ?? "");
                      } catch (err) {
                        setError(formatWorkflowError(err));
                      }
                    }}
                  >
                    {defDetail.versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        v{v.version} — {v.state.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="wf-field">
                  <label className="wf-label" htmlFor="wf-def-kind">
                    Kind
                  </label>
                  <select
                    id="wf-def-kind"
                    className="wf-select"
                    value={defKind}
                    disabled={Boolean(selectedDefId)}
                    onChange={(e) => setDefKind(e.target.value as WorkflowKind)}
                  >
                    <option value="workflow">Workflow (multi-step process)</option>
                    <option value="rule">Rule (lightweight event trigger)</option>
                  </select>
                </div>
              )}

              <div className="wf-field">
                <label className="wf-label" htmlFor="wf-def-key">
                  Definition Key (lowercase, digits, underscores)
                </label>
                <input
                  id="wf-def-key"
                  className="wf-input wf-mono"
                  value={defKey}
                  disabled={Boolean(selectedDefId)}
                  onChange={(e) => setDefKey(e.target.value)}
                />
              </div>
              <div className="wf-field">
                <label className="wf-label" htmlFor="wf-def-name">
                  Display Name
                </label>
                <input
                  id="wf-def-name"
                  className="wf-input"
                  value={defName}
                  disabled={Boolean(selectedDefId)}
                  onChange={(e) => setDefName(e.target.value)}
                />
              </div>
              <div className="wf-field">
                <label className="wf-label" htmlFor="wf-def-campuses">
                  Campus UUIDs (comma-separated; blank = school-wide)
                </label>
                <input
                  id="wf-def-campuses"
                  className="wf-input wf-mono"
                  value={campusIdsInput}
                  disabled={Boolean(selectedDefId)}
                  placeholder="Leave blank for school-wide"
                  onChange={(e) => setCampusIdsInput(e.target.value)}
                />
              </div>
              <div className="wf-field">
                <label className="wf-label" htmlFor="wf-def-runas">
                  Run-As Member UUID (optional; defaults to author)
                </label>
                <input
                  id="wf-def-runas"
                  className="wf-input wf-mono"
                  value={runAsUser}
                  disabled={isReadOnly}
                  placeholder="Optional active staff user UUID"
                  onChange={(e) => setRunAsUser(e.target.value)}
                />
              </div>
              <div className="wf-field wf-field-full">
                <label className="wf-label" htmlFor="wf-def-desc">
                  Description
                </label>
                <input
                  id="wf-def-desc"
                  className="wf-input"
                  value={defDescription}
                  disabled={Boolean(selectedDefId)}
                  placeholder="Explain when this workflow runs and what governance outcome it produces."
                  onChange={(e) => setDefDescription(e.target.value)}
                />
              </div>
            </div>
          </WfPanel>

          <div className="wf-builder-grid">
            {/* Left column: Step palette & Validation */}
            <div>
              <WfPanel title="Add Step" subtitle={`Up to ${catalog?.limits.steps ?? 60} declarative steps.`}>
                <div className="wf-field" style={{ marginBottom: "0.65rem" }}>
                  <label className="wf-label" htmlFor="wf-new-step-key">
                    Step Key
                  </label>
                  <input
                    id="wf-new-step-key"
                    className="wf-input wf-mono"
                    placeholder={`step_${stepKeys.length + 1}`}
                    value={newStepKey}
                    disabled={isReadOnly}
                    onChange={(e) => setNewStepKey(e.target.value)}
                  />
                </div>
                <div className="wf-field" style={{ marginBottom: "0.75rem" }}>
                  <label className="wf-label" htmlFor="wf-new-step-type">
                    Step Type
                  </label>
                  <select
                    id="wf-new-step-type"
                    className="wf-select"
                    value={newStepType}
                    disabled={isReadOnly}
                    onChange={(e) => setNewStepType(e.target.value as StepType)}
                  >
                    {(catalog?.step_types ?? ["action", "condition", "approval", "parallel", "task", "wait", "end", "noop", "use"]).map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  className="wf-btn wf-btn-primary"
                  style={{ width: "100%" }}
                  onClick={addStep}
                  disabled={isReadOnly}
                >
                  + Add Step to Flow
                </button>
              </WfPanel>

              <WfPanel
                title="Pre-Publish Validation"
                subtitle="Mirrors database wf_spec_check rules before saving."
                actions={
                  validationIssues.length === 0 ? (
                    <WfBadge tone="ok">Valid</WfBadge>
                  ) : (
                    <WfBadge tone="danger">{validationIssues.length} issue(s)</WfBadge>
                  )
                }
              >
                {validationIssues.length === 0 ? (
                  <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--wf-ok)" }}>
                    All trigger fields, step references, approval chains, and allowlisted action parameters pass validation.
                  </p>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.8rem", color: "var(--wf-danger)" }}>
                    {validationIssues.map((iss, idx) => (
                      <li key={idx} style={{ marginBottom: "0.35rem" }}>
                        <span className="wf-mono">{iss.path}</span>: {iss.message}
                      </li>
                    ))}
                  </ul>
                )}
              </WfPanel>
            </div>

            {/* Center column: Visual Flow Canvas */}
            <WfPanel
              title="Visual Workflow Graph"
              subtitle="Click the trigger or any step card to configure parameters and branch paths."
              actions={
                <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                  <label className="wf-label" htmlFor="wf-start-step">
                    Start:
                  </label>
                  <select
                    id="wf-start-step"
                    className="wf-select"
                    style={{ width: "130px", padding: "0.3rem 0.5rem" }}
                    value={spec.start}
                    disabled={isReadOnly}
                    onChange={(e) => setSpec((prev) => ({ ...prev, start: e.target.value }))}
                  >
                    {stepKeys.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </div>
              }
            >
              <div className="wf-canvas">
                <div
                  className="wf-node wf-node-trigger"
                  data-selected={selectedNode === "__trigger__"}
                  onClick={() => setSelectedNode("__trigger__")}
                >
                  <div className="wf-node-head">
                    <strong>Trigger · {spec.trigger.type.replace("_", " ")}</strong>
                    <WfBadge tone="info">ENTRY</WfBadge>
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "var(--wf-muted)" }}>
                    {spec.trigger.type === "event" && `Event: ${spec.trigger.event_type || "(unset)"}`}
                    {spec.trigger.type === "record_status" &&
                      `${spec.trigger.event_type || "(unset)"} where ${spec.trigger.status_field || "?"} = ${spec.trigger.to || "?"}`}
                    {spec.trigger.type === "schedule" &&
                      `Schedule (${spec.trigger.kind || "daily"}) ${spec.trigger.kind === "interval" ? `every ${spec.trigger.every_minutes ?? 60}m` : `at ${spec.trigger.at || "08:00"} IST`}`}
                    {spec.trigger.type === "manual" && `Manual start by roles: ${(spec.trigger.roles ?? ["super_admin", "principal", "admin_staff"]).join(", ")}`}
                  </div>
                  <div className="wf-node-connectors">
                    <span className="wf-connector-pill">Start → {spec.start || "(unset)"}</span>
                  </div>
                </div>

                {stepKeys.map((key) => {
                  const st = spec.steps[key];
                  if (!st) return null;
                  return (
                    <div
                      key={key}
                      className="wf-node wf-node-step"
                      data-selected={selectedNode === key}
                      onClick={() => setSelectedNode(key)}
                    >
                      <div className="wf-node-head">
                        <div>
                          <span className="wf-mono" style={{ fontWeight: 800, color: "var(--wf-navy)" }}>
                            {key}
                          </span>{" "}
                          {spec.start === key ? <WfBadge tone="gold">START</WfBadge> : null}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                          <WfBadge tone="neutral">{st.type}</WfBadge>
                          {!isReadOnly ? (
                            <button
                              type="button"
                              className="wf-btn wf-btn-outline wf-btn-sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeStep(key);
                              }}
                              aria-label={`Remove step ${key}`}
                            >
                              ×
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <div style={{ fontSize: "0.8rem", color: "var(--wf-ink-2)" }}>
                        {st.type === "action" && (
                          <>
                            Action: <span className="wf-mono">{st.action || "(select action)"}</span>
                          </>
                        )}
                        {st.type === "approval" && `${st.title || "Approval"} · ${st.chain?.length ?? 0} level(s)`}
                        {st.type === "task" && `${st.title || "Task"} → ${st.assignee?.role ?? st.assignee?.user_id ?? "unassigned"}`}
                        {st.type === "condition" && `Condition branch`}
                        {st.type === "parallel" && `Parallel (${st.wait ?? "all"}) · ${(st.branches ?? []).length} branches`}
                        {st.type === "wait" && `Wait ${st.minutes ?? 0} minutes`}
                        {st.type === "end" && `End (${st.outcome ?? "completed"})`}
                        {st.type === "use" && `Reusable component: ${st.component || "(unset)"}`}
                        {st.type === "noop" && "No-op pass-through"}
                      </div>

                      <div className="wf-node-connectors">
                        {st.next ? <span className="wf-connector-pill">next → {st.next}</span> : null}
                        {st.type === "condition" ? (
                          <>
                            <span className="wf-connector-pill">then → {st.then ?? "end"}</span>
                            <span className="wf-connector-pill">else → {st.else ?? "end"}</span>
                          </>
                        ) : null}
                        {st.type === "approval" ? (
                          <>
                            <span className="wf-connector-pill">approved → {st.on_approved ?? "end"}</span>
                            <span className="wf-connector-pill">rejected → {st.on_rejected ?? "end"}</span>
                          </>
                        ) : null}
                        {st.type === "parallel" ? (
                          <>
                            <span className="wf-connector-pill">branches → {(st.branches ?? []).join(", ") || "none"}</span>
                            <span className="wf-connector-pill">join → {st.join ?? "end"}</span>
                          </>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </WfPanel>

            {/* Right column: Property Inspector */}
            <WfPanel
              title={selectedNode === "__trigger__" ? "Trigger Inspector" : `Step Inspector · ${selectedNode}`}
              subtitle="Only allowlisted actions and safe declarative parameters are supported."
            >
              {selectedNode === "__trigger__" ? (
                <div className="wf-form-grid">
                  <div className="wf-field wf-field-full">
                    <label className="wf-label" htmlFor="wf-trig-type">
                      Trigger Type
                    </label>
                    <select
                      id="wf-trig-type"
                      className="wf-select"
                      value={spec.trigger.type}
                      disabled={isReadOnly}
                      onChange={(e) => {
                        const t = e.target.value as TriggerType;
                        if (t === "event") setSpec((p) => ({ ...p, trigger: { type: "event", event_type: "student.enrolled" } }));
                        else if (t === "record_status")
                          setSpec((p) => ({ ...p, trigger: { type: "record_status", event_type: "campus.status_changed", status_field: "status", to: "active" } }));
                        else if (t === "schedule") setSpec((p) => ({ ...p, trigger: { type: "schedule", kind: "daily", at: "08:00" } }));
                        else setSpec((p) => ({ ...p, trigger: { type: "manual", roles: ["super_admin", "principal", "admin_staff"] } }));
                      }}
                    >
                      <option value="event">Domain Event (event)</option>
                      <option value="record_status">Record Status Change (record_status)</option>
                      <option value="schedule">Scheduled (schedule · IST)</option>
                      <option value="manual">Manual Admin Start (manual)</option>
                    </select>
                  </div>

                  {(spec.trigger.type === "event" || spec.trigger.type === "record_status") && (
                    <div className="wf-field wf-field-full">
                      <label className="wf-label" htmlFor="wf-trig-event">
                        Event Type (exact or prefix.*)
                      </label>
                      <input
                        id="wf-trig-event"
                        list="wf-known-events"
                        className="wf-input wf-mono"
                        value={spec.trigger.event_type ?? ""}
                        disabled={isReadOnly}
                        onChange={(e) =>
                          setSpec((p) => ({ ...p, trigger: { ...p.trigger, event_type: e.target.value } }))
                        }
                      />
                      <datalist id="wf-known-events">
                        {(catalog?.known_event_types ?? []).map((ev) => (
                          <option key={ev} value={ev} />
                        ))}
                      </datalist>
                    </div>
                  )}

                  {spec.trigger.type === "record_status" && (
                    <>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-trig-sf">
                          Status Field
                        </label>
                        <input
                          id="wf-trig-sf"
                          className="wf-input wf-mono"
                          value={spec.trigger.status_field ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            setSpec((p) => ({ ...p, trigger: { ...p.trigger, status_field: e.target.value } }))
                          }
                        />
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-trig-to">
                          Target Value (to)
                        </label>
                        <input
                          id="wf-trig-to"
                          className="wf-input"
                          value={spec.trigger.to ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => setSpec((p) => ({ ...p, trigger: { ...p.trigger, to: e.target.value } }))}
                        />
                      </div>
                    </>
                  )}

                  {spec.trigger.type === "schedule" && (
                    <>
                      <div className="wf-field wf-field-full">
                        <label className="wf-label" htmlFor="wf-sch-kind">
                          Schedule Kind
                        </label>
                        <select
                          id="wf-sch-kind"
                          className="wf-select"
                          value={spec.trigger.kind ?? "daily"}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            setSpec((p) => ({
                              ...p,
                              trigger: {
                                type: "schedule",
                                kind: e.target.value as "interval" | "daily" | "weekly",
                                ...(e.target.value === "interval" ? { every_minutes: 60 } : { at: "08:00" }),
                                ...(e.target.value === "weekly" ? { weekday: 1 } : {}),
                              },
                            }))
                          }
                        >
                          <option value="interval">Interval (every N minutes)</option>
                          <option value="daily">Daily (IST)</option>
                          <option value="weekly">Weekly (IST)</option>
                        </select>
                      </div>
                      {spec.trigger.kind === "interval" ? (
                        <div className="wf-field wf-field-full">
                          <label className="wf-label" htmlFor="wf-sch-every">
                            Every Minutes (15–43,200)
                          </label>
                          <input
                            id="wf-sch-every"
                            type="number"
                            min={15}
                            max={43200}
                            className="wf-input wf-tabular"
                            value={spec.trigger.every_minutes ?? 60}
                            disabled={isReadOnly}
                            onChange={(e) =>
                              setSpec((p) => ({
                                ...p,
                                trigger: { ...p.trigger, every_minutes: Number(e.target.value) },
                              }))
                            }
                          />
                        </div>
                      ) : (
                        <>
                          <div className="wf-field">
                            <label className="wf-label" htmlFor="wf-sch-at">
                              Time (HH:MM IST)
                            </label>
                            <input
                              id="wf-sch-at"
                              className="wf-input wf-mono"
                              value={spec.trigger.at ?? "08:00"}
                              disabled={isReadOnly}
                              onChange={(e) => setSpec((p) => ({ ...p, trigger: { ...p.trigger, at: e.target.value } }))}
                            />
                          </div>
                          {spec.trigger.kind === "weekly" ? (
                            <div className="wf-field">
                              <label className="wf-label" htmlFor="wf-sch-wd">
                                Weekday (1=Mon … 7=Sun)
                              </label>
                              <input
                                id="wf-sch-wd"
                                type="number"
                                min={1}
                                max={7}
                                className="wf-input wf-tabular"
                                value={spec.trigger.weekday ?? 1}
                                disabled={isReadOnly}
                                onChange={(e) =>
                                  setSpec((p) => ({ ...p, trigger: { ...p.trigger, weekday: Number(e.target.value) } }))
                                }
                              />
                            </div>
                          ) : null}
                        </>
                      )}
                    </>
                  )}
                </div>
              ) : selectedStep ? (
                <div className="wf-form-grid">
                  {selectedStep.type === "action" && (
                    <>
                      <div className="wf-field wf-field-full">
                        <label className="wf-label" htmlFor="wf-step-action">
                          Approved Action (Backend Catalogue)
                        </label>
                        <select
                          id="wf-step-action"
                          className="wf-select wf-mono"
                          value={selectedStep.action ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { action: e.target.value, params: {} })}
                        >
                          <option value="">— Select allowlisted action —</option>
                          {actionEntries.map(([name, meta]) => (
                            <option key={name} value={name}>
                              {name} ({meta.module})
                            </option>
                          ))}
                        </select>
                        {selectedStep.action && ADAPTER_VERIFICATION_STATUS[selectedStep.action] ? (
                          <span className="wf-hint">
                            {ADAPTER_VERIFICATION_STATUS[selectedStep.action]?.label} · Runs as:{" "}
                            {catalog?.actions[selectedStep.action]?.as ?? "run_as"}
                          </span>
                        ) : null}
                      </div>

                      {selectedStep.action && catalog?.actions[selectedStep.action]
                        ? Object.entries(catalog.actions[selectedStep.action]?.params ?? {}).map(([paramKey, paramSpec]) => {
                            const reqFlag = paramSpec.endsWith("!");
                            const val = selectedStep.params?.[paramKey];
                            return (
                              <div key={paramKey} className="wf-field wf-field-full">
                                <label className="wf-label" htmlFor={`wf-param-${paramKey}`}>
                                  {paramKey} {reqFlag ? "*" : "(optional)"}{" "}
                                  <span style={{ fontWeight: 400, color: "var(--wf-muted)" }}>({paramSpec})</span>
                                </label>
                                <input
                                  id={`wf-param-${paramKey}`}
                                  className="wf-input"
                                  value={val === undefined || val === null ? "" : typeof val === "string" ? val : JSON.stringify(val)}
                                  disabled={isReadOnly}
                                  placeholder="Static value or {{trigger.payload.field}}"
                                  onChange={(e) => {
                                    const nextParams = { ...(selectedStep.params ?? {}) };
                                    if (e.target.value === "") delete nextParams[paramKey];
                                    else nextParams[paramKey] = e.target.value;
                                    updateStep(selectedNode, { params: nextParams });
                                  }}
                                />
                              </div>
                            );
                          })
                        : null}

                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-step-next">
                          Next Step
                        </label>
                        <select
                          id="wf-step-next"
                          className="wf-select wf-mono"
                          value={selectedStep.next ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { next: e.target.value || null })}
                        >
                          <option value="">(End flow)</option>
                          {stepKeys
                            .filter((k) => k !== selectedNode)
                            .map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-step-onerror">
                          On Error
                        </label>
                        <select
                          id="wf-step-onerror"
                          className="wf-select"
                          value={selectedStep.on_error ?? "fail"}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { on_error: e.target.value as "fail" | "continue" })}
                        >
                          <option value="fail">Retry then dead-letter</option>
                          <option value="continue">Continue to next step</option>
                        </select>
                      </div>
                    </>
                  )}

                  {selectedStep.type === "condition" && (
                    <>
                      <div className="wf-field wf-field-full">
                        <label className="wf-label" htmlFor="wf-cond-path">
                          Field Path
                        </label>
                        <input
                          id="wf-cond-path"
                          className="wf-input wf-mono"
                          value={String((selectedStep.if as Record<string, unknown> | undefined)?.path ?? "")}
                          disabled={isReadOnly}
                          placeholder="trigger.payload.amount"
                          onChange={(e) =>
                            updateStep(selectedNode, {
                              if: { ...(selectedStep.if ?? {}), path: e.target.value },
                            })
                          }
                        />
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-cond-op">
                          Operator
                        </label>
                        <select
                          id="wf-cond-op"
                          className="wf-select wf-mono"
                          value={String((selectedStep.if as Record<string, unknown> | undefined)?.op ?? "eq")}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            updateStep(selectedNode, {
                              if: { ...(selectedStep.if ?? {}), op: e.target.value },
                            })
                          }
                        >
                          {CONDITION_OPS.map((op) => (
                            <option key={op} value={op}>
                              {op}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-cond-val">
                          Compare Value
                        </label>
                        <input
                          id="wf-cond-val"
                          className="wf-input"
                          value={String((selectedStep.if as Record<string, unknown> | undefined)?.value ?? "")}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            updateStep(selectedNode, {
                              if: { ...(selectedStep.if ?? {}), value: e.target.value },
                            })
                          }
                        />
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-cond-then">
                          Then Step
                        </label>
                        <select
                          id="wf-cond-then"
                          className="wf-select wf-mono"
                          value={selectedStep.then ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { then: e.target.value || null })}
                        >
                          <option value="">(End)</option>
                          {stepKeys
                            .filter((k) => k !== selectedNode)
                            .map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-cond-else">
                          Else Step
                        </label>
                        <select
                          id="wf-cond-else"
                          className="wf-select wf-mono"
                          value={selectedStep.else ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { else: e.target.value || null })}
                        >
                          <option value="">(End)</option>
                          {stepKeys
                            .filter((k) => k !== selectedNode)
                            .map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                        </select>
                      </div>
                    </>
                  )}

                  {selectedStep.type === "approval" && (
                    <>
                      <div className="wf-field wf-field-full">
                        <label className="wf-label" htmlFor="wf-app-title">
                          Approval Title
                        </label>
                        <input
                          id="wf-app-title"
                          className="wf-input"
                          value={selectedStep.title ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { title: e.target.value })}
                        />
                      </div>
                      <div className="wf-field wf-field-full">
                        <label className="wf-label" htmlFor="wf-app-role">
                          Level 1 Approver Role (maker-checker enforced by DB)
                        </label>
                        <select
                          id="wf-app-role"
                          className="wf-select"
                          value={selectedStep.chain?.[0]?.approvers.roles?.[0] ?? "principal"}
                          disabled={isReadOnly}
                          onChange={(e) => {
                            const chain = [...(selectedStep.chain ?? [{ approvers: { roles: ["principal"] }, mode: "any", due_minutes: 1440 }])];
                            chain[0] = { ...chain[0], approvers: { roles: [e.target.value as StaffRole] } };
                            updateStep(selectedNode, { chain });
                          }}
                        >
                          {ALL_STAFF_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-app-ok">
                          On Approved
                        </label>
                        <select
                          id="wf-app-ok"
                          className="wf-select wf-mono"
                          value={selectedStep.on_approved ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { on_approved: e.target.value || null })}
                        >
                          <option value="">(End)</option>
                          {stepKeys
                            .filter((k) => k !== selectedNode)
                            .map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-app-no">
                          On Rejected / Expired
                        </label>
                        <select
                          id="wf-app-no"
                          className="wf-select wf-mono"
                          value={selectedStep.on_rejected ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { on_rejected: e.target.value || null })}
                        >
                          <option value="">(End)</option>
                          {stepKeys
                            .filter((k) => k !== selectedNode)
                            .map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                        </select>
                      </div>
                    </>
                  )}

                  {selectedStep.type === "task" && (
                    <>
                      <div className="wf-field wf-field-full">
                        <label className="wf-label" htmlFor="wf-task-title">
                          Task Title
                        </label>
                        <input
                          id="wf-task-title"
                          className="wf-input"
                          value={selectedStep.title ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { title: e.target.value })}
                        />
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-task-role">
                          Assignee Role
                        </label>
                        <select
                          id="wf-task-role"
                          className="wf-select"
                          value={selectedStep.assignee?.role ?? "admin_staff"}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            updateStep(selectedNode, { assignee: { role: e.target.value as StaffRole } })
                          }
                        >
                          {ALL_STAFF_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-task-prio">
                          Priority
                        </label>
                        <select
                          id="wf-task-prio"
                          className="wf-select"
                          value={selectedStep.priority ?? "normal"}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { priority: e.target.value as TaskPriority })}
                        >
                          <option value="low">Low</option>
                          <option value="normal">Normal</option>
                          <option value="high">High</option>
                          <option value="urgent">Urgent</option>
                        </select>
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-task-due">
                          Due Minutes
                        </label>
                        <input
                          id="wf-task-due"
                          type="number"
                          min={5}
                          max={525600}
                          className="wf-input wf-tabular"
                          value={selectedStep.due_minutes ?? 1440}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { due_minutes: Number(e.target.value) })}
                        />
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-task-next">
                          Next Step
                        </label>
                        <select
                          id="wf-task-next"
                          className="wf-select wf-mono"
                          value={selectedStep.next ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { next: e.target.value || null })}
                        >
                          <option value="">(End)</option>
                          {stepKeys
                            .filter((k) => k !== selectedNode)
                            .map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                        </select>
                      </div>
                    </>
                  )}

                  {selectedStep.type === "parallel" && (
                    <>
                      <div className="wf-field wf-field-full">
                        <label className="wf-label" htmlFor="wf-par-branches">
                          Branch Step Keys (comma-separated, 2 to 8)
                        </label>
                        <input
                          id="wf-par-branches"
                          className="wf-input wf-mono"
                          value={(selectedStep.branches ?? []).join(", ")}
                          disabled={isReadOnly}
                          onChange={(e) =>
                            updateStep(selectedNode, {
                              branches: e.target.value
                                .split(",")
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                        />
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-par-wait">
                          Wait Mode
                        </label>
                        <select
                          id="wf-par-wait"
                          className="wf-select"
                          value={selectedStep.wait ?? "all"}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { wait: e.target.value as "all" | "any" })}
                        >
                          <option value="all">Wait for all</option>
                          <option value="any">First branch finishes</option>
                        </select>
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-par-join">
                          Join Step
                        </label>
                        <select
                          id="wf-par-join"
                          className="wf-select wf-mono"
                          value={selectedStep.join ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { join: e.target.value || null })}
                        >
                          <option value="">(End)</option>
                          {stepKeys
                            .filter((k) => k !== selectedNode)
                            .map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                        </select>
                      </div>
                    </>
                  )}

                  {selectedStep.type === "wait" && (
                    <>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-wait-min">
                          Wait Minutes (1–43,200)
                        </label>
                        <input
                          id="wf-wait-min"
                          type="number"
                          min={1}
                          max={43200}
                          className="wf-input wf-tabular"
                          value={selectedStep.minutes ?? 60}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { minutes: Number(e.target.value) })}
                        />
                      </div>
                      <div className="wf-field">
                        <label className="wf-label" htmlFor="wf-wait-next">
                          Next Step
                        </label>
                        <select
                          id="wf-wait-next"
                          className="wf-select wf-mono"
                          value={selectedStep.next ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { next: e.target.value || null })}
                        >
                          <option value="">(End)</option>
                          {stepKeys
                            .filter((k) => k !== selectedNode)
                            .map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                        </select>
                      </div>
                    </>
                  )}

                  {selectedStep.type === "end" && (
                    <div className="wf-field wf-field-full">
                      <label className="wf-label" htmlFor="wf-end-outcome">
                        Outcome
                      </label>
                      <select
                        id="wf-end-outcome"
                        className="wf-select"
                        value={selectedStep.outcome ?? "completed"}
                        disabled={isReadOnly}
                        onChange={(e) =>
                          updateStep(selectedNode, { outcome: e.target.value as "completed" | "rejected" | "failed" })
                        }
                      >
                        <option value="completed">completed</option>
                        <option value="rejected">rejected</option>
                        <option value="failed">failed</option>
                      </select>
                    </div>
                  )}

                  {selectedStep.type === "use" && (
                    <>
                      <div className="wf-field wf-field-full">
                        <label className="wf-label" htmlFor="wf-use-comp">
                          Reusable Component
                        </label>
                        <select
                          id="wf-use-comp"
                          className="wf-select wf-mono"
                          value={selectedStep.component ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { component: e.target.value })}
                        >
                          <option value="">— Select component —</option>
                          {components.map((c) => (
                            <option key={c.key} value={c.key}>
                              {c.name} ({c.key})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="wf-field wf-field-full">
                        <label className="wf-label" htmlFor="wf-use-next">
                          Next Step
                        </label>
                        <select
                          id="wf-use-next"
                          className="wf-select wf-mono"
                          value={selectedStep.next ?? ""}
                          disabled={isReadOnly}
                          onChange={(e) => updateStep(selectedNode, { next: e.target.value || null })}
                        >
                          <option value="">(End)</option>
                          {stepKeys
                            .filter((k) => k !== selectedNode)
                            .map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                        </select>
                      </div>
                    </>
                  )}

                  {selectedStep.type === "noop" && (
                    <div className="wf-field wf-field-full">
                      <label className="wf-label" htmlFor="wf-noop-next">
                        Next Step
                      </label>
                      <select
                        id="wf-noop-next"
                        className="wf-select wf-mono"
                        value={selectedStep.next ?? ""}
                        disabled={isReadOnly}
                        onChange={(e) => updateStep(selectedNode, { next: e.target.value || null })}
                      >
                        <option value="">(End)</option>
                        {stepKeys
                          .filter((k) => k !== selectedNode)
                          .map((k) => (
                            <option key={k} value={k}>
                              {k}
                            </option>
                          ))}
                      </select>
                    </div>
                  )}
                </div>
              ) : (
                <WfEmptyState title="Select a node" description="Choose the trigger or a step on the canvas." />
              )}

              <div style={{ marginTop: "1rem", paddingTop: "0.85rem", borderTop: "1px solid var(--wf-border)" }}>
                <div className="wf-label" style={{ marginBottom: "0.4rem" }}>
                  Declarative Spec Preview (Read-Only Data)
                </div>
                <pre className="wf-code-box">{JSON.stringify(spec, null, 2)}</pre>
              </div>
            </WfPanel>
          </div>

          {selectedDefId ? (
            <div style={{ textAlign: "right" }}>
              <Link
                href={`/admin/workflows/governance?definitionId=${encodeURIComponent(selectedDefId)}`}
                className="wf-btn wf-btn-outline"
              >
                Open in Governance & Version History →
              </Link>
            </div>
          ) : null}
        </>
      )}

      {/* Templates Modal */}
      <WfModal open={showTemplates} title="Verified Workflow Templates" onClose={() => setShowTemplates(false)}>
        <p style={{ marginTop: 0, fontSize: "0.82rem", color: "var(--wf-muted)" }}>
          Templates are static starting points using allowlisted actions. Copying a template creates a new draft that still goes through change approval.
        </p>
        <div className="wf-timeline">
          {templates.map((t) => (
            <div key={t.key} className="wf-timeline-item">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <strong>{t.name}</strong>
                <div style={{ display: "flex", gap: "0.35rem" }}>
                  <WfBadge tone="info">{t.module}</WfBadge>
                  <WfBadge tone="neutral">{t.kind}</WfBadge>
                </div>
              </div>
              <p style={{ margin: "0.35rem 0 0.6rem", fontSize: "0.8rem", color: "var(--wf-ink-2)" }}>{t.description}</p>
              <button type="button" className="wf-btn wf-btn-primary wf-btn-sm" onClick={() => applyTemplate(t)}>
                Load into Builder
              </button>
            </div>
          ))}
        </div>
      </WfModal>

      {/* Reusable Components Modal */}
      <WfModal open={showComponents} title="Reusable Workflow Components" onClose={() => setShowComponents(false)}>
        <p style={{ marginTop: 0, fontSize: "0.82rem", color: "var(--wf-muted)" }}>
          Components are copied into a workflow version when saved so published versions never mutate underneath.
        </p>
        {components.length > 0 ? (
          <div className="wf-timeline" style={{ marginBottom: "1rem" }}>
            {components.map((c) => (
              <div key={c.key} className="wf-timeline-item">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <strong>{c.name}</strong> <span className="wf-mono">({c.key})</span>
                  </div>
                  <button
                    type="button"
                    className="wf-btn wf-btn-danger wf-btn-sm"
                    onClick={() => void handleDeleteComponent(c.key)}
                  >
                    Delete
                  </button>
                </div>
                <div style={{ fontSize: "0.75rem", color: "var(--wf-muted)", marginTop: "0.25rem" }}>
                  Entry: <span className="wf-mono">{c.entry}</span> · {Object.keys(c.steps ?? {}).length} step(s)
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <div className="wf-form-grid">
          <div className="wf-field">
            <label className="wf-label" htmlFor="wf-comp-key">
              Component Key
            </label>
            <input
              id="wf-comp-key"
              className="wf-input wf-mono"
              placeholder="notify_leadership"
              value={compKey}
              onChange={(e) => setCompKey(e.target.value)}
            />
          </div>
          <div className="wf-field">
            <label className="wf-label" htmlFor="wf-comp-name">
              Display Name
            </label>
            <input
              id="wf-comp-name"
              className="wf-input"
              placeholder="Notify Leadership"
              value={compName}
              onChange={(e) => setCompName(e.target.value)}
            />
          </div>
          <div className="wf-field wf-field-full">
            <label className="wf-label" htmlFor="wf-comp-entry">
              Entry Step Key
            </label>
            <input
              id="wf-comp-entry"
              className="wf-input wf-mono"
              value={compEntry}
              onChange={(e) => setCompEntry(e.target.value)}
            />
          </div>
          <div className="wf-field wf-field-full">
            <label className="wf-label" htmlFor="wf-comp-steps">
              Component Steps JSON (no nested &ldquo;use&rdquo; steps)
            </label>
            <textarea
              id="wf-comp-steps"
              className="wf-textarea wf-mono"
              rows={5}
              value={compStepsJson}
              onChange={(e) => setCompStepsJson(e.target.value)}
            />
          </div>
          <div className="wf-field wf-field-full">
            <button type="button" className="wf-btn wf-btn-primary" onClick={() => void handleSaveComponent()}>
              Save Reusable Component
            </button>
          </div>
        </div>
      </WfModal>
    </div>
  );
}
