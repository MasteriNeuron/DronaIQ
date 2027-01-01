"use client";

import { useEffect, useState } from "react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { rupees } from "@/lib/modules/library/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Panel, ScreenHeader, SearchBox, SelectField, Status, TextField, day, useAction, useNotice, useResource } from "@/components/inventory-procurement/kit";
import { CampusFilter, ServerPager, useCampuses, useDebounced } from "../shared";
import { classText } from "@/lib/text/classLabel";
import type { Caps, Member, Policy } from "../types";

const PAGE = 20;

export function MembersScreen({ caps }: { caps: Caps }) {
  const campuses = useCampuses();
  const [type, setType] = useState<"student" | "staff">("student"); const [q, setQ] = useState(""); const dq = useDebounced(q);
  const [campus, setCampus] = useState(""); const [offset, setOffset] = useState(0);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a new filter starts again at the first page
  useEffect(() => { setOffset(0); }, [type, dq, campus]);
  const r = useResource((signal) => api.members({ type, q: dq.trim() || undefined, campus_id: campus || undefined, limit: PAGE, offset }, { signal }), [type, dq, campus, offset]);
  const [open, setOpen] = useState<Member | null>(null);
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  const rows = r.data?.items ?? [];
  return (
    <>
      <ScreenHeader title="Members" description="Every active student and staff member of the campuses you work at is a member. This shows what each has out, what is overdue and what they owe." />
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <PolicyPanel canEdit={caps.approve} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-36"><SelectField label="Members" value={type} onChange={(v) => setType(v as "student" | "staff")} options={[{ value: "student", label: "Students" }, { value: "staff", label: "Staff" }]} /></div>
        <SearchBox value={q} onChange={setQ} placeholder={type === "student" ? "Name or admission number" : "Staff name"} />
        <CampusFilter campuses={campuses} value={campus} onChange={setCampus} />
      </div>
      <DataTable caption="Members" loading={r.loading} rows={rows} rowKey={(m) => m.id} onRowClick={setOpen} empty={<EmptyNote>{dq ? "No member matches." : "No members found for the campuses you work at."}</EmptyNote>}
        columns={[
          { key: "n", header: "Name", render: (m) => <span>{m.full_name}<span className="block text-xs font-normal text-[#64748B]">{m.admission_no ?? m.employee_code ?? ""}{m.class_label ? ` · ${classText(m.class_label)}${m.section ? `-${m.section}` : ""}` : ""}</span></span> },
          { key: "c", header: "Campus", hideOnMobile: true, render: (m) => campuses.name(m.campus_id) },
          { key: "l", header: "On loan", align: "right", render: (m) => <span className={m.active_loans >= m.loan_limit ? "font-semibold text-[#b45309]" : ""}>{m.active_loans} / {m.loan_limit}</span> },
          { key: "o", header: "Overdue", align: "right", render: (m) => (m.overdue_loans ? <span className="font-semibold text-[#DC2626]">{m.overdue_loans}</span> : "—") },
          { key: "f", header: "Fines", align: "right", render: (m) => (m.fines_pending_paise ? rupees(m.fines_pending_paise) : "—") },
          { key: "r", header: "Reserved", align: "right", hideOnMobile: true, render: (m) => m.reservations || "—" },
        ]} />
      <ServerPager total={r.data?.total ?? 0} offset={offset} limit={PAGE} onOffset={setOffset} />
      {open ? <MemberDrawer m={open} type={type} caps={caps} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function MemberDrawer({ m, type, caps, onClose }: { m: Member; type: "student" | "staff"; caps: Caps; onClose: () => void }) {
  const r = useResource((signal) => api.member(type, m.id, { signal }), [type, m.id]);
  const dues = useResource((signal) => (type === "student" && caps.record ? api.noDues(m.id, { signal }) : Promise.resolve(null)), [type, m.id, caps.record]);
  const d = r.data;
  return (
    <Modal title={m.full_name} description={type === "student" ? `${m.admission_no ?? ""}${m.class_label ? ` · ${classText(m.class_label)}` : ""}` : "Staff member"} size="lg" onClose={onClose}>
      {r.error ? <Banner tone="error">{r.error}</Banner> : null}
      {dues.data ? (
        <div className="mb-4"><Banner tone={dues.data.library_cleared ? "success" : "warning"}>
          {dues.data.library_cleared ? "Library clearance: no books out, no fines and nothing pending." : `Not cleared: ${dues.data.open_loans} book(s) out, ${dues.data.pending_fines} unpaid fine(s) (${rupees(dues.data.pending_fine_paise)}), ${dues.data.active_collections} with fee collection, ${dues.data.open_disputes} dispute(s) open.`}
        </Banner></div>
      ) : null}
      {!d ? <p className="text-sm text-[#64748B]" role="status">Loading…</p> : (
        <div className="space-y-5">
          <section><h3 className="mb-2 text-sm font-semibold text-[#14283F]">Loans</h3>
            <DataTable caption="Loans" rows={d.loans} rowKey={(l) => l.id} empty={<EmptyNote>No loans yet.</EmptyNote>}
              columns={[{ key: "t", header: "Book", render: (l) => <span>{l.title}<span className="block text-xs text-[#64748B]">{l.accession_no}</span></span> }, { key: "i", header: "Issued", hideOnMobile: true, render: (l) => day(l.issued_on) },
                { key: "d", header: "Due", render: (l) => day(l.due_on) }, { key: "r", header: "Returned", hideOnMobile: true, render: (l) => (l.returned_on ? day(l.returned_on) : "—") },
                { key: "s", header: "Status", render: (l) => <Status value={l.status} /> }, { key: "f", header: "Fine", align: "right", render: (l) => (l.fine_paise ? `${rupees(l.fine_paise)} · ${l.fine_status}` : "—") }]} />
          </section>
          {d.reservations.length ? (
            <section><h3 className="mb-2 text-sm font-semibold text-[#14283F]">Reservations</h3>
              <ul className="divide-y divide-[#EEF2F6] rounded-lg border border-[#E2E8F0] text-sm">{d.reservations.map((x) => <li key={x.id} className="flex items-center justify-between gap-3 px-3 py-2"><span>{x.title}</span><Status value={x.status} /></li>)}</ul>
            </section>
          ) : null}
        </div>
      )}
    </Modal>
  );
}

/** The school's borrowing rules. Everyone in the library office can read them; changing them needs approval rights, and each change is recorded. */
function PolicyPanel({ canEdit }: { canEdit: boolean }) {
  const r = useResource((signal) => api.policy({ signal }), []);
  const [edit, setEdit] = useState(false); const [f, setF] = useState<Record<string, string>>({}); const a = useAction(); const notice = useNotice();
  const p = r.data;
  function begin(x: Policy) { setF({ student_max_active_loans: String(x.student_max_active_loans), staff_max_active_loans: String(x.staff_max_active_loans), loan_period_days: String(x.loan_period_days), renewal_period_days: String(x.renewal_period_days), max_renewals: String(x.max_renewals), fine_per_day: String(x.fine_per_day_paise / 100), grace_days: String(x.grace_days), max_fine: x.max_fine_paise == null ? "" : String(x.max_fine_paise / 100) }); setEdit(true); }
  async function save() {
    const n = (k: string) => Number(f[k]);
    const body = {
      student_max_active_loans: n("student_max_active_loans"), staff_max_active_loans: n("staff_max_active_loans"), loan_period_days: n("loan_period_days"), renewal_period_days: n("renewal_period_days"), max_renewals: n("max_renewals"),
      fine_per_day_paise: Math.round(n("fine_per_day") * 100), grace_days: n("grace_days"), max_fine_paise: f.max_fine?.trim() ? Math.round(n("max_fine") * 100) : null,
    };
    if (Object.values(body).some((v) => v !== null && !Number.isFinite(v))) { a.setError("Every setting must be a number."); return; }
    const ok = await a.run(() => api.updatePolicy(body)); if (ok) { setEdit(false); notice.say("The borrowing rules were updated."); r.reload(); }
  }
  if (!p) return r.error ? <Banner tone="error">{r.error}</Banner> : null;
  const set = (k: string) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  return (
    <Panel title="Borrowing rules" description="Limits, loan periods and fines used by every campus of the school."
      action={canEdit && !edit ? <Btn small variant="secondary" onClick={() => begin(p)}>Change rules</Btn> : null}>
      {notice.node}{a.error ? <Banner tone="error">{a.error}</Banner> : null}
      {edit ? (
        <div className="grid gap-3 sm:grid-cols-4">
          <TextField label="Student limit" value={f.student_max_active_loans ?? ""} onChange={set("student_max_active_loans")} inputMode="numeric" hint="Books at a time" />
          <TextField label="Staff limit" value={f.staff_max_active_loans ?? ""} onChange={set("staff_max_active_loans")} inputMode="numeric" />
          <TextField label="Loan days" value={f.loan_period_days ?? ""} onChange={set("loan_period_days")} inputMode="numeric" />
          <TextField label="Renewal days" value={f.renewal_period_days ?? ""} onChange={set("renewal_period_days")} inputMode="numeric" />
          <TextField label="Renewals allowed" value={f.max_renewals ?? ""} onChange={set("max_renewals")} inputMode="numeric" />
          <TextField label="Fine per day (₹)" value={f.fine_per_day ?? ""} onChange={set("fine_per_day")} inputMode="decimal" />
          <TextField label="Grace days" value={f.grace_days ?? ""} onChange={set("grace_days")} inputMode="numeric" />
          <TextField label="Fine cap (₹)" value={f.max_fine ?? ""} onChange={set("max_fine")} inputMode="decimal" hint="Empty = no cap" />
          <div className="flex gap-2 sm:col-span-4"><Btn busy={a.busy} onClick={() => void save()}>Save rules</Btn><Btn variant="secondary" onClick={() => setEdit(false)}>Cancel</Btn></div>
        </div>
      ) : (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-4">
          {[["Students may hold", `${p.student_max_active_loans} books`], ["Staff may hold", `${p.staff_max_active_loans} books`], ["Loan period", `${p.loan_period_days} days`], ["Renewal", `${p.renewal_period_days} days, up to ${p.max_renewals}×`],
            ["Fine per day", rupees(p.fine_per_day_paise)], ["Grace", `${p.grace_days} day${p.grace_days === 1 ? "" : "s"}`], ["Fine cap", p.max_fine_paise == null ? "None" : rupees(p.max_fine_paise)], ["History kept", `${p.history_retention_years} years`]]
            .map(([k, v]) => <div key={k}><dt className="text-xs text-[#64748B]">{k}</dt><dd className="font-medium text-[#14283F]">{v}</dd></div>)}
        </dl>
      )}
    </Panel>
  );
}
