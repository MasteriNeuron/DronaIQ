import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { decryptSecret, encryptSecret } from "@/lib/modules/ai-orchestrator/provider-crypto";
import { isIstQuietHours, recipientHash, renderCommsTemplate, verifyCommsWebhookSignature } from "@/lib/modules/comms/service";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { as, createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const ADMIN_A = "10000000-0000-4000-8000-0000000000a1";
const ADMIN_B = "10000000-0000-4000-8000-0000000000b1";
const PARENT_A = "10000000-0000-4000-8000-0000000000a2";
const PARENT_A2 = "10000000-0000-4000-8000-0000000000a3";
const PARENT_B = "10000000-0000-4000-8000-0000000000b2";
const STUDENT_A = "20000000-0000-4000-8000-0000000000a1";
const STUDENT_A2 = "20000000-0000-4000-8000-0000000000a2";
const STUDENT_B = "20000000-0000-4000-8000-0000000000b1";
const GUARDIAN_A = "30000000-0000-4000-8000-0000000000a1";
const GUARDIAN_A2 = "30000000-0000-4000-8000-0000000000a2";
const GUARDIAN_B = "30000000-0000-4000-8000-0000000000b1";
const ENCRYPTION_KEY = Buffer.alloc(32, 19);
const HASH_SECRET = "test-only-comms-hash-secret";
const TABLES = ["comms_channel_configs", "comms_templates", "comms_guardian_consents", "comms_broadcasts", "comms_delivery_logs"];

let db: PGlite;
let rpc: Rpc;
let templateId: string;
let broadcastCounter = 0;
const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const failCode = async (fn: string, args: Record<string, unknown>) => {
  try { await call(rpc, fn, args); } catch (e) { if (e instanceof RpcError) return e.code; throw e; }
  throw new Error(`${fn} unexpectedly succeeded`);
};

async function createBroadcast(priority: "normal" | "urgent" = "normal") {
  broadcastCounter += 1;
  return call<{ id: string }>(rpc, "comms_broadcast_create", {
    p_tenant_id: TA, p_actor: ADMIN_A,
    p_data: {
      channel: "sms_dlt", template_id: templateId, title: `Test broadcast ${broadcastCounter}`,
      audience_type: "all_school", audience_filter_json: {}, template_params_json: {},
      priority, scheduled_for: null,
    },
  });
}

beforeAll(async () => {
  db = await createDb();
  rpc = pgliteRpc(db);
  await db.exec(`
    insert into auth.users (id) values ('${ADMIN_A}'), ('${ADMIN_B}'), ('${PARENT_A}'), ('${PARENT_A2}'), ('${PARENT_B}');
    insert into public.tenants (id, slug, board, name) values
      ('${TA}', 'comms-a', 'CBSE', 'Comms School A'), ('${TB}', 'comms-b', 'CBSE', 'Comms School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${ADMIN_A}', 'principal', 'active'), ('${TB}', '${ADMIN_B}', 'principal', 'active'),
      ('${TA}', '${PARENT_A}', 'parent', 'active'), ('${TA}', '${PARENT_A2}', 'parent', 'active'),
      ('${TB}', '${PARENT_B}', 'parent', 'active');
    insert into public.students (id, tenant_id, admission_no, full_name, class_label, section, guardian_phone) values
      ('${STUDENT_A}', '${TA}', 'CA1', 'A Student', 'Class 1', 'A', '+919876543210'),
      ('${STUDENT_A2}', '${TA}', 'CA2', 'A Student 2', 'Class 1', 'A', '+919876543211'),
      ('${STUDENT_B}', '${TB}', 'CB1', 'B Student', 'Class 2', 'B', '+919876543212');
    insert into public.guardians (id, tenant_id, user_id, full_name, phone, email) values
      ('${GUARDIAN_A}', '${TA}', '${PARENT_A}', 'Guardian A', '+919876543210', 'a@example.test'),
      ('${GUARDIAN_A2}', '${TA}', '${PARENT_A2}', 'Guardian A2', '+919876543211', 'a2@example.test'),
      ('${GUARDIAN_B}', '${TB}', '${PARENT_B}', 'Guardian B', '+919876543212', 'b@example.test');
    insert into public.student_guardians (tenant_id, student_id, guardian_id) values
      ('${TA}', '${STUDENT_A}', '${GUARDIAN_A}'), ('${TA}', '${STUDENT_A2}', '${GUARDIAN_A2}'),
      ('${TB}', '${STUDENT_B}', '${GUARDIAN_B}');
  `);
});

afterAll(async () => { await db?.close(); });

describe("TRAI DLT and WhatsApp broadcast compliance", () => {
  it("forces RLS, keeps config ciphertext unreadable, and pins RPC privileges", async () => {
    const rls = await q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select relname, relrowsecurity, relforcerowsecurity from pg_class where relname = any($1::text[]) order by relname`,
      [TABLES],
    );
    expect(rls).toHaveLength(5);
    for (const table of rls) expect(table).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });

    for (const table of TABLES) {
      const cols = await q<{ attname: string; attnotnull: boolean }>(
        `select a.attname, a.attnotnull from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relname=$1 and a.attname='tenant_id'`,
        [table],
      );
      expect(cols[0]?.attnotnull, table).toBe(true);
      const writes = await q<{ can_select: boolean; can_insert: boolean; can_update: boolean; can_delete: boolean }>(
        `select has_table_privilege('authenticated',$1,'select') can_select,
          has_table_privilege('authenticated',$1,'insert') can_insert,
          has_table_privilege('authenticated',$1,'update') can_update,
          has_table_privilege('authenticated',$1,'delete') can_delete`,
        [`public.${table}`],
      );
      expect(writes[0]?.can_insert, table).toBe(false);
      expect(writes[0]?.can_update, table).toBe(false);
      expect(writes[0]?.can_delete, table).toBe(false);
      expect(await q(`select policyname from pg_policies where schemaname='public' and tablename=$1 and cmd <> 'SELECT'`, [table])).toEqual([]);
    }
    expect((await q<{ can_select: boolean }>(`select has_table_privilege('authenticated','public.comms_channel_configs','select') can_select`))[0]?.can_select).toBe(false);
    expect(await q(`select policyname from pg_policies where schemaname='public' and tablename='comms_channel_configs'`)).toEqual([]);

    const functions = await q<{ proc: string; cfg: string[] | null; anon: boolean; authenticated: boolean; service_role: boolean }>(`
      select p.oid::regprocedure::text proc, p.proconfig cfg,
        has_function_privilege('anon', p.oid, 'execute') anon,
        has_function_privilege('authenticated', p.oid, 'execute') authenticated,
        has_function_privilege('service_role', p.oid, 'execute') service_role
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.prosecdef and p.proname like 'comms_%'
    `);
    expect(functions.length).toBeGreaterThan(10);
    for (const fn of functions) {
      expect(fn.cfg?.join(","), fn.proc).toContain('search_path=""');
      expect(fn.anon, fn.proc).toBe(false);
      expect(fn.authenticated, fn.proc).toBe(false);
      expect(fn.service_role, fn.proc).toBe(true);
    }
  });

  it("encrypts provider keys with tenant-bound AES-GCM and rejects incomplete DLT setup", async () => {
    const encrypted = encryptSecret("school-provider-secret", TA, ENCRYPTION_KEY);
    expect(encrypted).not.toContain("school-provider-secret");
    expect(decryptSecret(encrypted, TA, ENCRYPTION_KEY)).toBe("school-provider-secret");
    expect(() => decryptSecret(encrypted, TB, ENCRYPTION_KEY)).toThrow();
    expect(recipientHash(TA, "sms_dlt", "+919876543210", HASH_SECRET)).not.toBe(recipientHash(TB, "sms_dlt", "+919876543210", HASH_SECRET));

    expect(await failCode("comms_config_upsert", {
      p_tenant_id: TA, p_actor: ADMIN_A, p_data: { channel: "sms_dlt", provider_key: "textlocal", is_enabled: true },
    })).toBe("22023");
    expect(await failCode("comms_template_upsert", {
      p_tenant_id: TA, p_actor: ADMIN_A, p_data: {
        channel: "sms_dlt", template_key: "invalid_dlt", name: "Missing DLT ID", category: "utility",
        sender_id: "ABCD12", body_template: "Hello {#var#}", variable_keys: ["name"], approval_status: "approved",
      },
    })).toBe("22023");

    const saved = await call<unknown[]>(rpc, "comms_config_upsert", {
      p_tenant_id: TA, p_actor: ADMIN_A,
      p_data: {
        channel: "sms_dlt", provider_key: "textlocal", dlt_entity_id: "123456789012",
        default_sender_id: "ABCD12", encrypted_api_key: encrypted, key_last4: "cret",
        is_enabled: true, quiet_hours_start: "21:00", quiet_hours_end: "09:00",
      },
    });
    expect(JSON.stringify(saved)).not.toContain("school-provider-secret");
    const stored = await q<{ encrypted_api_key: string; key_last4: string }>(
      `select encrypted_api_key, key_last4 from public.comms_channel_configs where tenant_id=$1`, [TA],
    );
    expect(stored[0]).toMatchObject({ encrypted_api_key: encrypted, key_last4: "cret" });
    const publicView = await call<unknown>(rpc, "comms_config_list", { p_tenant_id: TA });
    expect(JSON.stringify(publicView)).not.toContain("encrypted_api_key");
    expect(JSON.stringify(publicView)).not.toContain(encrypted);

    const template = await call<Array<{ id: string }>>(rpc, "comms_template_upsert", {
      p_tenant_id: TA, p_actor: ADMIN_A,
      p_data: {
        channel: "sms_dlt", template_key: "school_notice", name: "School Notice", category: "utility",
        dlt_template_id: "123456789012345", sender_id: "ABCD12", body_template: "Notice: {#var#}",
        variable_keys: ["notice"], approval_status: "approved",
      },
    });
    templateId = template[0]!.id;
  });

  it("blocks normal quiet-hour sends, enforces opt-outs, and idempotently queues urgent notices", async () => {
    expect(isIstQuietHours(new Date("2026-11-30T15:30:00.000Z"))).toBe(true);
    expect(isIstQuietHours(new Date("2026-11-30T05:30:00.000Z"))).toBe(false);
    expect(renderCommsTemplate("Hello {#var#}, {{2}}", ["name", "school"], { name: "A", school: "B" })).toBe("Hello A, B");
    expect(() => renderCommsTemplate("Hello {{1}}", ["name"], {})).toThrow(/missing_template_variable/);

    const normal = await createBroadcast("normal");
    const hashes = [{
      guardian_id: GUARDIAN_A, student_id: STUDENT_A,
      recipient_hash: recipientHash(TA, "sms_dlt", "+919876543210", HASH_SECRET),
    }];
    const blocked = await call<{ status: string }>(rpc, "comms_broadcast_queue", {
      p_tenant_id: TA, p_actor: ADMIN_A, p_broadcast_id: normal.id, p_hashes: hashes,
      p_now: "2026-11-30T15:30:00.000Z",
    });
    expect(blocked.status).toBe("blocked_quiet_hours");
    expect(await q(`select id from public.comms_delivery_logs where tenant_id=$1 and broadcast_id=$2`, [TA, normal.id])).toHaveLength(0);

    const optOut = await call<{ id: string }>(rpc, "comms_broadcast_create", {
      p_tenant_id: TA, p_actor: ADMIN_A,
      p_data: { channel: "sms_dlt", template_id: templateId, title: "Opt-out test", audience_type: "all_school",
        audience_filter_json: {}, template_params_json: {}, priority: "normal" },
    });
    const twoHashes = [
      { guardian_id: GUARDIAN_A, student_id: STUDENT_A, recipient_hash: recipientHash(TA, "sms_dlt", "+919876543210", HASH_SECRET) },
      { guardian_id: GUARDIAN_A2, student_id: STUDENT_A2, recipient_hash: recipientHash(TA, "sms_dlt", "+919876543211", HASH_SECRET) },
    ];
    const queueArgs = { p_tenant_id: TA, p_actor: ADMIN_A, p_broadcast_id: optOut.id, p_hashes: twoHashes, p_now: "2026-11-30T06:00:00.000Z" };
    const first = await call<{ status: string; skipped_opt_out_count: number }>(rpc, "comms_broadcast_queue", queueArgs);
    expect(first).toMatchObject({ status: "completed", skipped_opt_out_count: 2 });
    await call(rpc, "comms_broadcast_queue", queueArgs);
    expect(await q(`select id from public.comms_delivery_logs where tenant_id=$1 and broadcast_id=$2`, [TA, optOut.id])).toHaveLength(2);
    expect((await q<{ status: string }>(`select status from public.comms_delivery_logs where broadcast_id=$1`, [optOut.id])).every((r) => r.status === "skipped_opt_out")).toBe(true);

    const urgent = await createBroadcast("urgent");
    const urgentHashes = [
      { guardian_id: GUARDIAN_A, student_id: STUDENT_A, recipient_hash: recipientHash(TA, "sms_dlt", "+919876543210", HASH_SECRET) },
      { guardian_id: GUARDIAN_A2, student_id: STUDENT_A2, recipient_hash: recipientHash(TA, "sms_dlt", "+919876543211", HASH_SECRET) },
    ];
    const queued = await call<{ status: string; queued_count: number }>(rpc, "comms_broadcast_queue", {
      p_tenant_id: TA, p_actor: ADMIN_A, p_broadcast_id: urgent.id, p_hashes: urgentHashes,
      p_now: "2026-11-30T15:30:00.000Z",
    });
    expect(queued).toMatchObject({ status: "queued", queued_count: 2 });
    await call(rpc, "comms_broadcast_queue", {
      p_tenant_id: TA, p_actor: ADMIN_A, p_broadcast_id: urgent.id, p_hashes: urgentHashes,
      p_now: "2026-11-30T15:30:00.000Z",
    });
    expect(await q(`select id from public.comms_delivery_logs where tenant_id=$1 and broadcast_id=$2`, [TA, urgent.id])).toHaveLength(2);
    expect((await q<{ opted_in: boolean }>(`select opted_in from public.comms_guardian_consents where tenant_id=$1 and guardian_id=$2`, [TA, GUARDIAN_A]))[0]?.opted_in ?? false).toBe(false);
  });

  it("keeps delivery webhooks monotonic, processes STOP, and scopes parental consent", async () => {
    const b = await createBroadcast("urgent");
    const [delivery] = await q<{ id: string; recipient_hash: string }>(`insert into public.comms_delivery_logs
      (tenant_id, broadcast_id, guardian_id, student_id, channel, recipient_hash, status, provider_message_id)
      values ($1,$2,$3,$4,'sms_dlt',$5,'sent','provider-msg-1') returning id, recipient_hash`,
    [TA, b.id, GUARDIAN_A, STUDENT_A, recipientHash(TA, "sms_dlt", "+919876543210", HASH_SECRET)]);
    const raw = JSON.stringify({ event: "delivered" });
    const sig = `sha256=${createHmac("sha256", "webhook-secret").update(raw).digest("hex")}`;
    expect(verifyCommsWebhookSignature(raw, sig, "webhook-secret")).toBe(true);
    expect(verifyCommsWebhookSignature(`${raw} `, sig, "webhook-secret")).toBe(false);
    expect(verifyCommsWebhookSignature(raw, sig, "wrong-secret")).toBe(false);

    await call(rpc, "comms_webhook_delivery_update", { p_tenant_id: TA, p_provider_message_id: "provider-msg-1", p_status: "delivered" });
    await call(rpc, "comms_webhook_delivery_update", { p_tenant_id: TA, p_provider_message_id: "provider-msg-1", p_status: "read" });
    await call(rpc, "comms_webhook_delivery_update", { p_tenant_id: TA, p_provider_message_id: "provider-msg-1", p_status: "sent" });
    expect((await q<{ status: string }>(`select status from public.comms_delivery_logs where id=$1`, [delivery!.id]))[0]?.status).toBe("read");
    expect(await call<boolean>(rpc, "comms_stop_opt_out_phone", { p_tenant_id: TA, p_channel: "sms_dlt", p_phone: "+919876543210" })).toBe(true);
    expect((await q<{ opted_in: boolean; source: string }>(
      `select opted_in, source from public.comms_guardian_consents where tenant_id=$1 and guardian_id=$2 and channel='sms_dlt'`, [TA, GUARDIAN_A],
    ))[0]).toMatchObject({ opted_in: false, source: "webhook_stop" });
    const audit = await q<{ metadata: unknown }>(`select metadata from public.dpdp_audit_logs where tenant_id=$1 and action='comms.guardian_consent_updated'`, [TA]);
    expect(JSON.stringify(audit)).not.toContain("9876543210");

    await call(rpc, "comms_parent_preference_update", { p_tenant_id: TA, p_actor: PARENT_A, p_channel: "whatsapp", p_opted_in: true });
    await call(rpc, "comms_parent_preference_update", { p_tenant_id: TA, p_actor: PARENT_A2, p_channel: "sms_dlt", p_opted_in: true });
    expect((await q<{ guardian_id: string; opted_in: boolean }>(
      `select guardian_id, opted_in from public.comms_guardian_consents where tenant_id=$1 and channel='sms_dlt' and guardian_id=$2`, [TA, GUARDIAN_A2],
    ))[0]).toMatchObject({ guardian_id: GUARDIAN_A2, opted_in: true });
    expect(await failCode("comms_parent_preference_update", { p_tenant_id: TB, p_actor: PARENT_A, p_channel: "sms_dlt", p_opted_in: true })).toBe("P0404");

    const parentRows = await as(db, { role: "authenticated", userId: PARENT_A }, () =>
      q<{ guardian_id: string }>(`select guardian_id from public.comms_guardian_consents where tenant_id=$1`, [TA]),
    );
    expect(parentRows.every((row) => row.guardian_id === GUARDIAN_A)).toBe(true);
    await expect(as(db, { role: "authenticated", userId: PARENT_A }, () =>
      q(`select encrypted_api_key from public.comms_channel_configs where tenant_id=$1`, [TA]),
    )).rejects.toBeTruthy();
  });
});
