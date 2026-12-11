"use client";
import { ActionForm } from "./ActionForm";
import { btnGhost, btnPrimary, Field, inputCls } from "./ui";
import { applyPlanAction, creditWalletAction, extendTrialAction, setPluginAction, setStatusAction } from "@/app/hq/actions";
import { ADDON_LABEL, PLAN_IDS, PLANS, SELLABLE_ADDONS, SERVICE_ADDONS, rupees, type PlanId } from "@/lib/plans/catalog";

export function HqSchoolControls({ id, status, plugins, plan, board, superAdmin = false }: { id: string; status: string; plugins: string[]; plan?: string | null; board?: string; superAdmin?: boolean }) {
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
      <ActionForm action={applyPlanAction} submitLabel="Apply plan" resetOnSuccess={false} className="space-y-2 md:col-span-2" buttonClassName={btnPrimary}>
        <input type="hidden" name="tenantId" value={id} /><input type="hidden" name="board" value={board ?? ""} />
        <Field label="Plan" hint="Switches on exactly this plan's add-ons (no end date) and switches off the other paid ones. Re-enable any extra add-on afterwards.">
          <select name="plan" defaultValue={(plan as PlanId | null) ?? "foundation"} className={inputCls}>
            {PLAN_IDS.map((p) => <option key={p} value={p}>{PLANS[p].name}{PLANS[p].offerYearly ? ` · ${rupees(PLANS[p].offerYearly!)}/yr` : " · quoted"}</option>)}
          </select>
        </Field>
      </ActionForm>
      <div className="md:col-span-2">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-adm-mute">Add-ons (one at a time)</p>
        <ul className="flex flex-wrap gap-2">
          {SELLABLE_ADDONS.map((key) => { const label = ADDON_LABEL[key];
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
      <div className="md:col-span-2">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-adm-mute">Services billed separately (super admin)</p>
        <ul className="flex flex-wrap items-center gap-2">
          {SERVICE_ADDONS.map((key) => { const label = ADDON_LABEL[key];
            const on = plugins.includes(key);
            return superAdmin ? (
              <li key={key}>
                <ActionForm action={setPluginAction} submitLabel={`${on ? "Switch off" : "Switch on"} ${label}`} resetOnSuccess={false} className="" buttonClassName={on ? btnPrimary : btnGhost}>
                  <input type="hidden" name="tenantId" value={id} /><input type="hidden" name="plugin" value={key} /><input type="hidden" name="enabled" value={on ? "false" : "true"} />
                </ActionForm>
              </li>
            ) : <li key={key} className="text-xs text-adm-mute">{label}: {on ? "on" : "off"} (only the super admin can change this)</li>;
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
