"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { ActionForm, type FormState } from "./ActionForm";
import { Field, btnGhost, btnGold, btnPrimary, inputCls } from "./ui";
import { collectRequestAction, promiseAction, recordPaymentAction } from "@/app/admin/(console)/actions";

type Panel = "pay" | "qr" | "promise" | null;
type CollectState = FormState & { upiUri?: string; qr?: string; reference?: string };

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }} aria-label={title}
      className="m-auto w-[min(26rem,92vw)] rounded-2xl border border-adm-line p-0 shadow-xl backdrop:bg-adm-navy/50">
      <div className="p-5">
        <div className="mb-3 flex items-start justify-between gap-3"><h3 className="text-lg font-semibold text-adm-navy">{title}</h3><button type="button" onClick={onClose} aria-label="Close" className="rounded-md px-2 text-xl leading-none text-adm-mute hover:bg-adm-canvas">×</button></div>
        {children}
      </div>
    </dialog>
  );
}

function CollectForm({ studentId, balanceRupees }: { studentId: string; balanceRupees: string }) {
  const [state, run] = useActionState<CollectState, FormData>(collectRequestAction, {});
  return (
    <div className="space-y-3">
      <form action={run} className="space-y-3">
        <input type="hidden" name="studentId" value={studentId} />
        <Field label="Amount (₹)"><input name="amount" required inputMode="decimal" defaultValue={balanceRupees} className={inputCls} /></Field>
        <Field label="Who pays the gateway fee?"><select name="bearer" className={inputCls} defaultValue="school"><option value="school">School</option><option value="payer">Parent</option></select></Field>
        <button type="submit" className={btnGold}>Generate UPI QR</button>
      </form>
      {state.message ? <p role="status" className={`text-sm ${state.ok ? "text-emerald-700" : "text-red-700"}`}>{state.message}</p> : null}
      {state.qr ? (
        <div className="rounded-xl border border-adm-line p-3 text-center">
          <div className="mx-auto w-48" dangerouslySetInnerHTML={{ __html: state.qr }} />
          <p className="mt-2 text-xs text-adm-mute">Scan with any UPI app. Reference {state.reference}</p>
          <a href={state.upiUri} className="mt-2 inline-block break-all text-xs text-adm-navy underline">Open UPI link</a>
        </div>
      ) : null}
    </div>
  );
}

export function InvoiceActions({ studentId, studentName, invoiceId, balanceRupees, canWrite }: { studentId: string; studentName: string; invoiceId: string; balanceRupees: string; canWrite: boolean }) {
  const [panel, setPanel] = useState<Panel>(null);
  const [key, setKey] = useState(() => crypto.randomUUID()); // one idempotency key per open dialog: a double-click can never double-post
  if (!canWrite) return <span className="text-xs text-adm-mute">View only</span>;
  const close = () => { setPanel(null); setKey(crypto.randomUUID()); };
  return (
    <div className="flex flex-wrap gap-1.5">
      <button type="button" className={btnPrimary + " !px-3 !py-1.5"} onClick={() => setPanel("pay")}>Record payment</button>
      <button type="button" className={btnGhost} onClick={() => setPanel("qr")}>QR / AutoPay</button>
      <button type="button" className={btnGhost} onClick={() => setPanel("promise")}>Promise</button>
      {panel === "pay" ? (
        <Dialog title={`Record payment · ${studentName}`} onClose={close}>
          <ActionForm action={recordPaymentAction} submitLabel="Record payment">
            <input type="hidden" name="studentId" value={studentId} />
            <input type="hidden" name="idempotencyKey" value={key} />
            <Field label="Amount received (₹)" hint="Part-payments are fine. It is applied to the oldest dues first."><input name="amount" required inputMode="decimal" defaultValue={balanceRupees} className={inputCls} /></Field>
            <Field label="Method"><select name="method" className={inputCls} defaultValue="cash"><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option></select></Field>
          </ActionForm>
        </Dialog>
      ) : null}
      {panel === "qr" ? <Dialog title={`Collect online · ${studentName}`} onClose={close}><CollectForm studentId={studentId} balanceRupees={balanceRupees} /></Dialog> : null}
      {panel === "promise" ? (
        <Dialog title={`Promise to pay · ${studentName}`} onClose={close}>
          <ActionForm action={promiseAction} submitLabel="Hold reminders">
            <input type="hidden" name="invoiceId" value={invoiceId} />
            <Field label="Promised date"><input name="promiseDate" type="date" required className={inputCls} /></Field>
            <Field label="Note (optional)"><input name="note" maxLength={200} className={inputCls} /></Field>
          </ActionForm>
        </Dialog>
      ) : null}
    </div>
  );
}
