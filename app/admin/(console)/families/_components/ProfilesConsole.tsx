"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  CheckCircle2,
  GitMerge,
  Home,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import {
  FAM_CATEGORIES,
  FAM_CHANNELS,
  FAM_STUDENT_RELATIONS,
  famFetch,
  formatDateTime,
  humanize,
  isPrincipalRole,
  labelOf,
  validateIndianPhone,
  type DirectoryGuardian,
  type DuplicateCandidateRow,
  type FamCategory,
  type HouseholdMemberRow,
  type HouseholdRow,
  type MergeRequestRow,
  type StudentRelationRow,
} from "../_lib/api";
import type { FamilyDirectory } from "../_lib/directory";
import {
  FamilyAlert,
  FamilyCard,
  FamilyEmpty,
  FamilyField,
  FamilyModal,
  FamilySkeleton,
  FamilyTable,
  FamilyTd,
  SegmentedTabs,
  StatusPill,
  m4BtnDanger,
  m4BtnGhost,
  m4BtnGold,
  m4BtnPrimary,
  m4Input,
} from "./FamilyUI";

type TabId = "guardians" | "households" | "duplicates";

const OPT_OUT_CATEGORIES = FAM_CATEGORIES.filter((c) => c !== "emergency");

export function ProfilesConsole({ role, directory }: { role: string; directory: FamilyDirectory }) {
  const router = useRouter();
  const principal = isPrincipalRole(role);
  const [tab, setTab] = useState<TabId>("guardians");
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Guardian creation & search
  const [gSearch, setGSearch] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [occupation, setOccupation] = useState("");

  // Bind user & Comms preferences modals
  const [bindTarget, setBindTarget] = useState<DirectoryGuardian | null>(null);
  const [bindUserId, setBindUserId] = useState("");
  const [bindProof, setBindProof] = useState("");

  const [prefsTarget, setPrefsTarget] = useState<DirectoryGuardian | null>(null);
  const [prefChannels, setPrefChannels] = useState<string[]>(["whatsapp", "in_app"]);
  const [prefLang, setPrefLang] = useState("en");
  const [prefQuietStart, setPrefQuietStart] = useState("21:00");
  const [prefQuietEnd, setPrefQuietEnd] = useState("07:00");
  const [prefOptOuts, setPrefOptOuts] = useState<FamCategory[]>([]);

  // Households & sibling relations
  const [households, setHouseholds] = useState<HouseholdRow[]>([]);
  const [members, setMembers] = useState<HouseholdMemberRow[]>([]);
  const [relations, setRelations] = useState<StudentRelationRow[]>([]);
  const [hhLoading, setHhLoading] = useState(false);
  const [hhName, setHhName] = useState("");
  const [memberHouseholdId, setMemberHouseholdId] = useState("");
  const [memberKind, setMemberKind] = useState<"student" | "guardian">("student");
  const [memberTargetId, setMemberTargetId] = useState("");
  const [autoBuildStudentId, setAutoBuildStudentId] = useState("");
  const [relStudentA, setRelStudentA] = useState("");
  const [relStudentB, setRelStudentB] = useState("");
  const [relKind, setRelKind] = useState<(typeof FAM_STUDENT_RELATIONS)[number]>("sibling");

  // Duplicates & merges
  const [duplicates, setDuplicates] = useState<DuplicateCandidateRow[]>([]);
  const [merges, setMerges] = useState<MergeRequestRow[]>([]);
  const [dupLoading, setDupLoading] = useState(false);
  const [mergeKind, setMergeKind] = useState<"guardian" | "household">("guardian");
  const [mergeSurvivor, setMergeSurvivor] = useState("");
  const [mergeTarget, setMergeTarget] = useState("");
  const [mergeReason, setMergeReason] = useState("");

  const loadHouseholds = useCallback(async () => {
    setHhLoading(true);
    setError(null);
    try {
      const [hRes, mRes, rRes] = await Promise.all([
        famFetch<{ items: HouseholdRow[] }>("/api/v1/family/guardians/lists/households"),
        famFetch<{ items: HouseholdMemberRow[] }>("/api/v1/family/guardians/lists/household_members"),
        famFetch<{ items: StudentRelationRow[] }>("/api/v1/family/guardians/lists/student_relations"),
      ]);
      setHouseholds(hRes.items ?? []);
      setMembers(mRes.items ?? []);
      setRelations(rRes.items ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load households.");
    } finally {
      setHhLoading(false);
    }
  }, []);

  const loadDuplicates = useCallback(async () => {
    setDupLoading(true);
    setError(null);
    try {
      const [dRes, mRes] = await Promise.all([
        famFetch<{ items: DuplicateCandidateRow[] }>("/api/v1/family/guardians/lists/duplicates"),
        famFetch<{ items: MergeRequestRow[] }>("/api/v1/family/guardians/lists/merges"),
      ]);
      setDuplicates(dRes.items ?? []);
      setMerges(mRes.items ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load duplicate records.");
    } finally {
      setDupLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (tab === "households") void loadHouseholds();
      if (tab === "duplicates") void loadDuplicates();
    });
    return () => {
      active = false;
    };
  }, [tab, loadHouseholds, loadDuplicates]);

  const filteredGuardians = useMemo(() => {
    const q = gSearch.trim().toLowerCase();
    if (!q) return directory.guardians;
    return directory.guardians.filter(
      (g) =>
        g.full_name.toLowerCase().includes(q) ||
        (g.phone ?? "").toLowerCase().includes(q) ||
        (g.email ?? "").toLowerCase().includes(q) ||
        (g.occupation ?? "").toLowerCase().includes(q),
    );
  }, [directory.guardians, gSearch]);

  const householdLabels = useMemo(() => {
    const out: Record<string, string> = {};
    for (const h of households) out[h.id] = h.name;
    return out;
  }, [households]);

  async function onCreateGuardian(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFlash(null);
    const phoneErr = validateIndianPhone(phone);
    if (phoneErr) {
      setError(phoneErr);
      return;
    }
    setBusy(true);
    try {
      await famFetch("/api/v1/family/guardians", {
        method: "POST",
        body: JSON.stringify({
          full_name: fullName.trim(),
          phone: phone.trim() || null,
          email: email.trim() || null,
          occupation: occupation.trim() || null,
        }),
      });
      setFlash(`Created guardian profile for "${fullName.trim()}".`);
      setFullName("");
      setPhone("");
      setEmail("");
      setOccupation("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create guardian.");
    } finally {
      setBusy(false);
    }
  }

  async function onBindUser(e: React.FormEvent) {
    e.preventDefault();
    if (!bindTarget) return;
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      await famFetch(`/api/v1/family/guardians/${bindTarget.id}/bind-user`, {
        method: "POST",
        body: JSON.stringify({ user_id: bindUserId.trim(), proof_note: bindProof.trim() }),
      });
      setFlash(`Bound portal login to ${bindTarget.full_name}.`);
      setBindTarget(null);
      setBindUserId("");
      setBindProof("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not bind portal user.");
    } finally {
      setBusy(false);
    }
  }

  async function onSavePrefs(e: React.FormEvent) {
    e.preventDefault();
    if (!prefsTarget) return;
    if (prefChannels.length === 0) {
      setError("Select at least one communication channel.");
      return;
    }
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      await famFetch(`/api/v1/family/guardians/${prefsTarget.id}/preferences`, {
        method: "PUT",
        body: JSON.stringify({
          channels: prefChannels,
          language: prefLang.trim(),
          quiet_start: prefQuietStart || null,
          quiet_end: prefQuietEnd || null,
          category_optouts: prefOptOuts,
        }),
      });
      setFlash(`Updated communication preferences for ${prefsTarget.full_name}.`);
      setPrefsTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update preferences.");
    } finally {
      setBusy(false);
    }
  }

  async function onCreateHousehold(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      await famFetch("/api/v1/family/guardians/households", {
        method: "POST",
        body: JSON.stringify({ name: hhName.trim() }),
      });
      setFlash(`Created household "${hhName.trim()}".`);
      setHhName("");
      await loadHouseholds();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create household.");
    } finally {
      setBusy(false);
    }
  }

  async function onAddMember(e: React.FormEvent) {
    e.preventDefault();
    if (!memberHouseholdId || !memberTargetId) {
      setError("Select a household and a member to add.");
      return;
    }
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      await famFetch(`/api/v1/family/guardians/households/${memberHouseholdId}/members`, {
        method: "POST",
        body: JSON.stringify(
          memberKind === "student" ? { student_id: memberTargetId } : { guardian_id: memberTargetId },
        ),
      });
      setFlash("Added member to household.");
      setMemberTargetId("");
      await loadHouseholds();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add household member.");
    } finally {
      setBusy(false);
    }
  }

  async function onRemoveMember(id: string) {
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      await famFetch(`/api/v1/family/guardians/household-members/${id}`, { method: "DELETE" });
      setFlash("Removed member from household.");
      await loadHouseholds();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove member.");
    } finally {
      setBusy(false);
    }
  }

  async function onAutoBuildHousehold() {
    if (!autoBuildStudentId) {
      setError("Select a student to auto-build a household from verified links.");
      return;
    }
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      await famFetch(`/api/v1/family/guardians/students/${autoBuildStudentId}/household`, {
        method: "POST",
        body: "{}",
      });
      setFlash("Built household from student's verified guardians and siblings.");
      await loadHouseholds();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not auto-build household.");
    } finally {
      setBusy(false);
    }
  }

  async function onAddRelation(e: React.FormEvent) {
    e.preventDefault();
    if (!relStudentA || !relStudentB || relStudentA === relStudentB) {
      setError("Select two different students.");
      return;
    }
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      await famFetch(`/api/v1/family/guardians/students/${relStudentA}/relations`, {
        method: "POST",
        body: JSON.stringify({ student_b: relStudentB, kind: relKind }),
      });
      setFlash("Linked student family relationship.");
      setRelStudentB("");
      await loadHouseholds();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save student relation.");
    } finally {
      setBusy(false);
    }
  }

  async function onRemoveRelation(studentA: string, studentB: string) {
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      await famFetch(`/api/v1/family/guardians/students/${studentA}/relations/${studentB}`, { method: "DELETE" });
      setFlash("Removed student relation.");
      await loadHouseholds();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove student relation.");
    } finally {
      setBusy(false);
    }
  }

  async function onScanDuplicates() {
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      await famFetch("/api/v1/family/guardians/duplicates/scan", { method: "POST", body: "{}" });
      setFlash("Duplicate scan completed.");
      await loadDuplicates();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Duplicate scan failed.");
    } finally {
      setBusy(false);
    }
  }

  async function onDismissDuplicate(id: string) {
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      await famFetch(`/api/v1/family/guardians/duplicates/${id}/dismiss`, { method: "POST", body: "{}" });
      setFlash("Dismissed duplicate candidate.");
      await loadDuplicates();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not dismiss candidate.");
    } finally {
      setBusy(false);
    }
  }

  async function onRequestMerge(e: React.FormEvent) {
    e.preventDefault();
    if (!mergeSurvivor || !mergeTarget || mergeSurvivor === mergeTarget) {
      setError("Select two different records to merge.");
      return;
    }
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      await famFetch("/api/v1/family/guardians/merges", {
        method: "POST",
        body: JSON.stringify({
          kind: mergeKind,
          survivor_id: mergeSurvivor,
          merged_id: mergeTarget,
          reason: mergeReason.trim(),
        }),
      });
      setFlash("Merge request submitted for Principal maker-checker approval.");
      setMergeSurvivor("");
      setMergeTarget("");
      setMergeReason("");
      await loadDuplicates();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit merge request.");
    } finally {
      setBusy(false);
    }
  }

  async function onDecideMerge(id: string, decision: "approve" | "reject") {
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      await famFetch(`/api/v1/family/guardians/merges/${id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      setFlash(`Merge request ${decision === "approve" ? "approved" : "rejected"}.`);
      await loadDuplicates();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not decide merge request.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <SegmentedTabs<TabId>
        ariaLabel="Guardian and household sections"
        value={tab}
        onChange={(next) => {
          setTab(next);
          setError(null);
          setFlash(null);
        }}
        items={[
          { id: "guardians", label: "Guardian profiles", icon: <Users className="h-4 w-4" />, count: directory.guardians.length },
          { id: "households", label: "Households & siblings", icon: <Home className="h-4 w-4" />, count: households.length || undefined },
          { id: "duplicates", label: "Duplicates & merges", icon: <GitMerge className="h-4 w-4" />, count: duplicates.filter((d) => d.status === "open").length || undefined },
        ]}
      />

      {flash ? (
        <FamilyAlert tone="success" onDismiss={() => setFlash(null)}>
          {flash}
        </FamilyAlert>
      ) : null}
      {error ? (
        <FamilyAlert tone="error" onDismiss={() => setError(null)}>
          {error}
        </FamilyAlert>
      ) : null}

      {/* TAB 1: GUARDIANS */}
      {tab === "guardians" ? (
        <div className="space-y-6">
          <FamilyCard
            title="Add parent or guardian profile"
            subtitle="Create a verified directory record before linking to one or more children."
            icon={<UserPlus className="h-4 w-4" />}
          >
            <form onSubmit={onCreateGuardian} className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
              <FamilyField label="Full name">
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Asha Verma"
                  minLength={2}
                  maxLength={120}
                  className={m4Input}
                  required
                />
              </FamilyField>
              <FamilyField label="Mobile (+91…)">
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+919876543210"
                  className={m4Input}
                />
              </FamilyField>
              <FamilyField label="Email">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="parent@example.com"
                  className={m4Input}
                />
              </FamilyField>
              <FamilyField label="Occupation">
                <input
                  type="text"
                  value={occupation}
                  onChange={(e) => setOccupation(e.target.value)}
                  placeholder="Architect"
                  maxLength={80}
                  className={m4Input}
                />
              </FamilyField>
              <button type="submit" disabled={busy} className={m4BtnPrimary}>
                <Plus className="h-4 w-4" />
                {busy ? "Saving…" : "Create guardian"}
              </button>
            </form>
          </FamilyCard>

          <FamilyCard
            title="Guardian directory"
            subtitle="Search guardians, configure communication preferences, or bind a parent portal login account."
            icon={<Users className="h-4 w-4" />}
          >
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative sm:max-w-xs sm:flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={gSearch}
                  onChange={(e) => setGSearch(e.target.value)}
                  placeholder="Search name, phone, email…"
                  className={`${m4Input} pl-10`}
                />
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                Showing {filteredGuardians.length} of {directory.guardians.length} guardians
              </span>
            </div>

            {filteredGuardians.length === 0 ? (
              <FamilyEmpty
                icon={<Users className="h-5 w-5" />}
                title="No guardians match this search"
                description="Add a guardian profile above to begin linking children and households."
              />
            ) : (
              <FamilyTable head={["Guardian", "Contact", "Portal account", "Status", "Actions"]}>
                {filteredGuardians.map((g) => (
                  <tr key={g.id} className="transition-colors hover:bg-slate-50/75">
                    <FamilyTd>
                      <div className="font-semibold text-adm-navy">{g.full_name}</div>
                      {g.occupation ? <div className="mt-0.5 text-xs text-slate-500">{g.occupation}</div> : null}
                    </FamilyTd>
                    <FamilyTd className="text-xs text-slate-600">
                      <div>{g.phone ?? "No phone"}</div>
                      <div className="text-slate-400">{g.email ?? "No email"}</div>
                    </FamilyTd>
                    <FamilyTd>
                      {g.user_id ? (
                        <StatusPill tone="ok">Bound</StatusPill>
                      ) : (
                        <StatusPill tone="neutral" dot={false}>
                          Unbound
                        </StatusPill>
                      )}
                    </FamilyTd>
                    <FamilyTd>
                      <StatusPill tone={g.status === "active" ? "ok" : "neutral"}>{g.status}</StatusPill>
                    </FamilyTd>
                    <FamilyTd>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPrefsTarget(g)}
                          className={m4BtnGhost}
                        >
                          <Bell className="h-3.5 w-3.5" />
                          Comms prefs
                        </button>
                        {principal && !g.user_id ? (
                          <button
                            type="button"
                            onClick={() => {
                              setBindTarget(g);
                              setBindUserId("");
                              setBindProof("");
                            }}
                            className={m4BtnGold}
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            Bind login
                          </button>
                        ) : null}
                      </div>
                    </FamilyTd>
                  </tr>
                ))}
              </FamilyTable>
            )}
          </FamilyCard>
        </div>
      ) : null}

      {/* TAB 2: HOUSEHOLDS & SIBLINGS */}
      {tab === "households" ? (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <FamilyCard
              title="Create household"
              subtitle="Group multiple children and guardians into a shared family profile."
              icon={<Home className="h-4 w-4" />}
            >
              <form onSubmit={onCreateHousehold} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <FamilyField label="Household name">
                    <input
                      type="text"
                      value={hhName}
                      onChange={(e) => setHhName(e.target.value)}
                      placeholder="Verma Family"
                      minLength={2}
                      maxLength={120}
                      className={m4Input}
                      required
                    />
                  </FamilyField>
                </div>
                <button type="submit" disabled={busy} className={m4BtnPrimary}>
                  <Plus className="h-4 w-4" />
                  Create
                </button>
              </form>

              <div className="mt-4 border-t border-slate-100 pt-4">
                <div className="mb-2 text-xs font-semibold text-slate-700">Auto-build from student links</div>
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                  <select
                    value={autoBuildStudentId}
                    onChange={(e) => setAutoBuildStudentId(e.target.value)}
                    className={`${m4Input} flex-1`}
                    aria-label="Select student to auto-build household"
                  >
                    <option value="">Select student…</option>
                    {directory.students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {directory.studentLabels[s.id]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void onAutoBuildHousehold()}
                    disabled={busy || !autoBuildStudentId}
                    className={m4BtnGold}
                  >
                    <Sparkles className="h-4 w-4" />
                    Auto-build
                  </button>
                </div>
              </div>
            </FamilyCard>

            <FamilyCard
              title="Add member to household"
              subtitle="Attach students or guardians to an existing household."
              icon={<UserPlus className="h-4 w-4" />}
            >
              <form onSubmit={onAddMember} className="space-y-3.5">
                <FamilyField label="Household">
                  <select
                    value={memberHouseholdId}
                    onChange={(e) => setMemberHouseholdId(e.target.value)}
                    className={m4Input}
                    required
                  >
                    <option value="">Select household…</option>
                    {households.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </FamilyField>
                <div className="grid gap-3 sm:grid-cols-3">
                  <FamilyField label="Member type">
                    <select
                      value={memberKind}
                      onChange={(e) => {
                        setMemberKind(e.target.value as "student" | "guardian");
                        setMemberTargetId("");
                      }}
                      className={m4Input}
                    >
                      <option value="student">Student</option>
                      <option value="guardian">Guardian</option>
                    </select>
                  </FamilyField>
                  <div className="sm:col-span-2">
                    <FamilyField label={memberKind === "student" ? "Student" : "Guardian"}>
                      <select
                        value={memberTargetId}
                        onChange={(e) => setMemberTargetId(e.target.value)}
                        className={m4Input}
                        required
                      >
                        <option value="">Select {memberKind}…</option>
                        {memberKind === "student"
                          ? directory.students.map((s) => (
                              <option key={s.id} value={s.id}>
                                {directory.studentLabels[s.id]}
                              </option>
                            ))
                          : directory.guardians.map((g) => (
                              <option key={g.id} value={g.id}>
                                {directory.guardianLabels[g.id]}
                              </option>
                            ))}
                      </select>
                    </FamilyField>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button type="submit" disabled={busy} className={m4BtnPrimary}>
                    Add member
                  </button>
                </div>
              </form>
            </FamilyCard>
          </div>

          <FamilyCard
            title="Household directory & members"
            icon={<Home className="h-4 w-4" />}
            action={
              <button type="button" onClick={() => void loadHouseholds()} className={m4BtnGhost} disabled={hhLoading}>
                <RefreshCw className={`h-4 w-4 ${hhLoading ? "animate-spin" : ""}`} />
                Refresh
              </button>
            }
          >
            {hhLoading ? (
              <FamilySkeleton rows={3} />
            ) : members.length === 0 ? (
              <FamilyEmpty
                icon={<Home className="h-5 w-5" />}
                title="No household members recorded yet"
                description="Create a household or use Auto-build above to group siblings and guardians."
              />
            ) : (
              <FamilyTable head={["Household", "Role", "Member", "Added", "Actions"]}>
                {members.map((m) => (
                  <tr key={m.id} className="transition-colors hover:bg-slate-50/75">
                    <FamilyTd className="font-semibold text-adm-navy">
                      {labelOf(householdLabels, m.household_id)}
                    </FamilyTd>
                    <FamilyTd>
                      <StatusPill tone={m.student_id ? "gold" : "navy"}>
                        {m.student_id ? "Student" : "Guardian"}
                      </StatusPill>
                    </FamilyTd>
                    <FamilyTd className="text-sm text-slate-700">
                      {m.student_id
                        ? labelOf(directory.studentLabels, m.student_id)
                        : labelOf(directory.guardianLabels, m.guardian_id)}
                    </FamilyTd>
                    <FamilyTd className="text-xs text-slate-500">{formatDateTime(m.created_at)}</FamilyTd>
                    <FamilyTd>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onRemoveMember(m.id)}
                        className={m4BtnDanger}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </FamilyTd>
                  </tr>
                ))}
              </FamilyTable>
            )}
          </FamilyCard>

          <FamilyCard
            title="Multiple children & sibling relations"
            subtitle="Record sibling, twin, step-sibling, and cousin links across enrolled students."
            icon={<Users className="h-4 w-4" />}
          >
            <form onSubmit={onAddRelation} className="mb-5 grid gap-3 sm:grid-cols-4 sm:items-end">
              <FamilyField label="Student A">
                <select value={relStudentA} onChange={(e) => setRelStudentA(e.target.value)} className={m4Input} required>
                  <option value="">Select student…</option>
                  {directory.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {directory.studentLabels[s.id]}
                    </option>
                  ))}
                </select>
              </FamilyField>
              <FamilyField label="Relation">
                <select
                  value={relKind}
                  onChange={(e) => setRelKind(e.target.value as (typeof FAM_STUDENT_RELATIONS)[number])}
                  className={m4Input}
                >
                  {FAM_STUDENT_RELATIONS.map((k) => (
                    <option key={k} value={k}>
                      {humanize(k)}
                    </option>
                  ))}
                </select>
              </FamilyField>
              <FamilyField label="Student B">
                <select value={relStudentB} onChange={(e) => setRelStudentB(e.target.value)} className={m4Input} required>
                  <option value="">Select sibling…</option>
                  {directory.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {directory.studentLabels[s.id]}
                    </option>
                  ))}
                </select>
              </FamilyField>
              <button type="submit" disabled={busy} className={m4BtnPrimary}>
                <Plus className="h-4 w-4" />
                Link students
              </button>
            </form>

            {relations.length === 0 ? (
              <FamilyEmpty icon={<Users className="h-5 w-5" />} title="No student relations linked yet" />
            ) : (
              <FamilyTable head={["Student A", "Relation", "Student B", "Actions"]}>
                {relations.map((r) => (
                  <tr key={r.id} className="transition-colors hover:bg-slate-50/75">
                    <FamilyTd className="font-medium text-adm-navy">
                      {labelOf(directory.studentLabels, r.student_a)}
                    </FamilyTd>
                    <FamilyTd>
                      <StatusPill tone="neutral">{humanize(r.kind)}</StatusPill>
                    </FamilyTd>
                    <FamilyTd className="font-medium text-adm-navy">
                      {labelOf(directory.studentLabels, r.student_b)}
                    </FamilyTd>
                    <FamilyTd>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onRemoveRelation(r.student_a, r.student_b)}
                        className={m4BtnDanger}
                      >
                        Remove
                      </button>
                    </FamilyTd>
                  </tr>
                ))}
              </FamilyTable>
            )}
          </FamilyCard>
        </div>
      ) : null}

      {/* TAB 3: DUPLICATES & MERGES */}
      {tab === "duplicates" ? (
        <div className="space-y-6">
          <FamilyCard
            title="Duplicate guardian & household candidates"
            subtitle="Scan for potential duplicate profiles and dismiss false matches or submit a maker-checker merge."
            icon={<GitMerge className="h-4 w-4" />}
            action={
              <>
                <button type="button" onClick={() => void loadDuplicates()} className={m4BtnGhost} disabled={dupLoading}>
                  <RefreshCw className={`h-4 w-4 ${dupLoading ? "animate-spin" : ""}`} />
                  Refresh
                </button>
                <button type="button" onClick={() => void onScanDuplicates()} className={m4BtnPrimary} disabled={busy}>
                  <Sparkles className="h-4 w-4" />
                  Run duplicate scan
                </button>
              </>
            }
          >
            {dupLoading ? (
              <FamilySkeleton rows={3} />
            ) : duplicates.length === 0 ? (
              <FamilyEmpty
                icon={<CheckCircle2 className="h-5 w-5 text-emerald-600" />}
                title="No duplicate candidates detected"
                description="Run a duplicate scan whenever new guardians or households are imported."
              />
            ) : (
              <FamilyTable head={["Kind", "Candidate A", "Candidate B", "Score", "Status", "Actions"]}>
                {duplicates.map((d) => {
                  const map = d.kind === "guardian" ? directory.guardianLabels : householdLabels;
                  return (
                    <tr key={d.id} className="transition-colors hover:bg-slate-50/75">
                      <FamilyTd className="capitalize text-xs font-semibold text-adm-navy">{d.kind}</FamilyTd>
                      <FamilyTd className="text-xs text-slate-700">{labelOf(map, d.left_id)}</FamilyTd>
                      <FamilyTd className="text-xs text-slate-700">{labelOf(map, d.right_id)}</FamilyTd>
                      <FamilyTd>
                        <StatusPill tone={d.score >= 80 ? "bad" : "warn"}>{d.score}%</StatusPill>
                      </FamilyTd>
                      <FamilyTd>
                        <StatusPill tone={d.status === "open" ? "warn" : "neutral"}>{d.status}</StatusPill>
                      </FamilyTd>
                      <FamilyTd>
                        {d.status === "open" ? (
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setMergeKind(d.kind === "household" ? "household" : "guardian");
                                setMergeSurvivor(d.left_id);
                                setMergeTarget(d.right_id);
                                setMergeReason(`Duplicate match score ${d.score}%`);
                              }}
                              className={m4BtnGold}
                            >
                              Prepare merge
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onDismissDuplicate(d.id)}
                              className={m4BtnGhost}
                            >
                              Dismiss
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Closed</span>
                        )}
                      </FamilyTd>
                    </tr>
                  );
                })}
              </FamilyTable>
            )}
          </FamilyCard>

          <FamilyCard
            title="Request & approve merges"
            subtitle="Staff submit merge requests; a Principal (different from the requester) approves or rejects."
            icon={<GitMerge className="h-4 w-4" />}
          >
            <form onSubmit={onRequestMerge} className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
              <FamilyField label="Entity kind">
                <select
                  value={mergeKind}
                  onChange={(e) => {
                    setMergeKind(e.target.value as "guardian" | "household");
                    setMergeSurvivor("");
                    setMergeTarget("");
                  }}
                  className={m4Input}
                >
                  <option value="guardian">Guardian</option>
                  <option value="household">Household</option>
                </select>
              </FamilyField>
              <FamilyField label="Survivor (keep)">
                <select value={mergeSurvivor} onChange={(e) => setMergeSurvivor(e.target.value)} className={m4Input} required>
                  <option value="">Select record…</option>
                  {mergeKind === "guardian"
                    ? directory.guardians.map((g) => (
                        <option key={g.id} value={g.id}>
                          {directory.guardianLabels[g.id]}
                        </option>
                      ))
                    : households.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}
                        </option>
                      ))}
                </select>
              </FamilyField>
              <FamilyField label="Duplicate (merge into survivor)">
                <select value={mergeTarget} onChange={(e) => setMergeTarget(e.target.value)} className={m4Input} required>
                  <option value="">Select record…</option>
                  {mergeKind === "guardian"
                    ? directory.guardians.map((g) => (
                        <option key={g.id} value={g.id}>
                          {directory.guardianLabels[g.id]}
                        </option>
                      ))
                    : households.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}
                        </option>
                      ))}
                </select>
              </FamilyField>
              <FamilyField label="Reason (min 3 chars)">
                <input
                  type="text"
                  value={mergeReason}
                  onChange={(e) => setMergeReason(e.target.value)}
                  minLength={3}
                  placeholder="Verified same phone & ID"
                  className={m4Input}
                  required
                />
              </FamilyField>
              <button type="submit" disabled={busy} className={m4BtnPrimary}>
                Request merge
              </button>
            </form>

            {merges.length === 0 ? (
              <FamilyEmpty icon={<GitMerge className="h-5 w-5" />} title="No merge requests recorded" />
            ) : (
              <FamilyTable head={["Kind", "Survivor", "Merged", "Reason", "Status", "Actions"]}>
                {merges.map((m) => {
                  const map = m.kind === "guardian" ? directory.guardianLabels : householdLabels;
                  return (
                    <tr key={m.id} className="transition-colors hover:bg-slate-50/75">
                      <FamilyTd className="capitalize text-xs font-semibold text-adm-navy">{m.kind}</FamilyTd>
                      <FamilyTd className="text-xs text-slate-700">{labelOf(map, m.survivor_id)}</FamilyTd>
                      <FamilyTd className="text-xs text-slate-700">{labelOf(map, m.merged_id)}</FamilyTd>
                      <FamilyTd className="text-xs text-slate-500">{m.reason}</FamilyTd>
                      <FamilyTd>
                        <StatusPill tone={m.status === "approved" ? "ok" : m.status === "rejected" ? "bad" : "warn"}>
                          {m.status}
                        </StatusPill>
                      </FamilyTd>
                      <FamilyTd>
                        {principal && m.status === "pending" ? (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onDecideMerge(m.id, "approve")}
                              className={m4BtnGold}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onDecideMerge(m.id, "reject")}
                              className={m4BtnDanger}
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {m.status === "pending" ? "Principal approval required" : "Decided"}
                          </span>
                        )}
                      </FamilyTd>
                    </tr>
                  );
                })}
              </FamilyTable>
            )}
          </FamilyCard>
        </div>
      ) : null}

      {/* BIND PORTAL USER MODAL */}
      {bindTarget ? (
        <FamilyModal
          title={`Bind login for ${bindTarget.full_name}`}
          subtitle="Link this guardian profile to an authenticated parent portal user UUID (Principal-only)."
          onClose={() => setBindTarget(null)}
        >
          <form onSubmit={onBindUser} className="space-y-4">
            <FamilyField label="Auth User UUID">
              <input
                type="text"
                value={bindUserId}
                onChange={(e) => setBindUserId(e.target.value)}
                placeholder="00000000-0000-4000-8000-000000000000"
                className={`${m4Input} font-mono`}
                required
              />
            </FamilyField>
            <FamilyField label="Verification proof note (min 5 chars)">
              <input
                type="text"
                value={bindProof}
                onChange={(e) => setBindProof(e.target.value)}
                minLength={5}
                placeholder="Verified school ID & mobile OTP in office"
                className={m4Input}
                required
              />
            </FamilyField>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setBindTarget(null)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={busy} className={m4BtnPrimary}>
                Bind portal account
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* COMMS PREFERENCES MODAL */}
      {prefsTarget ? (
        <FamilyModal
          title={`Communication preferences · ${prefsTarget.full_name}`}
          subtitle="Emergency notices cannot be opted out. Quiet hours suppress non-urgent dispatches."
          onClose={() => setPrefsTarget(null)}
        >
          <form onSubmit={onSavePrefs} className="space-y-4">
            <div>
              <div className="mb-2 text-xs font-semibold text-slate-700">Preferred channels</div>
              <div className="flex flex-wrap gap-2">
                {FAM_CHANNELS.map((ch) => {
                  const checked = prefChannels.includes(ch);
                  return (
                    <label
                      key={ch}
                      className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium ${
                        checked
                          ? "border-adm-navy bg-adm-navy/5 text-adm-navy"
                          : "border-slate-200 bg-white text-slate-600"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setPrefChannels((prev) =>
                            e.target.checked ? [...prev, ch] : prev.filter((x) => x !== ch),
                          )
                        }
                        className="accent-adm-navy"
                      />
                      {humanize(ch)}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <FamilyField label="Language tag">
                <input
                  type="text"
                  value={prefLang}
                  onChange={(e) => setPrefLang(e.target.value)}
                  placeholder="en"
                  className={m4Input}
                  required
                />
              </FamilyField>
              <FamilyField label="Quiet start (HH:MM)">
                <input
                  type="time"
                  value={prefQuietStart}
                  onChange={(e) => setPrefQuietStart(e.target.value)}
                  className={m4Input}
                />
              </FamilyField>
              <FamilyField label="Quiet end (HH:MM)">
                <input
                  type="time"
                  value={prefQuietEnd}
                  onChange={(e) => setPrefQuietEnd(e.target.value)}
                  className={m4Input}
                />
              </FamilyField>
            </div>

            <div>
              <div className="mb-2 text-xs font-semibold text-slate-700">Category opt-outs (optional)</div>
              <div className="flex flex-wrap gap-1.5">
                {OPT_OUT_CATEGORIES.map((cat) => {
                  const checked = prefOptOuts.includes(cat);
                  return (
                    <label
                      key={cat}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setPrefOptOuts((prev) =>
                            e.target.checked ? [...prev, cat] : prev.filter((x) => x !== cat),
                          )
                        }
                        className="accent-adm-navy"
                      />
                      {humanize(cat)}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setPrefsTarget(null)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={busy} className={m4BtnPrimary}>
                Save preferences
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}
    </div>
  );
}
