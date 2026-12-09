import type { Metadata } from "next";
import { getAdminData } from "@/core/wiring";
import { ActionForm } from "@/components/admin/ActionForm";
import { BridgeManager } from "@/components/admin/BridgeManager";
import { Badge, Card, Empty, Field, Locked, PageHeader, Stat, Table, Td, inputCls } from "@/components/admin/ui";
import { formatDate, formatRupees, istToday } from "@/lib/admin/format";
import { minutesSince } from "@/lib/admin/time";
import { can } from "@/lib/admin/roles";
import { requireAdmin } from "@/lib/admin/server";
import { saveWhatsAppAction, setPreferenceAction, staffAction, transportDocAction, vehicleAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "School Integrations & Operations", robots: { index: false, follow: false } };
const PREFS: { event: string; audience: "parent" | "principal"; label: string }[] = [
  { event: "fee.payment.received", audience: "parent", label: "Fee receipt to parent" },
  { event: "fee.overdue", audience: "parent", label: "Overdue fee reminder to parent" },
  { event: "dpdp.erasure.notice", audience: "parent", label: "Data-erasure notice to parent" },
  { event: "transport.bus_approaching", audience: "parent", label: "Bus is one stop away (to parent)" },
  { event: "transport.bus_arrived", audience: "parent", label: "Bus reached the stop (to parent)" },
  { event: "pulse.digest.ready", audience: "principal", label: "Daily Principal Pulse" },
  { event: "certificate.expiring", audience: "principal", label: "Certificate expiry alerts" },
  { event: "transport.document.expiring", audience: "principal", label: "Transport document expiry" },
  { event: "transport.speed.violation", audience: "principal", label: "Speed-governor violation" },
  { event: "tally.sync.dead", audience: "principal", label: "TallyPrime sync failures" },
  { event: "dpdp.breach.opened", audience: "principal", label: "Data breach opened" },
  { event: "dpdp.student.turning_eighteen", audience: "principal", label: "Student turning 18" },
];
const DOC_LABEL: Record<string, string> = { fitness: "Fitness certificate", permit: "Permit", insurance: "Insurance", puc: "PUC", ais140_gps: "AIS-140 GPS", speed_governor: "40 km/h speed governor", driver_license: "Driver licence (heavy)", police_verification: "Police verification", medical_fitness: "Annual eye / medical" };
const ISSUE_TEXT: Record<string, string> = {
  no_driver: "No driver assigned", driver_experience_below_5y: "Driver has under 5 years on heavy vehicles", no_female_attendant: "No female attendant", attendant_police_verification: "Attendant police verification missing or expired",
  gps_no_data: "No GPS data this week", gps_uptime_low: "GPS uptime under 80%", overspeed_detected: "Speed above 40 km/h detected",
};
const issueText = (i: string) => { const [k = "", doc] = i.split(":"); return doc ? `${k.includes("expired") ? "Expired" : "Missing"}: ${DOC_LABEL[doc] ?? doc}` : (ISSUE_TEXT[i] ?? i); };
const dueTone = (d: number) => (d < 0 || d <= 7 ? "bad" : d <= 30 ? "warn" : "gold") as "bad" | "warn" | "gold";
const ago = (iso: string | null) => { if (!iso) return "never seen"; const m = minutesSince(iso) ?? 0; return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`; };

export default async function IntegrationsPage() {
  const ctx = await requireAdmin("/admin/integrations", "integrations.view");
  const has = (p: Parameters<typeof ctx.active.has>[0]) => ctx.active.has(p);
  if (!["whatsapp_hub", "tally_connector", "attendance_adms", "transport_compliance"].some((p) => has(p as never))) return <Locked plugin="whatsapp_hub" />;
  const data = getAdminData(ctx.tenantId), today = istToday();
  const manage = can(ctx.role, "integrations.manage"), transportManage = can(ctx.role, "transport.manage");
  const [wa, tally, bridges, transport] = await Promise.all([
    has("whatsapp_hub") ? data.whatsapp() : null, has("tally_connector") ? data.tally() : null,
    has("attendance_adms") ? data.bridges() : null, has("transport_compliance") ? data.transport(today) : null,
  ]);

  return (
    <>
      <PageHeader title="Integrations" subtitle="WhatsApp, TallyPrime, biometric attendance and transport. No new hardware needed." />
      <div className="space-y-4">
        {/* ---------------------------------------------------------------- WhatsApp */}
        <Card title="WhatsApp Business hub">
          {!has("whatsapp_hub") ? <Empty>The WhatsApp Business hub is available in the Marketplace.</Empty> : !wa ? <Empty>Not available right now.</Empty> : (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label="Connection" value={wa.account ? <Badge tone={wa.account.status === "verified" ? "ok" : "warn"}>{wa.account.status}</Badge> : <Badge>Not connected</Badge>} hint={wa.account?.display_phone ?? undefined} />
                <Stat label="Prepaid balance" value={formatRupees(wa.balance_paise)} tone={Number(wa.balance_paise) < 10_000 ? "warn" : undefined} hint="Messages pause at ₹0" />
                <Stat label="WABA ID" value={<span className="text-base">{wa.account?.waba_id ?? "–"}</span>} />
                <Stat label="Phone number ID" value={<span className="text-base">{wa.account?.phone_number_id ?? "–"}</span>} />
              </div>
              {manage ? (
                <details><summary className="cursor-pointer text-sm font-medium text-adm-navy">{wa.account ? "Update connection" : "Connect WhatsApp Business"}</summary>
                  <ActionForm action={saveWhatsAppAction} submitLabel="Save connection" className="mt-3 grid gap-3 sm:grid-cols-2">
                    <Field label="WABA ID"><input name="wabaId" required inputMode="numeric" pattern="[0-9]{5,24}" className={inputCls} /></Field>
                    <Field label="Phone number ID"><input name="phoneNumberId" required inputMode="numeric" pattern="[0-9]{5,24}" className={inputCls} /></Field>
                    <Field label="Display phone (optional)"><input name="displayPhone" placeholder="+91 98765 43210" className={inputCls} /></Field>
                    <Field label="Permanent access token" hint="Write-only. It is encrypted for your school and can never be shown again."><input name="token" type="password" required minLength={20} autoComplete="new-password" spellCheck={false} className={inputCls} /></Field>
                  </ActionForm></details>
              ) : null}
              <div>
                <h3 className="mb-2 font-sans text-xs font-semibold uppercase tracking-wide text-adm-mute">Which messages are sent</h3>
                <ul className="divide-y divide-adm-line">
                  {PREFS.map((p) => { const cur = wa.preferences.find((x) => x.event_type === p.event && x.audience === p.audience); const on = cur?.enabled ?? false; return (
                    <li key={p.event} className="flex items-center justify-between gap-2 py-2 text-sm"><span>{p.label}</span>
                      {manage ? <ActionForm action={setPreferenceAction} submitLabel={on ? "On" : "Off"} className="inline" resetOnSuccess={false} buttonClassName={`min-w-14 rounded-full px-3 py-1 text-xs font-semibold ${on ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-700"}`}>
                        <input type="hidden" name="eventType" value={p.event} /><input type="hidden" name="audience" value={p.audience} /><input type="hidden" name="enabled" value={String(!on)} /></ActionForm> : <Badge tone={on ? "ok" : "neutral"}>{on ? "On" : "Off"}</Badge>}
                    </li>); })}
                </ul>
              </div>
              <div>
                <h3 className="mb-2 font-sans text-xs font-semibold uppercase tracking-wide text-adm-mute">Recent messages</h3>
                {wa.logs.length === 0 ? <Empty>No messages sent yet.</Empty> : (
                  <Table head={["When", "Type", "To", "Status", "Cost"]}>
                    {wa.logs.slice(0, 15).map((l) => <tr key={l.id}><Td>{formatDate(l.created_at)}</Td><Td><div>{l.event_type ?? l.template_name ?? l.category}</div><div className="text-xs text-adm-mute">{l.category}</div></Td><Td>{l.recipient_last4 ? `••••${l.recipient_last4}` : "–"}</Td><Td><Badge tone={l.status === "failed" || l.status === "blocked_low_balance" ? "bad" : l.status === "read" || l.status === "delivered" ? "ok" : "neutral"}>{l.status.replace(/_/g, " ")}</Badge></Td><Td className="tabular-nums">{l.charged ? formatRupees(l.cost_paise) : "Free"}</Td></tr>)}
                  </Table>
                )}
              </div>
            </div>
          )}
        </Card>

        {/* ---------------------------------------------------------------- Tally */}
        <Card title="TallyPrime connector (Windows)">
          {!has("tally_connector") ? <Empty>The TallyPrime connector is available in the Marketplace.</Empty> : !tally ? <Empty>Not available right now.</Empty> : (
            <BridgeManager canManage={manage} emptyText="No connector yet. Create one, then paste its key into the Windows agent's config file."
              items={tally.connectors.map((c) => ({ id: c.id, title: c.name, subtitle: `Agent ${c.agent_version ?? "–"} · ${ago(c.last_seen_at)}`, status: c.status, canRotate: true, canRevoke: true }))}
              config={{ createKind: "tally_create", rotateKind: "tally_rotate", revokeKind: "tally_revoke", createLabel: "Create connector", fields: [{ name: "name", label: "Computer name", placeholder: "Accounts office PC" }],
                endpoint: "{origin}/api/integrations/tally/sync  (Authorization: Bearer {token})", endpointNote: "Paste the key into packages/tally-connector/config.json as `token`." }} />
          )}
        </Card>

        {/* ---------------------------------------------------------------- ADMS */}
        <Card title="Biometric devices (eSSL / ZKTeco ADMS)" action={bridges ? <Badge tone="gold">{Number(bridges.punches_today)} punches today</Badge> : null}>
          {!has("attendance_adms") ? <Empty>Biometric attendance is available in the Marketplace. Your existing eSSL / ZKTeco machines push to DronaIQ. No static IP, no new hardware.</Empty> : !bridges ? <Empty>Not available right now.</Empty> : (
            <BridgeManager canManage={manage} emptyText="No devices yet. Register each machine by its serial number."
              items={bridges.devices.map((d) => ({ id: d.id, title: `${d.name}`, subtitle: `Serial ${d.serial_number} · ${ago(d.last_seen_at)}${d.firmware ? ` · fw ${d.firmware}` : ""}`, status: d.status, canRotate: true, canToggle: true }))}
              config={{ createKind: "adms_register", rotateKind: "adms_rotate", createLabel: "Register device", fields: [{ name: "serial", label: "Serial number", placeholder: "CKUA1234567", pattern: "[A-Za-z0-9]{6,32}" }, { name: "name", label: "Name", placeholder: "Main gate" }],
                endpoint: `{origin}/api/integrations/adms/${ctx.tenantSlug}/cdata?token={token}`, endpointNote: "Set this as the device's server address (cloud server / ADMS)." }} />
          )}
        </Card>

        {/* ---------------------------------------------------------------- Transport */}
        <div id="transport">
          <Card title="Transport compliance file" tone={transport && transport.summary.noncompliant > 0 ? "alert" : "default"}>
            {!has("transport_compliance") ? <Empty>Transport compliance is available in the Marketplace.</Empty> : !transport ? <Empty>Not available right now.</Empty> : (
              <div className="space-y-5">
                <div className="grid grid-cols-3 gap-4"><Stat label="Buses" value={transport.summary.total} /><Stat label="Fully compliant" value={transport.summary.total - transport.summary.noncompliant} tone="ok" /><Stat label="Need attention" value={transport.summary.noncompliant} tone={transport.summary.noncompliant > 0 ? "bad" : "ok"} /></div>
                {transport.summary.vehicles.length > 0 ? (
                  <ul className="space-y-2">{transport.summary.vehicles.map((v) => (
                    <li key={v.reg_no} className="rounded-lg border border-adm-line p-3 text-sm"><div className="font-medium">{v.reg_no}{v.contractor ? <span className="font-normal text-adm-mute"> · {v.contractor}</span> : null}</div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">{v.issues.map((i) => <Badge key={i} tone="warn">{issueText(i)}</Badge>)}</div></li>))}</ul>
                ) : transport.summary.total > 0 ? <p className="text-sm text-emerald-700">Every bus meets the checklist.</p> : <Empty>Add your buses to start the compliance file.</Empty>}

                {transport.documents.length > 0 ? (
                  <Table head={["Document", "For", "Valid until", ""]}>
                    {transport.documents.map((d) => <tr key={d.id}><Td>{DOC_LABEL[d.doc_type] ?? d.doc_type}</Td><Td>{d.subject}</Td><Td>{formatDate(d.expires_on)}</Td><Td><Badge tone={dueTone(Number(d.days_left))}>{Number(d.days_left) < 0 ? "Expired" : `${d.days_left}d left`}</Badge></Td></tr>)}
                  </Table>
                ) : null}

                {transportManage ? (
                  <div className="grid gap-4 lg:grid-cols-3">
                    <details><summary className="cursor-pointer text-sm font-medium text-adm-navy">Add / update a bus</summary>
                      <ActionForm action={vehicleAction} submitLabel="Save bus" className="mt-3 space-y-2">
                        <input name="regNo" required placeholder="MH12AB1234" className={inputCls} aria-label="Registration number" /><input name="contractor" placeholder="Contractor (optional)" className={inputCls} aria-label="Contractor" />
                        <input name="route" placeholder="Route (optional)" className={inputCls} aria-label="Route" /><input name="seats" inputMode="numeric" placeholder="Seats" className={inputCls} aria-label="Seats" /></ActionForm></details>
                    <details><summary className="cursor-pointer text-sm font-medium text-adm-navy">Add driver / attendant</summary>
                      <ActionForm action={staffAction} submitLabel="Save" className="mt-3 space-y-2">
                        <select name="role" className={inputCls} aria-label="Role"><option value="driver">Driver</option><option value="attendant">Attendant</option></select>
                        <input name="fullName" required placeholder="Full name" className={inputCls} aria-label="Full name" />
                        <select name="gender" className={inputCls} aria-label="Gender"><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></select>
                        <select name="vehicleId" required className={inputCls} aria-label="Bus">{transport.vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg_no}</option>)}</select>
                        <Field label="Heavy-vehicle licence since (drivers)"><input name="heavySince" type="date" className={inputCls} /></Field></ActionForm></details>
                    <details><summary className="cursor-pointer text-sm font-medium text-adm-navy">Record a document</summary>
                      <ActionForm action={transportDocAction} submitLabel="Save document" className="mt-3 space-y-2">
                        <select name="docType" className={inputCls} aria-label="Document type">{Object.entries(DOC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                        <select name="vehicleId" className={inputCls} aria-label="Bus (vehicle documents)"><option value="">Bus (vehicle documents)</option>{transport.vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg_no}</option>)}</select>
                        <select name="staffId" className={inputCls} aria-label="Person (staff documents)"><option value="">Person (staff documents)</option>{transport.staff.map((s) => <option key={s.id} value={s.id}>{s.full_name} · {s.role}</option>)}</select>
                        <Field label="Issued on (required for medical)"><input name="issuedOn" type="date" className={inputCls} /></Field>
                        <Field label="Valid until"><input name="expiresOn" type="date" required className={inputCls} /></Field>
                        <input name="refLast4" maxLength={4} placeholder="Last 4 of document no." className={inputCls} aria-label="Last four characters" />
                      </ActionForm></details>
                  </div>
                ) : null}

                <div>
                  <h3 className="mb-2 font-sans text-xs font-semibold uppercase tracking-wide text-adm-mute">GPS / CCTV partner feed (AIS-140)</h3>
                  <BridgeManager canManage={manage} emptyText="No partner yet. Create a key for your existing GPS vendor to push uptime and speed data."
                    items={transport.partners.map((p) => ({ id: p.id, title: p.name, subtitle: `Last data ${ago(p.last_seen_at)}`, status: p.status, canRotate: true, canRevoke: true }))}
                    config={{ createKind: "gps_create", rotateKind: "gps_rotate", revokeKind: "gps_revoke", createLabel: "Create partner key", fields: [{ name: "name", label: "Vendor name", placeholder: "VehicleTrack" }],
                      endpoint: `{origin}/api/integrations/gps/${ctx.tenantSlug}/ingest  (Authorization: Bearer {token})`, endpointNote: "Give your GPS vendor this key. Only speed and uptime are stored, never locations." }} />
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
