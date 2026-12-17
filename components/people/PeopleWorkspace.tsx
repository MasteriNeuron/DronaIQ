"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Badge, Card, Empty, Table, Td, btnGhost, btnGold, btnPrimary, inputCls } from "@/components/admin/ui";
import { ClassesTab } from "./ClassesTab";
import { IntakeQueue } from "./IntakeQueue";

/**
 * Students, staff and invitations for the school console. Every call goes to /api/v1 (permission, school and plugin
 * are re-checked there); `x-tenant-id` only picks between schools the user really belongs to.
 */
type Tab = "students" | "classes" | "details" | "staff" | "invitations";
type Perms = { studentsWrite: boolean; staffRead: boolean; staffWrite: boolean; invite: boolean; setupClasses: boolean; intake: boolean; approveIntake: boolean };
type Section = { id: string; label: string };
type Student = { id: string; admission_no: string; full_name: string; class_label?: string | null; section?: string | null; status: string; enrollment?: { section_id?: string; roll_no?: number | null } | null };
type Staff = { id: string; employee_code: string; full_name: string; email: string | null; phone: string | null; designation: string | null; staff_category: string; status: string; user_id?: string | null };
type Invite = { id: string; email: string | null; phone: string | null; role: string; status: string; expires_at: string; created_at: string };
type Issued = { link: string; who: string; role: string; phone?: string | null; email?: string | null };

const ROLE_LABEL: Record<string, string> = { principal: "Principal", admin_staff: "Admin staff", accountant: "Accountant", teacher: "Teacher", parent: "Parent", student: "Student" };
const ERR: Record<string, string> = {
  forbidden: "Your role can't do this.", conflict: "That already exists (for example, the same admission number or employee code).", not_found: "Not found. Refresh and try again.",
  section_full: "That section is full.", tenant_required: "Choose your school again from the dashboard.", unauthenticated: "Please sign in again.", server_error: "Something went wrong. Please try again.",
  invalid_json: "Please check the form.", gone: "That invitation has expired or was already used.",
};

function useApi(tenantId: string) {
  return useCallback(async <T,>(path: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string }> => {
    try {
      const res = await fetch(path, { ...init, cache: "no-store", headers: { "Content-Type": "application/json", "x-tenant-id": tenantId, ...(init?.headers ?? {}) } });
      const body = (await res.json().catch(() => ({}))) as { error?: string; issues?: { path: string; message: string }[] } & T;
      if (res.ok) return { ok: true, data: body as T };
      const issue = body.issues?.[0];
      return { ok: false, error: issue ? `${issue.path ? `${issue.path.split(".").pop()!.replace(/_/g, " ")}: ` : ""}${issue.message}` : ERR[body.error ?? ""] ?? "Something went wrong. Please try again." };
    } catch {
      return { ok: false, error: "You seem to be offline. Please check your connection." };
    }
  }, [tenantId]);
}

const Label = ({ text, children, hint }: { text: string; children: ReactNode; hint?: string }) => (
  <label className="block text-sm font-medium text-adm-ink">{text}<span className="mt-1 block">{children}</span>{hint ? <span className="mt-0.5 block text-xs font-normal text-adm-mute">{hint}</span> : null}</label>
);
const Msg = ({ ok, text }: { ok: boolean; text: string }) => <p role={ok ? "status" : "alert"} className={`rounded-lg px-3 py-2 text-sm ${ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{text}</p>;

function InviteLink({ issued, school, onDone }: { issued: Issued; school: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `${school} has invited you to DronaIQ as ${ROLE_LABEL[issued.role] ?? issued.role}. Open this link to sign in or create your account (valid for 7 days): ${issued.link}`;
  const wa = issued.phone ? `https://wa.me/${issued.phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`;
  return (
    <div className="space-y-3 rounded-xl border border-adm-gold/50 bg-amber-50/60 p-4" role="status">
      <p className="text-sm font-semibold text-adm-navy">Invitation ready for {issued.who}</p>
      <p className="text-xs text-adm-mute">This link is shown only once. Send it now; it works for 7 days and only once.</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="max-w-full flex-1 truncate rounded-md border border-adm-line bg-white px-2 py-1.5 text-xs">{issued.link}</code>
        <button type="button" className={btnGhost} onClick={() => { void navigator.clipboard?.writeText(issued.link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>{copied ? "Copied" : "Copy link"}</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <a className={btnGold} href={wa} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>
        {issued.email ? <a className={btnGhost} href={`mailto:${issued.email}?subject=${encodeURIComponent(`Your ${school} DronaIQ invitation`)}&body=${encodeURIComponent(text)}`}>Send by email</a> : null}
        <button type="button" className={btnGhost} onClick={onDone}>Done</button>
      </div>
    </div>
  );
}

export function PeopleWorkspace({ tenantId, schoolName, perms, initialTab }: { tenantId: string; schoolName: string; perms: Perms; initialTab: Tab }) {
  const api = useApi(tenantId);
  const tabs: Tab[] = ["students", "classes", ...(perms.intake ? (["details"] as Tab[]) : []), ...(perms.staffRead ? (["staff"] as Tab[]) : []), ...(perms.invite ? (["invitations"] as Tab[]) : [])];
  const [tab, setTab] = useState<Tab>(tabs.includes(initialTab) ? initialTab : "students");
  const [issued, setIssued] = useState<Issued | null>(null);

  const invite = useCallback(async (input: { role: string; email?: string | null; phone?: string | null; target_entity_type?: "staff" | "guardian" | "student" | null; target_entity_id?: string | null }, who: string): Promise<string | null> => {
    const body = { role: input.role, ...(input.email ? { email: input.email } : {}), ...(input.phone ? { phone: input.phone } : {}), target_entity_type: input.target_entity_type ?? null, target_entity_id: input.target_entity_id ?? null };
    const r = await api<{ token: string }>("/api/v1/invitations", { method: "POST", body: JSON.stringify(body) });
    if (!r.ok) return r.error;
    setIssued({ link: `${window.location.origin}/invite?token=${encodeURIComponent(r.data.token)}`, who, role: input.role, phone: input.phone, email: input.email });
    return null;
  }, [api]);

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="People" className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold ${tab === t ? "bg-adm-navy text-white" : "border border-adm-line bg-white text-adm-ink hover:bg-adm-canvas"}`}>
            {t === "students" ? "Students" : t === "classes" ? "Classes & sections" : t === "details" ? "Student details" : t === "staff" ? "Staff" : "Invitations"}
          </button>
        ))}
      </div>
      {issued ? <InviteLink issued={issued} school={schoolName} onDone={() => setIssued(null)} /> : null}
      {tab === "students" && <StudentsTab api={api} perms={perms} invite={invite} />}
      {tab === "classes" && <ClassesTab api={api} canEdit={perms.setupClasses} />}
      {tab === "details" && <IntakeQueue tenantId={tenantId} canApprove={perms.approveIntake} />}
      {tab === "staff" && <StaffTab api={api} perms={perms} invite={invite} />}
      {tab === "invitations" && <InvitationsTab api={api} invite={invite} issuedKey={issued?.link ?? ""} />}
    </div>
  );
}

type Api = ReturnType<typeof useApi>;
type InviteFn = (input: { role: string; email?: string | null; phone?: string | null; target_entity_type?: "staff" | "guardian" | "student" | null; target_entity_id?: string | null }, who: string) => Promise<string | null>;

function useSections(api: Api) {
  const [state, setState] = useState<{ loading: boolean; sessionId: string | null; sections: Section[] }>({ loading: true, sessionId: null, sections: [] });
  const load = useCallback(async () => {
    const [ss, cls, sec] = await Promise.all([
      api<{ items: { id: string; name: string; status?: string; is_active?: boolean }[] }>("/api/v1/academics/sessions?limit=50"),
      api<{ items: { id: string; name: string; sort_order?: number }[] }>("/api/v1/academics/classes?limit=200"),
      api<{ items: { id: string; name: string; class_id: string }[] }>("/api/v1/academics/sections?limit=200"),
    ]);
    const sessions = ss.ok ? ss.data.items : [];
    const active = sessions.find((s) => s.is_active || s.status === "active") ?? sessions[0];
    const classes = new Map((cls.ok ? cls.data.items : []).map((c) => [c.id, c]));
    const sections = (sec.ok ? sec.data.items : [])
      .map((s) => ({ id: s.id, label: `${classes.get(s.class_id)?.name ?? "Class"} – ${s.name}`, order: classes.get(s.class_id)?.sort_order ?? 0 }))
      .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
      .map(({ id, label }) => ({ id, label }));
    setState({ loading: false, sessionId: active?.id ?? null, sections });
  }, [api]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount (and after an invitation is issued)
  useEffect(() => { void load(); }, [load]);
  return { ...state, reload: load };
}

function StudentsTab({ api, perms, invite }: { api: Api; perms: Perms; invite: InviteFn }) {
  const acad = useSections(api);
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Student[] | null>(null);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [last, setLast] = useState<{ name: string; guardianId: string; guardianName: string; phone: string; email: string } | null>(null);
  const sectionLabel = useMemo(() => new Map(acad.sections.map((s) => [s.id, s.label])), [acad.sections]);

  const load = useCallback(async (query = "") => {
    const r = await api<{ items: Student[]; total: number }>(`/api/v1/students?limit=100${query ? `&q=${encodeURIComponent(query)}` : ""}`);
    if (r.ok) { setRows(r.data.items); setTotal(r.data.total); setErr(""); } else { setRows([]); setErr(r.error); }
  }, [api]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount (and after an invitation is issued)
  useEffect(() => { void load(); }, [load]);

  async function seed() {
    setSeeding(true);
    const r = await api("/api/v1/academics/seed-default", { method: "POST", body: "{}" });
    setSeeding(false);
    if (!r.ok) setErr(r.error); else void acad.reload();
  }

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => String(f.get(k) ?? "").trim();
    const section = s("section_id");
    const body = {
      student: { admission_no: s("admission_no"), full_name: s("full_name"), dob: s("dob") || null, gender: s("gender") || null },
      guardian: { full_name: s("g_name"), relationship: s("g_rel") || "other", ...(s("g_phone") ? { phone: s("g_phone") } : {}), ...(s("g_email") ? { email: s("g_email") } : {}) },
      ...(section && acad.sessionId ? { enrollment: { academic_session_id: acad.sessionId, section_id: section, roll_no: s("roll_no") ? Number(s("roll_no")) : null } } : {}),
    };
    const r = await api<{ student: { full_name: string }; guardian_id: string }>("/api/v1/students", { method: "POST", body: JSON.stringify(body) });
    if (!r.ok) { setErr(r.error); return; }
    setErr("");
    setLast({ name: r.data.student.full_name, guardianId: r.data.guardian_id, guardianName: s("g_name"), phone: s("g_phone"), email: s("g_email") });
    setAdding(false);
    void load(q);
  }

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <form onSubmit={(e) => { e.preventDefault(); void load(q); }} className="flex flex-1 gap-2">
          <label className="sr-only" htmlFor="stu-q">Search students</label>
          <input id="stu-q" className={`${inputCls} max-w-xs`} placeholder="Search name or admission no." value={q} onChange={(e) => setQ(e.target.value)} />
          <button className={btnGhost} type="submit">Search</button>
        </form>
        {perms.studentsWrite ? <button type="button" className={btnPrimary} onClick={() => setAdding((v) => !v)}>{adding ? "Close" : "Add student"}</button> : null}
      </div>

      {!acad.loading && acad.sections.length === 0 ? (
        <div className="mb-4 rounded-lg border border-adm-line bg-adm-canvas p-4 text-sm">
          <p className="font-semibold text-adm-navy">Classes are not set up yet</p>
          <p className="mt-1 text-adm-mute">Create the standard Indian K-12 structure (Nursery to Class 12, sections A and B, this academic year) in one click. You can rename or add sections later.</p>
          {perms.setupClasses ? <button type="button" className={`${btnGold} mt-3`} disabled={seeding} onClick={() => void seed()}>{seeding ? "Setting up…" : "Set up classes"}</button> : <p className="mt-2 text-xs text-adm-mute">Ask your principal to set up classes.</p>}
        </div>
      ) : null}

      {err ? <div className="mb-3"><Msg ok={false} text={err} /></div> : null}
      {last ? (
        <div className="mb-3 space-y-2">
          <Msg ok text={`${last.name} has been added.`} />
          {perms.invite && (last.phone || last.email) ? (
            <button type="button" className={btnGold} onClick={async () => { const e = await invite({ role: "parent", email: last.email || null, phone: last.phone || null, target_entity_type: "guardian", target_entity_id: last.guardianId }, `${last.guardianName} (parent of ${last.name})`); if (e) setErr(e); else setLast(null); }}>
              Invite {last.guardianName || "the parent"} to the Parent Portal
            </button>
          ) : null}
        </div>
      ) : null}

      {adding ? (
        <form onSubmit={add} className="mb-5 grid gap-4 rounded-xl border border-adm-line p-4 sm:grid-cols-2">
          <p className="text-sm font-semibold text-adm-navy sm:col-span-2">Student</p>
          <Label text="Full name"><input name="full_name" required maxLength={120} className={inputCls} autoComplete="off" /></Label>
          <Label text="Admission no." hint="Letters, digits, / - _"><input name="admission_no" required maxLength={32} className={inputCls} /></Label>
          <Label text="Date of birth"><input name="dob" type="date" className={inputCls} /></Label>
          <Label text="Gender"><select name="gender" className={inputCls} defaultValue=""><option value="">Not recorded</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></select></Label>
          <Label text="Class and section" hint={acad.sessionId ? undefined : "Set up classes first to enrol the student"}>
            <select name="section_id" className={inputCls} defaultValue="" disabled={!acad.sessionId}><option value="">Enrol later</option>{acad.sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
          </Label>
          <Label text="Roll no. (optional)"><input name="roll_no" type="number" min={1} max={9999} className={inputCls} /></Label>
          <p className="pt-2 text-sm font-semibold text-adm-navy sm:col-span-2">Parent or guardian</p>
          <Label text="Name"><input name="g_name" required maxLength={120} className={inputCls} /></Label>
          <Label text="Relationship"><select name="g_rel" className={inputCls} defaultValue="mother"><option value="mother">Mother</option><option value="father">Father</option><option value="legal_guardian">Legal guardian</option><option value="other">Other</option></select></Label>
          <Label text="Mobile" hint="Mobile or email is required"><input name="g_phone" type="tel" inputMode="tel" className={inputCls} placeholder="98765 43210" /></Label>
          <Label text="Email"><input name="g_email" type="email" className={inputCls} /></Label>
          <div className="sm:col-span-2"><button type="submit" className={btnPrimary}>Save student</button></div>
        </form>
      ) : null}

      {rows === null ? <p className="text-sm text-adm-mute">Loading…</p> : rows.length === 0 ? <Empty>{q ? "No students match that search." : "No students yet. Add your first student above, or import them in bulk."}</Empty> : (
        <>
          <Table head={["Admission no.", "Name", "Class", "Roll", "Status"]}>
            {rows.map((s) => (
              <tr key={s.id}>
                <Td><span className="font-mono text-xs">{s.admission_no}</span></Td>
                <Td><span className="font-medium">{s.full_name}</span></Td>
                <Td>{(s.enrollment?.section_id && sectionLabel.get(s.enrollment.section_id)) || [s.class_label, s.section].filter(Boolean).join(" – ") || <span className="text-adm-mute">Not enrolled</span>}</Td>
                <Td>{s.enrollment?.roll_no ?? "—"}</Td>
                <Td><Badge tone={s.status === "active" ? "ok" : "neutral"}>{s.status}</Badge></Td>
              </tr>
            ))}
          </Table>
          <p className="mt-2 text-xs text-adm-mute">Showing {rows.length} of {total}.</p>
        </>
      )}
    </Card>
  );
}

function StaffTab({ api, perms, invite }: { api: Api; perms: Perms; invite: InviteFn }) {
  const acad = useSections(api);
  const [subjects, setSubjects] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let alive = true;
    void api<{ items: { id: string; name: string }[] }>("/api/v1/academics/subjects?limit=200").then((r) => { if (alive && r.ok) setSubjects(r.data.items); });
    return () => { alive = false; };
  }, [api]);
  const [rows, setRows] = useState<Staff[] | null>(null);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [adding, setAdding] = useState(false);
  const load = useCallback(async () => {
    const r = await api<{ items: Staff[] }>("/api/v1/staff?limit=200");
    if (r.ok) setRows(r.data.items); else { setRows([]); setErr(r.error); }
  }, [api]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount (and after an invitation is issued)
  useEffect(() => { void load(); }, [load]);

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => String(f.get(k) ?? "").trim() || null;
    const r = await api<Staff>("/api/v1/staff", { method: "POST", body: JSON.stringify({ employee_code: s("employee_code"), full_name: s("full_name"), email: s("email"), phone: s("phone"), designation: s("designation"), department: s("department"), staff_category: s("staff_category") ?? "teaching" }) });
    if (!r.ok) { setErr(r.error); return; }
    setErr(""); setOk(`${r.data.full_name} has been added.`); setAdding(false); void load();
  }

  return (
    <Card>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-adm-mute">Teachers, office staff and accounts. Invite each person to sign in to their workspace.</p>
        {perms.staffWrite ? <button type="button" className={btnPrimary} onClick={() => setAdding((v) => !v)}>{adding ? "Close" : "Add staff"}</button> : null}
      </div>
      {err ? <div className="mb-3"><Msg ok={false} text={err} /></div> : null}
      {ok ? <div className="mb-3"><Msg ok text={ok} /></div> : null}
      {adding ? (
        <form onSubmit={add} className="mb-5 grid gap-4 rounded-xl border border-adm-line p-4 sm:grid-cols-2">
          <Label text="Full name"><input name="full_name" required maxLength={120} className={inputCls} /></Label>
          <Label text="Employee code" hint="Letters, digits, / - _"><input name="employee_code" required maxLength={32} className={inputCls} /></Label>
          <Label text="Email"><input name="email" type="email" className={inputCls} /></Label>
          <Label text="Mobile"><input name="phone" type="tel" inputMode="tel" className={inputCls} placeholder="98765 43210" /></Label>
          <Label text="Designation"><input name="designation" maxLength={80} className={inputCls} placeholder="PGT Mathematics" /></Label>
          <Label text="Department"><input name="department" maxLength={80} className={inputCls} /></Label>
          <Label text="Category"><select name="staff_category" className={inputCls} defaultValue="teaching"><option value="teaching">Teaching</option><option value="non_teaching">Non-teaching</option><option value="admin">Administration</option></select></Label>
          <div className="self-end"><button type="submit" className={btnPrimary}>Save staff member</button></div>
        </form>
      ) : null}
      {rows === null ? <p className="text-sm text-adm-mute">Loading…</p> : rows.length === 0 ? <Empty>No staff yet. Add your teachers and office staff here.</Empty> : (
        <Table head={["Code", "Name", "Role", "Contact", "Sign-in", "Classes"]}>
          {rows.map((s) => <StaffRow key={s.id} s={s} canInvite={perms.invite} invite={invite} onError={setErr} api={api} canAssign={perms.setupClasses} sessionId={acad.sessionId} sections={acad.sections} subjects={subjects} />)}
        </Table>
      )}
    </Card>
  );
}

function StaffRow({ s, canInvite, invite, onError, api, canAssign, sessionId, sections, subjects }: { s: Staff; canInvite: boolean; invite: InviteFn; onError: (e: string) => void; api: Api; canAssign: boolean; sessionId: string | null; sections: Section[]; subjects: { id: string; name: string }[] }) {
  const [role, setRole] = useState(s.staff_category === "teaching" ? "teacher" : "admin_staff");
  const [busy, setBusy] = useState(false);
  return (
    <tr>
      <Td><span className="font-mono text-xs">{s.employee_code}</span></Td>
      <Td><span className="font-medium">{s.full_name}</span>{s.designation ? <div className="text-xs text-adm-mute">{s.designation}</div> : null}</Td>
      <Td>{s.staff_category.replace("_", "-")}</Td>
      <Td><div className="text-xs">{s.email ?? ""}</div><div className="text-xs text-adm-mute">{s.phone ?? ""}</div></Td>
      <Td>
        {s.user_id ? <Badge tone="ok">Signed up</Badge> : canInvite && (s.email || s.phone) ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor={`role-${s.id}`}>Role</label>
            <select id={`role-${s.id}`} className={`${inputCls} w-auto py-1`} value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="teacher">Teacher</option><option value="admin_staff">Admin staff</option><option value="accountant">Accountant</option><option value="principal">Principal</option>
            </select>
            <button type="button" className={btnGhost} disabled={busy} onClick={async () => { setBusy(true); const e = await invite({ role, email: s.email, phone: s.phone, target_entity_type: "staff", target_entity_id: s.id }, s.full_name); setBusy(false); if (e) onError(e); }}>{busy ? "…" : "Invite"}</button>
          </div>
        ) : <span className="text-xs text-adm-mute">{canInvite ? "Add an email or mobile to invite" : "—"}</span>}
      </Td>
      <Td>{s.staff_category === "teaching" ? <Assignments staffId={s.id} api={api} canAssign={canAssign} sessionId={sessionId} sections={sections} subjects={subjects} onError={onError} /> : <span className="text-xs text-adm-mute">—</span>}</Td>
    </tr>
  );
}

type Assignment = { id: string; section_id: string; subject_id: string | null; is_class_teacher: boolean };

/** A teacher's classes for the current session: which section, which subject (or class teacher). Teachers see only these classes. */
function Assignments({ staffId, api, canAssign, sessionId, sections, subjects, onError }: { staffId: string; api: Api; canAssign: boolean; sessionId: string | null; sections: Section[]; subjects: { id: string; name: string }[]; onError: (e: string) => void }) {
  const [items, setItems] = useState<Assignment[] | null>(null);
  const [open, setOpen] = useState(false);
  const label = useMemo(() => new Map(sections.map((x) => [x.id, x.label])), [sections]);
  const subj = useMemo(() => new Map(subjects.map((x) => [x.id, x.name])), [subjects]);
  const load = useCallback(async () => {
    if (!sessionId) { setItems([]); return; }
    const r = await api<{ items: Assignment[] }>(`/api/v1/academics/teacher-assignments?staff_id=${staffId}&academic_session_id=${sessionId}&limit=100`);
    setItems(r.ok ? r.data.items : []);
  }, [api, staffId, sessionId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount
  useEffect(() => { void load(); }, [load]);

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const section = String(f.get("section") ?? ""), what = String(f.get("subject") ?? "");
    if (!section || !what || !sessionId) return;
    const body = { academic_session_id: sessionId, section_id: section, subject_id: what === "class_teacher" ? null : what, is_class_teacher: what === "class_teacher" };
    const r = await api(`/api/v1/staff/${staffId}/assignments`, { method: "POST", body: JSON.stringify(body) });
    if (!r.ok) onError(r.error); else { setOpen(false); void load(); }
  }

  if (items === null) return <span className="text-xs text-adm-mute">…</span>;
  return (
    <div className="space-y-1.5">
      {items.length === 0 ? <span className="text-xs text-adm-mute">No classes yet</span> : (
        <ul className="space-y-1 text-xs">
          {items.map((a) => (
            <li key={a.id} className="flex items-center gap-2">
              <span>{label.get(a.section_id) ?? "Section"} · {a.is_class_teacher ? "Class teacher" : subj.get(a.subject_id ?? "") ?? "Subject"}</span>
              {canAssign ? <button type="button" className="text-adm-mute underline hover:text-red-700" onClick={async () => { const r = await api(`/api/v1/staff/${staffId}/assignments/${a.id}`, { method: "DELETE" }); if (!r.ok) onError(r.error); void load(); }} aria-label="Remove this class">remove</button> : null}
            </li>
          ))}
        </ul>
      )}
      {canAssign && sessionId && sections.length ? (open ? (
        <form onSubmit={add} className="flex flex-wrap items-center gap-1.5">
          <label className="sr-only" htmlFor={`sec-${staffId}`}>Section</label>
          <select id={`sec-${staffId}`} name="section" required className={`${inputCls} w-auto py-1 text-xs`} defaultValue=""><option value="" disabled>Section</option>{sections.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
          <label className="sr-only" htmlFor={`sub-${staffId}`}>Subject</label>
          <select id={`sub-${staffId}`} name="subject" required className={`${inputCls} w-auto py-1 text-xs`} defaultValue=""><option value="" disabled>Subject</option><option value="class_teacher">Class teacher</option>{subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <button type="submit" className={btnGhost}>Add</button>
          <button type="button" className="text-xs text-adm-mute underline" onClick={() => setOpen(false)}>Cancel</button>
        </form>
      ) : <button type="button" className="text-xs font-medium text-adm-navy underline" onClick={() => setOpen(true)}>+ Assign a class</button>) : null}
    </div>
  );
}

function InvitationsTab({ api, invite, issuedKey }: { api: Api; invite: InviteFn; issuedKey: string }) {
  const [rows, setRows] = useState<Invite[] | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    const r = await api<{ items: Invite[] }>("/api/v1/invitations?limit=100");
    if (r.ok) setRows(r.data.items); else { setRows([]); setErr(r.error); }
  }, [api]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount (and after an invitation is issued)
  useEffect(() => { void load(); }, [load, issuedKey]);

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const contact = String(f.get("contact") ?? "").trim();
    const isEmail = contact.includes("@");
    const error = await invite({ role: String(f.get("role")), email: isEmail ? contact : null, phone: isEmail ? null : contact }, contact);
    setErr(error ?? "");
    if (!error) e.currentTarget.reset();
  }

  return (
    <Card>
      <form onSubmit={send} className="mb-5 flex flex-wrap items-end gap-3 rounded-xl border border-adm-line p-4">
        <Label text="Email or mobile"><input name="contact" required className={`${inputCls} w-64`} placeholder="name@school.in or 98765 43210" /></Label>
        <Label text="Role"><select name="role" className={inputCls} defaultValue="teacher"><option value="teacher">Teacher</option><option value="admin_staff">Admin staff</option><option value="accountant">Accountant</option><option value="principal">Principal</option></select></Label>
        <button type="submit" className={btnPrimary}>Create invitation</button>
        <p className="w-full text-xs text-adm-mute">To invite a parent, add their child in Students; to link a staff record, use Invite in Staff.</p>
      </form>
      {err ? <div className="mb-3"><Msg ok={false} text={err} /></div> : null}
      {rows === null ? <p className="text-sm text-adm-mute">Loading…</p> : rows.length === 0 ? <Empty>No invitations yet.</Empty> : (
        <Table head={["Sent to", "Role", "Status", "Expires", ""]}>
          {rows.map((i) => (
            <tr key={i.id}>
              <Td>{i.email ?? i.phone}</Td>
              <Td>{ROLE_LABEL[i.role] ?? i.role}</Td>
              <Td><Badge tone={i.status === "accepted" ? "ok" : i.status === "pending" ? "gold" : "neutral"}>{i.status}</Badge></Td>
              <Td>{new Date(i.expires_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</Td>
              <Td>{i.status === "pending" ? <button type="button" className={btnGhost} onClick={async () => { const r = await api(`/api/v1/invitations/${i.id}`, { method: "DELETE" }); if (!r.ok) setErr(r.error); void load(); }}>Revoke</button> : null}</Td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}
