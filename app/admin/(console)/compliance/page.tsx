import type { Metadata } from "next";
import Link from "next/link";
import { getAdminData } from "@/core/wiring";
import { ActionForm } from "@/components/admin/ActionForm";
import { PdfUpload } from "@/components/admin/PdfUpload";
import { Badge, Card, Empty, Field, Locked, PageHeader, Stat, Table, Td, btnGhost, inputCls } from "@/components/admin/ui";
import { APPENDIX_IX_SKELETON } from "@/lib/cbse/appendixIx";
import { formatDate, istToday } from "@/lib/admin/format";
import { can } from "@/lib/admin/roles";
import { requireAdmin } from "@/lib/admin/server";
import type { DisclosureRow, DpdpOverview } from "@/modules/admin/data";
import { notifyBoardAction, openBreachAction, publishNoticeAction, recordApaarAction, recordConsentAction, revokeConsentAction, saveDisclosureAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "CBSE & DPDP Compliance", robots: { index: false, follow: false } };
const SECTION_TITLE: Record<string, string> = { general_information: "General information", documents_and_information: "Documents and information", results_and_academics: "Results and academics", staff_teaching: "Staff (teaching)", school_infrastructure: "School infrastructure" };
const PURPOSE_LABEL: Record<string, string> = { educational_safety: "Educational / safety", website_media: "Website photos", promotional_comms: "Promotional" };
const dueTone = (d: number | null) => (d === null ? "neutral" : d < 0 || d <= 7 ? "bad" : d <= 30 ? "warn" : d <= 60 ? "gold" : "ok") as "neutral" | "bad" | "warn" | "gold" | "ok";
const dueText = (d: number | null) => (d === null ? "No expiry" : d < 0 ? `Expired ${-d}d ago` : `${d}d left`);

export default async function CompliancePage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  const ctx = await requireAdmin("/admin/compliance", "cbse.view");
  const hasCbse = ctx.active.has("cbse_disclosure"), hasDpdp = ctx.active.has("dpdp_vault");
  if (!hasCbse && !hasDpdp) return <Locked plugin="cbse_disclosure" />;
  const sp = await searchParams;
  const tab = sp.tab === "dpdp" ? "dpdp" : "cbse";
  const data = getAdminData(ctx.tenantId), today = istToday();
  const [cbse, dpdp] = await Promise.all([tab === "cbse" && hasCbse ? data.cbse(today) : null, tab === "dpdp" && hasDpdp && can(ctx.role, "dpdp.view") ? data.dpdp(today) : null]);

  return (
    <>
      <PageHeader title="Compliance vault" subtitle="CBSE Appendix IX mandatory disclosure and DPDP consent records" />
      <div role="tablist" className="mb-4 inline-flex rounded-lg border border-adm-line bg-white p-0.5">
        <Link role="tab" aria-selected={tab === "cbse"} href="/dashboard/compliance" className={`rounded-md px-4 py-1.5 text-sm font-medium ${tab === "cbse" ? "bg-adm-navy text-white" : "text-adm-mute"}`}>CBSE Appendix IX</Link>
        <Link role="tab" aria-selected={tab === "dpdp"} href="/dashboard/compliance?tab=dpdp" className={`rounded-md px-4 py-1.5 text-sm font-medium ${tab === "dpdp" ? "bg-adm-navy text-white" : "text-adm-mute"}`}>DPDP · May 2027</Link>
      </div>
      {tab === "cbse" ? (hasCbse ? <CbseTab rows={cbse ?? []} canWrite={can(ctx.role, "cbse.write")} /> : <Locked plugin="cbse_disclosure" />)
        : !hasDpdp ? <Locked plugin="dpdp_vault" />
        : !can(ctx.role, "dpdp.view") ? <Empty>Your role does not include the DPDP vault.</Empty>
        : dpdp ? <DpdpTab d={dpdp} q={sp.q ?? ""} canWrite={can(ctx.role, "dpdp.write")} canBreach={can(ctx.role, "dpdp.breach")} /> : null}
    </>
  );
}

function CbseTab({ rows, canWrite }: { rows: DisclosureRow[]; canWrite: boolean }) {
  const byKey = new Map(rows.map((r) => [r.item_key, r]));
  const known = new Set<string>();
  const sections = APPENDIX_IX_SKELETON.map((s) => ({
    section: s.section,
    items: s.items.map(([key, label]) => { known.add(key); return { key, label, row: byKey.get(key) ?? null }; }),
  }));
  const extra = rows.filter((r) => !known.has(r.item_key));
  const expiring = rows.filter((r) => r.days_left !== null && r.days_left <= 60).sort((a, b) => Number(a.days_left) - Number(b.days_left));
  return (
    <div className="space-y-4">
      {expiring.length > 0 ? (
        <Card title="Certificates needing attention" tone="alert">
          <ul className="space-y-1.5 text-sm">{expiring.map((r) => <li key={r.id} className="flex items-center justify-between gap-2"><span>{r.label}</span><Badge tone={dueTone(r.days_left)}>{dueText(r.days_left)}</Badge></li>)}</ul>
          <p className="mt-2 text-xs text-adm-mute">You are alerted at 60, 30 and 7 days before expiry.</p>
        </Card>
      ) : null}
      {[...sections, ...(extra.length ? [{ section: "other", items: extra.map((r) => ({ key: r.item_key, label: r.label, row: r })) }] : [])].map((s) => (
        <Card key={s.section} title={SECTION_TITLE[s.section] ?? "Other items"}>
          <ul className="divide-y divide-adm-line">
            {s.items.map((it) => (
              <li key={it.key} className="py-3">
                <details>
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium">{it.label}</span>
                    <span className="flex items-center gap-1.5">
                      {it.row ? <>{it.row.document_url ? <Badge tone="ok">PDF attached</Badge> : <Badge>No PDF</Badge>}{it.row.self_attested ? <Badge tone="navy">Self-attested</Badge> : null}<Badge tone={dueTone(it.row.days_left)}>{dueText(it.row.days_left)}</Badge></> : <Badge tone="warn">Not added</Badge>}
                    </span>
                  </summary>
                  {canWrite ? (
                    <ActionForm action={saveDisclosureAction} submitLabel={it.row ? "Save changes" : "Add item"} resetOnSuccess={false} className="mt-3 grid gap-3 sm:grid-cols-2">
                      <input type="hidden" name="section" value={s.section === "other" ? it.row?.section ?? "general_information" : s.section} />
                      <input type="hidden" name="itemKey" value={it.key} /><input type="hidden" name="label" value={it.label} />
                      <Field label="Value / details"><input name="value" defaultValue={it.row?.value ?? ""} maxLength={2000} className={inputCls} /></Field>
                      <Field label="Replace self-attested PDF"><PdfUpload /></Field>
                      <Field label="Issued on"><input type="date" name="issuedOn" defaultValue={it.row?.issued_on?.slice(0, 10) ?? ""} className={inputCls} /></Field>
                      <Field label="Valid until"><input type="date" name="expiryDate" defaultValue={it.row?.expires_on ?? ""} className={inputCls} /></Field>
                      <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="selfAttested" defaultChecked={it.row?.self_attested ?? false} /> Self-attested by the principal</label>
                    </ActionForm>
                  ) : <p className="mt-2 text-sm text-adm-mute">{it.row?.value ?? "Not provided."}</p>}
                </details>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}

function DpdpTab({ d, q, canWrite, canBreach }: { d: DpdpOverview; q: string; canWrite: boolean; canBreach: boolean }) {
  const students = d.students.filter((s) => !q || s.full_name.toLowerCase().includes(q.toLowerCase()));
  const noticeFor = (p: string) => d.notices.find((n) => n.purpose === p);
  return (
    <div className="space-y-4">
      <Card title="Consent notices">
        <ul className="grid gap-2 sm:grid-cols-3">
          {Object.keys(PURPOSE_LABEL).map((p) => { const n = noticeFor(p); return <li key={p} className="rounded-lg border border-adm-line p-3 text-sm"><div className="font-medium">{PURPOSE_LABEL[p]}</div>{n ? <div className="text-xs text-adm-mute">v{n.version} · {formatDate(n.published_at)}</div> : <Badge tone="warn">No notice yet</Badge>}</li>; })}
        </ul>
        {canWrite ? (
          <details className="mt-3"><summary className="cursor-pointer text-sm font-medium text-adm-navy">Publish a new notice version</summary>
            <ActionForm action={publishNoticeAction} submitLabel="Publish notice" className="mt-3 space-y-3">
              <Field label="Purpose"><select name="purpose" className={inputCls}>{Object.entries(PURPOSE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Plain-language summary shown to parents"><input name="summary" required maxLength={500} className={inputCls} /></Field>
              <Field label="Full notice text" hint="We store a SHA-256 fingerprint so any later change is detectable."><textarea name="fullText" required minLength={20} rows={4} className={inputCls} /></Field>
            </ActionForm></details>
        ) : null}
      </Card>

      <Card title="Verifiable parental consent (Rule 10)" action={
        <form className="flex gap-2" action="/dashboard/compliance"><input type="hidden" name="tab" value="dpdp" /><input name="q" defaultValue={q} placeholder="Search student" aria-label="Search student" className={`${inputCls} !w-40`} /><button className={btnGhost}>Search</button></form>}>
        {students.length === 0 ? <Empty>No students to show.</Empty> : (
          <Table head={["Student", ...Object.values(PURPOSE_LABEL), ""]}>
            {students.slice(0, 60).map((s) => (
              <tr key={s.id}>
                <Td><div className="font-medium">{s.full_name}</div><div className="text-xs text-adm-mute">Class {s.class_label}{s.section ? `-${s.section}` : ""}</div></Td>
                {Object.keys(PURPOSE_LABEL).map((p) => (
                  <Td key={p}>
                    {s.consent[p] === true ? <div className="flex items-center gap-1.5"><Badge tone="ok">Granted</Badge>{canWrite ? <ActionForm action={revokeConsentAction} submitLabel="Revoke" buttonClassName="rounded-md px-2 py-0.5 text-xs text-red-700 underline" className="inline"><input type="hidden" name="studentId" value={s.id} /><input type="hidden" name="purpose" value={p} /></ActionForm> : null}</div>
                      : s.consent[p] === false ? <Badge tone="bad">Withdrawn</Badge> : <Badge>Not recorded</Badge>}
                  </Td>
                ))}
                <Td>{canWrite ? (
                  <details><summary className="cursor-pointer text-xs font-medium text-adm-navy">Record</summary>
                    <ActionForm action={recordConsentAction} submitLabel="Save consent" className="mt-2 w-60 space-y-2">
                      <input type="hidden" name="studentId" value={s.id} />
                      <select name="purpose" className={inputCls} aria-label="Purpose">{Object.entries(PURPOSE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                      <input name="guardianName" required placeholder="Parent / guardian name" className={inputCls} />
                      <input name="relation" required placeholder="Relation (mother, father…)" className={inputCls} />
                      <select name="method" className={inputCls} aria-label="Verification method"><option value="otp_phone">OTP to phone</option><option value="digilocker_token">DigiLocker token</option><option value="school_record">School record</option><option value="in_person">In person</option></select>
                      <input name="verificationRef" placeholder="Reference (optional)" className={inputCls} />
                    </ActionForm></details>) : null}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Turning 18 soon" tone={d.age18.length ? "alert" : "default"}>
          {d.age18.length === 0 ? <Empty>No student turns 18 in the next 60 days.</Empty> : <ul className="divide-y divide-adm-line text-sm">{d.age18.map((a) => <li key={a.id} className="flex justify-between gap-2 py-2"><span>{a.full_name} <span className="text-adm-mute">· Class {a.class_label}</span></span><Badge tone="warn">{formatDate(a.turns_18_on)}</Badge></li>)}</ul>}
          <p className="mt-2 text-xs text-adm-mute">From that date the student, not the parent, gives consent.</p>
        </Card>
        <Card title="APAAR ID status">
          <div className="grid grid-cols-4 gap-2 text-center">{(["GENERATED", "PENDING", "REFUSED", "NOGEN"] as const).map((f) => <Stat key={f} label={f} value={Number(d.apaar.counts[f] ?? 0)} />)}</div>
          {d.apaar.archive.length > 0 ? <ul className="mt-3 divide-y divide-adm-line text-sm">{d.apaar.archive.slice(0, 6).map((a) => <li key={a.student_id} className="flex justify-between gap-2 py-1.5"><span>{a.full_name}</span><Badge tone="warn">{a.flag}</Badge></li>)}</ul> : null}
          {canWrite ? (
            <details className="mt-3"><summary className="cursor-pointer text-sm font-medium text-adm-navy">Record APAAR status</summary>
              <ActionForm action={recordApaarAction} submitLabel="Save" className="mt-3 space-y-2">
                <select name="studentId" required className={inputCls} aria-label="Student">{d.students.map((s) => <option key={s.id} value={s.id}>{s.full_name} · {s.class_label}</option>)}</select>
                <select name="flag" className={inputCls} aria-label="Status"><option value="GENERATED">Generated</option><option value="PENDING">Pending</option><option value="REFUSED">Refused by parent</option><option value="NOGEN">Not generated</option></select>
                <input name="apaarId" placeholder="12-digit APAAR ID (if generated)" inputMode="numeric" maxLength={12} className={inputCls} />
                <p className="text-xs text-adm-mute">A refusal needs the parent&apos;s written refusal archived first; the database enforces this.</p>
              </ActionForm></details>
          ) : null}
        </Card>
      </div>

      <Card title="Data breach log · 72-hour board clock" tone={d.breaches.some((b) => b.status === "open") ? "alert" : "default"}>
        {d.breaches.length === 0 ? <Empty>No incidents recorded.</Empty> : (
          <ul className="divide-y divide-adm-line">{d.breaches.map((b) => (
            <li key={b.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1"><div className="font-medium">{b.summary}</div><div className="text-xs text-adm-mute">Detected {formatDate(b.detected_at)} · {b.data_categories.join(", ")}{b.affected_count ? ` · ${b.affected_count} affected` : ""}</div></div>
              <div className="flex items-center gap-2">
                {b.status === "open" ? <Badge tone={Number(b.hours_left) < 24 ? "bad" : "warn"}>{Number(b.hours_left) >= 0 ? `${b.hours_left}h to notify Board` : "Board deadline passed"}</Badge> : <Badge tone="ok">{b.status.replace("_", " ")}</Badge>}
                {canBreach && b.status === "open" ? <ActionForm action={notifyBoardAction} submitLabel="Mark Board notified" className="inline" buttonClassName={btnGhost}><input type="hidden" name="breachId" value={b.id} /></ActionForm> : null}
              </div>
            </li>))}</ul>
        )}
        {canBreach ? (
          <details className="mt-3"><summary className="cursor-pointer text-sm font-medium text-red-700">Report a breach</summary>
            <ActionForm action={openBreachAction} submitLabel="Log breach and start the clock" className="mt-3 space-y-3">
              <Field label="What happened?"><textarea name="summary" required rows={3} maxLength={1000} className={inputCls} /></Field>
              <Field label="Data categories" hint="Comma separated, e.g. contact details, fee records"><input name="categories" required className={inputCls} /></Field>
              <Field label="People affected (if known)"><input name="affected" inputMode="numeric" className={inputCls} /></Field>
            </ActionForm></details>
        ) : <p className="mt-2 text-xs text-adm-mute">Only the principal can log or escalate a breach.</p>}
      </Card>
    </div>
  );
}
