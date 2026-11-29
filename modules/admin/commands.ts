import { createHash } from "node:crypto";
import { z } from "zod";
import { call, rows, type Rpc } from "@/lib/db/rpc";
import { UserError } from "@/lib/admin/errors";
import { istToday, parseRupeesToPaise } from "@/lib/admin/format";
import { deriveCredential } from "@/lib/security/integrationKeys";
import type { TokenVault } from "@/modules/integrations/whatsapp/crypto";
import type { createFeeService } from "@/modules/fee-recovery/service";
import type { createCrmService } from "@/modules/admission-crm/service";
import type { createVaultService } from "@/modules/dpdp-vault/service";
import { createAdminData } from "./data";

export interface CommandDeps {
  db: Rpc;
  fees: ReturnType<typeof createFeeService>;
  crm: ReturnType<typeof createCrmService>;
  dpdp: ReturnType<typeof createVaultService>;
  tokenVault: () => TokenVault;
  masterSecret: string | undefined;
}
export interface Actor { tenantId: string; userId: string }

const id = z.uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
const parse = <T extends z.ZodType>(schema: T, input: unknown): z.output<T> => {
  const r = schema.safeParse(input);
  if (!r.success) throw new UserError(`Please check: ${r.error.issues.map((i) => i.path.join(".") || "value").join(", ")}.`);
  return r.data;
};
const optText = (max: number) => z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(max).optional());
const optDate = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.iso.date().optional());

const SECTIONS = ["general_information", "documents_and_information", "results_and_academics", "staff_teaching", "school_infrastructure"] as const;
const PURPOSES = ["educational_safety", "website_media", "promotional_comms"] as const;
const STAGES = ["new_enquiry", "whatsapp_qualified", "campus_visit", "documents", "enrolled", "lost"] as const;

export interface IssuedCredential { id: string; name: string; credential: string }

export function createAdminCommands(d: CommandDeps) {
  const issue = (scope: "tally" | "adms" | "gps", a: Actor, entityId: string, keyVersion: number) => {
    if (!d.masterSecret) throw new UserError("Integration keys are not configured on the server yet.");
    return deriveCredential(d.masterSecret, scope, a.tenantId, entityId, keyVersion);
  };

  return {
    // ---------------------------------------------------------------- fees
    async recordPayment(a: Actor, raw: unknown) {
      const i = parse(z.object({ studentId: id, amount: z.string(), method: z.enum(["cash", "cheque", "bank_transfer", "other"]), idempotencyKey: text(80) }), raw);
      const paise = parseRupeesToPaise(i.amount);
      if (!paise) throw new UserError("Enter a valid amount, e.g. 12500 or 12500.50.");
      const r = await d.fees.recordManualPayment({ tenantId: a.tenantId, studentId: i.studentId, amountPaise: paise, method: i.method, idempotencyKey: i.idempotencyKey });
      return { paymentId: r.payment_id, replayed: r.replayed, allocatedPaise: Number(r.allocated_paise), unallocatedPaise: Number(r.unallocated_paise) };
    },
    async createCollect(a: Actor, raw: unknown) {
      const i = parse(z.object({ studentId: id, amount: z.string(), bearer: z.enum(["school", "payer"]) }), raw);
      const paise = parseRupeesToPaise(i.amount);
      if (!paise) throw new UserError("Enter a valid amount.");
      const cfg = (await createAdminData(d.db, a.tenantId).fees("all", istToday())).collect;
      if (!cfg.vpa) throw new UserError("Add your school's UPI ID (upi_vpa) to the fee recovery settings before generating a QR.");
      return d.fees.createUpiQr({ tenantId: a.tenantId, studentId: i.studentId, amountPaise: paise, bearer: i.bearer, vpa: cfg.vpa, payeeName: cfg.payee_name ?? "School fees", note: "School fees" });
    },
    async setPromise(a: Actor, raw: unknown) {
      const i = parse(z.object({ invoiceId: id, promiseDate: z.iso.date(), note: optText(200) }), raw);
      await d.fees.setPromise({ tenantId: a.tenantId, invoiceId: i.invoiceId, promiseDate: i.promiseDate, note: i.note });
    },
    async retryTallyDead(a: Actor) {
      return Number(await call<number>(d.db, "tally_requeue_dead", { p_tenant_id: a.tenantId, p_actor: a.userId }));
    },

    // ---------------------------------------------------------------- admissions
    async moveLead(a: Actor, raw: unknown) {
      const i = parse(z.object({ leadId: id, to: z.enum(STAGES) }), raw);
      return d.crm.moveStage({ tenantId: a.tenantId, leadId: i.leadId, to: i.to, actorId: a.userId });
    },

    // ---------------------------------------------------------------- compliance
    async saveDisclosure(a: Actor, raw: unknown) {
      const i = parse(z.object({
        section: z.enum(SECTIONS), itemKey: z.string().regex(/^[a-z][a-z0-9_]{1,60}$/), label: text(200), value: optText(2000),
        documentKey: optText(300), selfAttested: z.boolean().default(false), issuedOn: optDate, expiryDate: optDate }), raw);
      return call<string>(d.db, "cbse_disclosure_save", {
        p_tenant_id: a.tenantId, p_section: i.section, p_item_key: i.itemKey, p_label: i.label, p_value: i.value ?? null, p_document_key: i.documentKey ?? null,
        p_self_attested: i.selfAttested, p_issued_on: i.issuedOn ?? null, p_expiry_date: i.expiryDate ?? null, p_actor: a.userId });
    },
    async publishNotice(a: Actor, raw: unknown) {
      const i = parse(z.object({ purpose: z.enum(PURPOSES), summary: text(500), fullText: z.string().trim().min(20).max(20000) }), raw);
      return d.dpdp.publishNotice({ tenantId: a.tenantId, purpose: i.purpose, summary: i.summary, textSha256: createHash("sha256").update(i.fullText).digest("hex") });
    },
    async recordConsent(a: Actor, raw: unknown) {
      const i = parse(z.object({ studentId: id, purpose: z.enum(PURPOSES), guardianName: text(120), relation: text(40),
        method: z.enum(["otp_phone", "digilocker_token", "school_record", "in_person"]), verificationRef: optText(120) }), raw);
      const notice = (await createAdminData(d.db, a.tenantId).dpdp(istToday()))?.notices.find((n) => n.purpose === i.purpose);
      if (!notice) throw new UserError("Publish a consent notice for this purpose first.");
      return d.dpdp.grantConsent({ tenantId: a.tenantId, studentId: i.studentId, purpose: i.purpose, noticeVersionId: notice.id, guardianName: i.guardianName,
        relation: i.relation, method: i.method, verificationRef: i.verificationRef, actorId: a.userId });
    },
    /** Deliberately not plugin-gated (see the vault service): a withdrawal is honoured even if the plan lapses. */
    async revokeConsent(a: Actor, raw: unknown) {
      const i = parse(z.object({ studentId: id, purpose: z.enum(PURPOSES), reason: optText(300) }), raw);
      return d.dpdp.revokeConsent({ tenantId: a.tenantId, studentId: i.studentId, purpose: i.purpose, reason: i.reason, actorId: a.userId });
    },
    async recordApaar(a: Actor, raw: unknown) {
      const i = parse(z.object({ studentId: id, flag: z.enum(["GENERATED", "REFUSED", "NOGEN", "PENDING"]), apaarId: optText(12), refusalKey: optText(300) }), raw);
      return d.dpdp.recordApaar({ tenantId: a.tenantId, studentId: i.studentId, flag: i.flag, apaarId: i.apaarId, refusalArchiveKey: i.refusalKey, actorId: a.userId });
    },
    async openBreach(a: Actor, raw: unknown) {
      const i = parse(z.object({ summary: text(1000), categories: z.array(text(60)).min(1).max(10), affected: z.coerce.number().int().min(0).max(10_000_000).optional() }), raw);
      return d.dpdp.openBreach({ tenantId: a.tenantId, summary: i.summary, categories: i.categories, affected: i.affected, actorId: a.userId });
    },
    async notifyBoard(a: Actor, raw: unknown) {
      const i = parse(z.object({ breachId: id }), raw);
      return d.dpdp.notifyBoard({ tenantId: a.tenantId, breachId: i.breachId, actorId: a.userId });
    },

    // ---------------------------------------------------------------- WhatsApp
    /** The token is encrypted (bound to this tenant) before it touches the database and is never returned, logged or echoed. */
    async saveWhatsApp(a: Actor, raw: unknown) {
      const i = parse(z.object({ wabaId: z.string().regex(/^[0-9]{5,24}$/), phoneNumberId: z.string().regex(/^[0-9]{5,24}$/), displayPhone: optText(20), token: z.string().min(20).max(1000) }), raw);
      const { ciphertext, keyVersion } = d.tokenVault().encrypt(a.tenantId, i.token);
      await call(d.db, "whatsapp_save_account", { p_tenant_id: a.tenantId, p_waba_id: i.wabaId, p_phone_number_id: i.phoneNumberId, p_display_phone: i.displayPhone ?? null, p_ciphertext: ciphertext, p_key_version: keyVersion });
    },
    async setPreference(a: Actor, raw: unknown) {
      const i = parse(z.object({ eventType: z.string().regex(/^[a-z][a-z_]*(\.[a-z][a-z_]*)+$/), audience: z.enum(["parent", "principal", "staff"]), enabled: z.boolean() }), raw);
      await call(d.db, "notification_pref_set", { p_tenant_id: a.tenantId, p_event_type: i.eventType, p_audience: i.audience, p_enabled: i.enabled, p_actor: a.userId });
    },

    // ---------------------------------------------------------------- local bridges (credentials are returned to the caller exactly once)
    async createTallyConnector(a: Actor, raw: unknown): Promise<IssuedCredential> {
      const i = parse(z.object({ name: text(80) }), raw);
      const connId = await call<string>(d.db, "tally_connector_create", { p_tenant_id: a.tenantId, p_name: i.name, p_actor: a.userId });
      return { id: connId, name: i.name, credential: issue("tally", a, connId, 1) };
    },
    async tallyConnectorAction(a: Actor, raw: unknown): Promise<IssuedCredential | null> {
      const i = parse(z.object({ connectorId: id, action: z.enum(["rotate", "revoke"]) }), raw);
      await call(d.db, "tally_connector_set_status", { p_tenant_id: a.tenantId, p_connector_id: i.connectorId, p_action: i.action, p_actor: a.userId });
      if (i.action === "revoke") return null;
      const row = rows<{ tenant_id: string; key_version: number }>(await call(d.db, "tally_connector_lookup", { p_connector_id: i.connectorId }))[0];
      if (!row || row.tenant_id !== a.tenantId) throw new UserError("That connector no longer exists.");
      return { id: i.connectorId, name: "Tally connector", credential: issue("tally", a, i.connectorId, Number(row.key_version)) };
    },
    async registerAdmsDevice(a: Actor, raw: unknown): Promise<IssuedCredential> {
      const i = parse(z.object({ serial: z.string().trim().regex(/^[A-Za-z0-9]{6,32}$/), name: text(80) }), raw);
      const devId = await call<string>(d.db, "adms_device_register", { p_tenant_id: a.tenantId, p_serial: i.serial, p_name: i.name, p_actor: a.userId });
      return { id: devId, name: i.name, credential: issue("adms", a, devId, 1) };
    },
    async admsDeviceAction(a: Actor, raw: unknown): Promise<IssuedCredential | null> {
      const i = parse(z.object({ deviceId: id, action: z.enum(["rotate", "disable", "enable"]) }), raw);
      await call(d.db, "adms_device_set_status", { p_tenant_id: a.tenantId, p_device_id: i.deviceId, p_action: i.action, p_actor: a.userId });
      if (i.action !== "rotate") return null;
      const dev = (await createAdminData(d.db, a.tenantId).bridges())?.devices.find((x) => x.id === i.deviceId);
      if (!dev) throw new UserError("That device no longer exists.");
      return { id: i.deviceId, name: dev.name, credential: issue("adms", a, i.deviceId, Number(dev.key_version)) };
    },
    async createGpsPartner(a: Actor, raw: unknown): Promise<IssuedCredential> {
      const i = parse(z.object({ name: text(80) }), raw);
      const pid = await call<string>(d.db, "transport_partner_create", { p_tenant_id: a.tenantId, p_name: i.name, p_provider: "oem", p_actor: a.userId });
      return { id: pid, name: i.name, credential: issue("gps", a, pid, 1) };
    },
    async gpsPartnerAction(a: Actor, raw: unknown): Promise<IssuedCredential | null> {
      const i = parse(z.object({ partnerId: id, action: z.enum(["rotate", "revoke"]) }), raw);
      await call(d.db, "transport_partner_set_status", { p_tenant_id: a.tenantId, p_partner_id: i.partnerId, p_action: i.action, p_actor: a.userId });
      if (i.action === "revoke") return null;
      const row = rows<{ tenant_id: string; key_version: number }>(await call(d.db, "transport_partner_lookup", { p_partner_id: i.partnerId }))[0];
      if (!row || row.tenant_id !== a.tenantId) throw new UserError("That partner no longer exists.");
      return { id: i.partnerId, name: "GPS partner", credential: issue("gps", a, i.partnerId, Number(row.key_version)) };
    },

    // ---------------------------------------------------------------- transport file
    async upsertVehicle(a: Actor, raw: unknown) {
      const i = parse(z.object({ regNo: z.string().trim().min(6).max(16), contractor: optText(120), route: optText(80), seats: z.coerce.number().int().min(1).max(200).optional() }), raw);
      return call<string>(d.db, "transport_upsert_vehicle", { p_tenant_id: a.tenantId, p_reg_no: i.regNo, p_contractor: i.contractor ?? null, p_route: i.route ?? null, p_seats: i.seats ?? null, p_actor: a.userId });
    },
    async upsertStaff(a: Actor, raw: unknown) {
      const i = parse(z.object({ role: z.enum(["driver", "attendant"]), fullName: text(120), gender: z.enum(["female", "male", "other"]), vehicleId: id, heavySince: optDate }), raw);
      return call<string>(d.db, "transport_upsert_staff", { p_tenant_id: a.tenantId, p_role: i.role, p_full_name: i.fullName, p_gender: i.gender, p_vehicle_id: i.vehicleId, p_heavy_since: i.heavySince ?? null, p_actor: a.userId });
    },
    async recordTransportDoc(a: Actor, raw: unknown) {
      const i = parse(z.object({
        docType: z.enum(["fitness", "permit", "insurance", "puc", "ais140_gps", "speed_governor", "driver_license", "police_verification", "medical_fitness"]),
        vehicleId: z.preprocess((v) => (v === "" ? undefined : v), id.optional()), staffId: z.preprocess((v) => (v === "" ? undefined : v), id.optional()),
        issuedOn: optDate, expiresOn: z.iso.date(), refLast4: optText(4), maxSpeed: z.coerce.number().int().min(1).max(200).optional() }), raw);
      return call<string>(d.db, "transport_record_document", { p_tenant_id: a.tenantId, p_doc_type: i.docType, p_vehicle_id: i.vehicleId ?? null, p_staff_id: i.staffId ?? null,
        p_issued_on: i.issuedOn ?? null, p_expires_on: i.expiresOn, p_doc_ref_last4: i.refLast4 ?? null, p_max_speed_kmph: i.docType === "speed_governor" ? (i.maxSpeed ?? 40) : null, p_actor: a.userId });
    },
  };
}
export type AdminCommands = ReturnType<typeof createAdminCommands>;
