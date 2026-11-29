"use client";
import { ActionForm } from "./ActionForm";
import { btnGhost, btnPrimary, Field, inputCls } from "./ui";
import { creditWalletAction, extendTrialAction, setPluginAction, setStatusAction } from "@/app/hq/actions";

const PAID = [["fee_recovery", "Fee Recovery"], ["principal_pulse", "Principal Pulse"], ["admission_crm", "Admission CRM"], ["parent_ai", "Parent AI"], ["whatsapp_hub", "WhatsApp Hub"]] as const;

export function HqSchoolControls({ id, status, plugins }: { id: string; status: string; plugins: string[] }) {
  return (
    <div className="grid gap-5 border-t border-adm-line pt-4 md:grid-cols-2">
      <ActionForm action={setStatusAction} submitLabel="Set status" resetOnSuccess={false} className="space-y-2" buttonClassName={btnPrimary}>
        <input type="hidden" name="tenantId" value={id} />
        <Field label="Status"><select name="status" defaultValue={status} className={inputCls}><option value="trial">Trial</option><option value="active">Active</option><option value="suspended">Suspended</option></select></Field>
      </ActionForm>
      <ActionForm action={extendTrialAction} submitLabel="Extend trial" className="space-y-2" buttonClassName={btnPrimary}>
        <input type="hidden" name="tenantId" value={id} />
        <Field label="Extend by (days)"><input name="days" type="number" min={1} max={365} defaultValue={14} className={inputCls} /></Field>
      </ActionForm>
      <div className="md:col-span-2">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-adm-mute">Paid add-ons</p>
        <ul className="flex flex-wrap gap-2">
          {PAID.map(([key, label]) => {
            const on = plugins.includes(key);
            return (
              <li key={key}>
                <ActionForm action={setPluginAction} submitLabel={`${on ? "Disable" : "Enable"} ${label}`} resetOnSuccess={false} className="" buttonClassName={on ? btnPrimary : btnGhost}>
                  <input type="hidden" name="tenantId" value={id} /><input type="hidden" name="plugin" value={key} /><input type="hidden" name="enabled" value={on ? "false" : "true"} />
                </ActionForm>
              </li>
            );
          })}
        </ul>
      </div>
      <ActionForm action={creditWalletAction} submitLabel="Credit WhatsApp wallet" className="space-y-2 md:col-span-2" buttonClassName={btnPrimary}>
        <input type="hidden" name="tenantId" value={id} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Credits"><input name="amount" type="number" min={1} required className={inputCls} /></Field>
          <Field label="UTR / payment reference" hint="Used as the idempotency key, so a repeat cannot double-credit."><input name="utr" required minLength={6} className={inputCls} /></Field>
          <Field label="Audit note"><input name="note" maxLength={200} className={inputCls} /></Field>
        </div>
      </ActionForm>
    </div>
  );
}
