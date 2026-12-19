import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as } from "./harness";
import { DAY, G, NIGHT, TA, TB, U, commsDb } from "./comms-fixture";

let k: Awaited<ReturnType<typeof commsDb>>;
beforeAll(async () => {
  k = await commsDb();
  await k.template("notice", "in_app", "service", "Hello {{name}}", ["name"], { subject: "Notice for {{name}}" });
}, 180_000);
afterAll(async () => { await k?.db.close(); });

const denied = (userId: string, sql: string) => as(k.db, { role: "authenticated", userId }, async () => { try { await k.db.query(sql); return "ok"; } catch (e) { return (e as { code?: string }).code; } });
const fail = (sql: string, p: unknown[] = []) => k.x.q(sql, p).then(() => "ok", (e: { code?: string }) => e.code);
const TABLES = ["comms_audit_events", "comms_template_versions", "comms_contact_points", "comms_preferences", "comms_quiet_hours", "comms_quotas", "comms_usage_daily", "comms_emergencies", "comms_outbox"];

describe("security: RLS, grants and function privileges", () => {
  it("every new table forces RLS and gives clients and the service role no direct write access", async () => {
    const t = await k.x.q(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relname = any($1::text[])`, [TABLES]);
    expect(t).toHaveLength(TABLES.length);
    for (const r of t) expect([r.relname, r.relrowsecurity, r.relforcerowsecurity]).toEqual([r.relname, true, true]);
    for (const tb of TABLES) {
      const p = (await k.x.q(`select has_table_privilege('authenticated', $1, 'insert') i, has_table_privilege('authenticated', $1, 'update') u, has_table_privilege('authenticated', $1, 'delete') d,
        has_table_privilege('anon', $1, 'select') a, has_table_privilege('service_role', $1, 'insert') si, has_table_privilege('service_role', $1, 'update') su`, [`public.${tb}`]))[0]!;
      expect([tb, p.i, p.u, p.d, p.a, p.si, p.su]).toEqual([tb, false, false, false, false, false, false]);
    }
  });
  it("secrets are not selectable by clients: contact value, code hash, claim token, message variables", async () => {
    const col = async (tb: string, c: string) => (await k.x.q(`select has_column_privilege('authenticated', $1, $2, 'select') ok`, [`public.${tb}`, c]))[0]!.ok;
    expect(await col("comms_contact_points", "value")).toBe(false); expect(await col("comms_contact_points", "code_hash")).toBe(false); expect(await col("comms_contact_points", "value_masked")).toBe(true);
    expect(await col("comms_outbox", "payload")).toBe(false); expect(await col("comms_outbox", "claim_token")).toBe(false); expect(await col("comms_outbox", "provider_message_id")).toBe(false); expect(await col("comms_outbox", "status")).toBe(true);
  });
  it("no comms function is executable by anon, authenticated or public", async () => {
    const r = await k.x.q(`select p.proname, has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u, has_function_privilege('public', p.oid, 'execute') pu, p.prosecdef, p.proconfig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname = 'public' and p.proname like 'comms\\_%\\_v1') or (n.nspname = 'private' and p.proname like 'comms\\_%')`);
    expect(r.length).toBeGreaterThan(30);
    for (const p of r) {
      if (p.proname === "comms_is_staff" || p.proname === "comms_owns") { expect([p.a, p.pu]).toEqual([false, false]); continue; }
      expect([p.proname, p.a, p.u, p.pu]).toEqual([p.proname, false, false, false]);
      if (p.prosecdef) expect(JSON.stringify(p.proconfig), p.proname).toContain("search_path=");
    }
  });
  it("RLS: a parent reads only their own messages; staff read the school's; another school reads nothing; nobody writes", async () => {
    const own = await k.enqueue({ id: G.g1, tpl: "notice", dedupe: k.key("rls1") }); const other = await k.enqueue({ id: G.g2, tpl: "notice", dedupe: k.key("rls2") });
    const seen = (u: string) => as(k.db, { role: "authenticated", userId: u }, async () => (await k.db.query(`select id from public.comms_outbox where id = any($1::uuid[])`, [[own.id, other.id]])).rows.map((r) => (r as { id: string }).id));
    expect(await seen(U.parent1)).toEqual([own.id]); expect((await seen(U.p1)).sort()).toEqual([own.id, other.id].sort()); expect(await seen(U.pb)).toEqual([]); expect(await seen(U.teacher)).toEqual([]);
    expect(await denied(U.parent1, `select payload from public.comms_outbox`)).toBe("42501");
    expect(await denied(U.p1, `update public.comms_outbox set status = 'delivered'`)).toBe("42501");
    expect(await denied(U.p1, `insert into public.comms_outbox (tenant_id, channel, category, recipient_kind, recipient_id, template_key, dedupe_key) values ('${TA}', 'sms', 'critical', 'guardian', '${G.g1}', 'x', 'forged')`)).toBe("42501");
  });
});

describe("versioned multilingual templates", () => {
  it("versions increase, the author cannot approve, and approving retires the previous version", async () => {
    const t1 = await k.R("comms_tpl_version_create_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_key: "fee.reminder", p_channel: "email", p_locale: "en", p_category: "transactional", p_subject: "Fee", p_body: "Dear {{name}}", p_variable_keys: ["name"] });
    expect(t1.version).toBe(1);
    expect(await k.code("comms_tpl_version_approve_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_id: t1.id })).toBe("42501");
    expect(await k.code("comms_tpl_version_approve_v1", { p_tenant_id: TA, p_actor_id: U.staff, p_id: t1.id })).toBe("42501");
    await k.R("comms_tpl_version_approve_v1", { p_tenant_id: TA, p_actor_id: U.p2, p_id: t1.id });
    const t2 = await k.R("comms_tpl_version_create_v1", { p_tenant_id: TA, p_actor_id: U.staff, p_key: "fee.reminder", p_channel: "email", p_locale: "en", p_category: "transactional", p_subject: "Fee v2", p_body: "Hello {{name}}", p_variable_keys: ["name"] });
    expect(t2.version).toBe(2);
    await k.R("comms_tpl_version_approve_v1", { p_tenant_id: TA, p_actor_id: U.p2, p_id: t2.id });
    expect((await k.x.q(`select version, status from public.comms_template_versions where template_key = 'fee.reminder' order by version`)).map((r) => `${r.version}:${r.status}`)).toEqual(["1:retired", "2:approved"]);
    expect((await k.R("comms_tpl_version_approve_v1", { p_tenant_id: TA, p_actor_id: U.p2, p_id: t2.id })).replayed).toBe(true);
  });
  it("an approved version cannot be edited or deleted; a retired one cannot return", async () => {
    const id = await k.template("immutable.t", "sms", "service", "Hi {{name}}", ["name"]);
    expect(await fail(`update public.comms_template_versions set body = 'changed' where id = $1`, [id])).toBe("42501");
    expect(await fail(`delete from public.comms_template_versions where id = $1`, [id])).toBe("42501");
    const next = await k.template("immutable.t", "sms", "service", "Hi again {{name}}", ["name"]);
    expect(next).not.toBe(id);
    expect(await fail(`update public.comms_template_versions set status = 'approved' where id = $1`, [id])).toBe("42501");
  });
  it("rejects an undeclared variable, and falls back to English when a language has no approved version", async () => {
    expect(await k.code("comms_tpl_version_create_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_key: "bad.t", p_channel: "email", p_locale: "en", p_category: "service", p_subject: null, p_body: "Hi {{ghost}}", p_variable_keys: ["name"] })).toBe("22023");
    await k.template("lang.t", "in_app", "service", "Welcome {{name}}", ["name"]);
    await k.template("lang.t", "in_app", "service", "स्वागत {{name}}", ["name"], { locale: "hi" });
    const hi = await k.enqueue({ tpl: "lang.t", locale: "hi", dedupe: k.key() }); const fr = await k.enqueue({ tpl: "lang.t", locale: "fr", dedupe: k.key() });
    expect((await k.row(hi.id)).locale).toBe("hi"); expect((await k.row(fr.id)).locale).toBe("en");
  });
  it("templates are per school: another school's principal cannot approve or read them", async () => {
    const t = await k.R("comms_tpl_version_create_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_key: "iso.t", p_channel: "email", p_locale: "en", p_category: "service", p_subject: null, p_body: "x", p_variable_keys: [] });
    expect(await k.code("comms_tpl_version_approve_v1", { p_tenant_id: TB, p_actor_id: U.pb, p_id: t.id })).toBe("P0404");
    expect(await k.code("comms_tpl_version_approve_v1", { p_tenant_id: TA, p_actor_id: U.pb, p_id: t.id })).toBe("42501");
    expect(await as(k.db, { role: "authenticated", userId: U.pb }, async () => (await k.db.query(`select 1 from public.comms_template_versions where id = $1`, [t.id])).rows.length)).toBe(0);
  });
});

describe("outbox: enqueue, consent, verification, quiet hours, quotas", () => {
  it("is idempotent on the dedupe key and refuses an invalid message or a recipient from another school", async () => {
    const key = k.key("idem"); const a = await k.enqueue({ dedupe: key }); const b = await k.enqueue({ dedupe: key });
    expect(a.replayed).toBe(false); expect(b).toMatchObject({ id: a.id, replayed: true });
    const base = { p_tenant_id: TA, p_channel: "in_app", p_category: "service", p_recipient_kind: "guardian", p_recipient_id: G.g1, p_contact_point_id: null, p_template_key: "notice", p_locale: "en", p_payload: {}, p_dedupe_key: k.key(), p_source_type: null, p_source_event_id: null, p_emergency_id: null, p_now: DAY };
    expect(await k.code("comms_outbox_enqueue_v1", { ...base, p_recipient_id: G.gB })).toBe("P0404");
    expect(await k.code("comms_outbox_enqueue_v1", { ...base, p_channel: "fax" })).toBe("22023");
  });
  it("a missing template is stored as suppressed with the reason, never sent", async () => {
    expect(await k.enqueue({ tpl: "no.such.template", dedupe: k.key() })).toMatchObject({ status: "suppressed", reason: "template_missing" });
  });
  it("promotional messages need an explicit opt-in; an opt-out stops service messages; critical messages ignore the category choice", async () => {
    await k.template("promo", "in_app", "promotional", "Sale {{name}}", ["name"]); await k.template("crit", "in_app", "critical", "Alert {{name}}", ["name"]);
    expect(await k.enqueue({ tpl: "promo", category: "promotional", id: G.g2 })).toMatchObject({ status: "suppressed", reason: "no_consent" });
    const pref = (category: string, opted_in: boolean) => k.R("comms_pref_set_v1", { p_tenant_id: TA, p_actor_id: U.parent2, p_owner_kind: "guardian", p_owner_id: G.g2, p_channel: "in_app", p_category: category, p_opted_in: opted_in, p_source: "self" });
    await pref("promotional", true);
    expect(await k.enqueue({ tpl: "promo", category: "promotional", id: G.g2 })).toMatchObject({ status: "queued" });
    await pref("service", false);
    expect(await k.enqueue({ tpl: "notice", category: "service", id: G.g2 })).toMatchObject({ status: "suppressed", reason: "opted_out" });
    expect(await k.enqueue({ tpl: "crit", category: "critical", id: G.g2 })).toMatchObject({ status: "queued" });
  });
  it("consent changes only by the owner or school staff of the same school", async () => {
    const p = (actor: string, tenant = TA) => ({ p_tenant_id: tenant, p_actor_id: actor, p_owner_kind: "guardian", p_owner_id: G.g1, p_channel: "sms", p_category: "all", p_opted_in: false, p_source: "self" });
    expect(await k.code("comms_pref_set_v1", p(U.parent2))).toBe("42501");
    expect(await k.code("comms_pref_set_v1", p(U.teacher))).toBe("42501");
    expect(await k.code("comms_pref_set_v1", p(U.pb, TB))).toBe("P0404");
  });
  it("SMS needs a verified contact; critical messages may use the on-file number; contact input is validated and owner-checked", async () => {
    await k.template("sms.t", "sms", "service", "Hi {{name}}", ["name"]); await k.template("sms.crit", "sms", "critical", "Urgent {{name}}", ["name"]);
    expect(await k.enqueue({ channel: "sms", tpl: "sms.t", id: G.g1 })).toMatchObject({ status: "suppressed", reason: "contact_unverified" });
    const c = await k.R("comms_contact_register_v1", { p_tenant_id: TA, p_actor_id: U.parent1, p_owner_kind: "guardian", p_owner_id: G.g1, p_channel: "sms", p_value: "+919800000001" });
    expect(c.value_masked).toBe("+91******0001");
    expect(await k.enqueue({ channel: "sms", tpl: "sms.t", id: G.g1, contact: c.id })).toMatchObject({ status: "suppressed", reason: "contact_unverified" });
    expect(await k.enqueue({ channel: "sms", tpl: "sms.crit", category: "critical", id: G.g1 })).toMatchObject({ status: "queued" });
    await k.x.q(`update public.comms_contact_points set status = 'verified', verified_at = now() where id = $1`, [c.id]);
    expect(await k.enqueue({ channel: "sms", tpl: "sms.t", id: G.g1, contact: c.id })).toMatchObject({ status: "queued" });
    expect(await k.code("comms_contact_register_v1", { p_tenant_id: TA, p_actor_id: U.parent2, p_owner_kind: "guardian", p_owner_id: G.g1, p_channel: "sms", p_value: "+919800000009" })).toBe("42501");
    expect(await k.code("comms_contact_register_v1", { p_tenant_id: TA, p_actor_id: U.parent1, p_owner_kind: "guardian", p_owner_id: G.g1, p_channel: "email", p_value: "not-an-email" })).toBe("22023");
  });
  it("quiet hours hold back non-critical SMS until 09:00 India time but never critical messages", async () => {
    await k.template("q.t", "sms", "service", "Hi {{name}}", ["name"]); await k.template("q.c", "sms", "critical", "Now {{name}}", ["name"]);
    await k.x.q(`update public.comms_outbox set status = 'cancelled', claim_token = null, lease_expires_at = null where status in ('queued','claimed')`);
    const c = await k.verifiedContact(G.g1, "sms", "+919800000011");
    const held = await k.enqueue({ channel: "sms", tpl: "q.t", id: G.g1, contact: c, now: NIGHT });
    expect(held.status).toBe("queued");
    expect(new Date((await k.row(held.id)).next_attempt_at).toISOString()).toBe("2026-12-20T03:30:00.000Z");
    expect(await k.claim(25, NIGHT, ["sms"])).toEqual([]);
    const crit = await k.enqueue({ channel: "sms", tpl: "q.c", category: "critical", id: G.g1, contact: c, now: NIGHT });
    expect((await k.claim(25, NIGHT, ["sms"])).map((x) => x.id)).toEqual([crit.id]);
    expect((await k.claim(25, "2026-12-20T03:31:00Z", ["sms"])).map((x) => x.id)).toContain(held.id);
  });
  it("a recipient's own quiet hours apply, and the 10-a-day limit stops non-critical floods", async () => {
    await k.R("comms_quiet_hours_set_v1", { p_tenant_id: TA, p_actor_id: U.parent2, p_owner_kind: "guardian", p_owner_id: G.g2, p_starts: "12:00", p_ends: "13:00" });
    await k.template("push.t", "push", "service", "Hi {{name}}", ["name"]);
    const q1 = await k.enqueue({ channel: "push", tpl: "push.t", id: G.g2, now: DAY });
    expect(new Date((await k.row(q1.id)).next_attempt_at).toISOString()).toBe("2026-12-19T07:30:00.000Z");
    const reasons: string[] = []; for (let i = 0; i < 12; i++) { const r = await k.enqueue({ channel: "in_app", tpl: "notice", id: G.g1, dedupe: k.key("flood") }); reasons.push(r.reason ?? "queued"); }
    expect(reasons.filter((r) => r === "recipient_rate_limited").length).toBeGreaterThan(0);
  });
  it("a daily quota stops routine messages but not critical ones, and counts are exact", async () => {
    await k.R("comms_quota_set_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_channel: "email", p_daily_limit: 2 });
    expect(await k.code("comms_quota_set_v1", { p_tenant_id: TA, p_actor_id: U.staff, p_channel: "email", p_daily_limit: 5 })).toBe("42501");
    await k.template("mail.t", "email", "service", "Hi {{name}}", ["name"], { subject: "S" }); await k.template("mail.c", "email", "critical", "Now {{name}}", ["name"], { subject: "S" });
    const c1 = await k.verifiedContact(G.g1, "email", "one@example.test"), c2 = await k.verifiedContact(G.g2, "email", "two@example.test");
    const st = [await k.enqueue({ channel: "email", tpl: "mail.t", id: G.g1, contact: c1 }), await k.enqueue({ channel: "email", tpl: "mail.t", id: G.g2, contact: c2 }), await k.enqueue({ channel: "email", tpl: "mail.t", id: G.g1, contact: c1 })].map((x) => x.status === "suppressed" ? x.reason : x.status);
    expect(st).toEqual(["queued", "queued", "quota_exceeded"]);
    expect((await k.enqueue({ channel: "email", tpl: "mail.c", category: "critical", id: G.g1, contact: c1 })).status).toBe("queued");
    expect((await k.x.q(`select used from public.comms_usage_daily where tenant_id = $1 and channel = 'email'`, [TA]))[0]!.used).toBe(3);
  });
});

describe("outbox: claim, lease, retry, dead letter and provider-confirmed delivery", () => {
  const clearQueue = () => k.x.q(`update public.comms_outbox set status = 'cancelled', claim_token = null, lease_expires_at = null where status in ('queued','claimed')`);
  it("a claimed message is leased exclusively; an expired lease is retaken and the old token stops working", async () => {
    await clearQueue();
    const m = await k.enqueue({ dedupe: k.key("lease") });
    const first = (await k.claim(5, DAY, ["in_app"]))[0]!;
    expect(first.id).toBe(m.id); expect(await k.claim(5, DAY, ["in_app"])).toEqual([]);
    const second = (await k.claim(5, "2026-12-19T06:35:00Z", ["in_app"]))[0]!;
    expect(second.id).toBe(m.id); expect(second.claim_token).not.toBe(first.claim_token); expect(second.attempt).toBe(2);
    expect(await k.code("comms_outbox_report_v1", { p_id: m.id, p_claim_token: first.claim_token, p_outcome: "sent", p_rendered: { title: "T", body: "B" } })).toBe("P0409");
    const done = await k.R("comms_outbox_report_v1", { p_id: m.id, p_claim_token: second.claim_token, p_outcome: "sent", p_rendered: { title: "Notice", body: "Hello Asha" } });
    expect(done.status).toBe("delivered");
    expect(await k.code("comms_outbox_report_v1", { p_id: m.id, p_claim_token: second.claim_token, p_outcome: "sent", p_rendered: {} })).toBe("P0409");
    expect(await k.x.q(`select count(*)::int n from public.in_app_notifications where tenant_id = $1 and user_id = $2 and title = 'Notice'`, [TA, U.parent1])).toEqual([{ n: 1 }]);
  });
  it("an external send is only 'sent' (never delivered) and needs the provider's message id", async () => {
    await clearQueue();
    await k.template("ext.t", "sms", "service", "Hi {{name}}", ["name"]);
    const c = await k.verifiedContact(G.g1, "sms", "+919800000021");
    const m = await k.enqueue({ channel: "sms", tpl: "ext.t", id: G.g1, contact: c });
    const it = (await k.claim(5, DAY, ["sms"]))[0]!;
    expect(it.address).toBe("+919800000021"); expect(it.template).toMatchObject({ key: "ext.t", version: 1 });
    expect(await k.code("comms_outbox_report_v1", { p_id: m.id, p_claim_token: it.claim_token, p_outcome: "sent" })).toBe("22023");
    const sent = await k.R("comms_outbox_report_v1", { p_id: m.id, p_claim_token: it.claim_token, p_outcome: "sent", p_provider: "msg91", p_provider_message_id: "prov-1", p_cost_paise: 18 });
    expect(sent.status).toBe("sent");
    const r = await k.row(m.id);
    expect(r.payload).toEqual({}); expect(r.delivered_at).toBeNull(); expect(r.cost_paise).toBe(18);
  });
  it("provider callbacks move a message forward only; late, replayed, out-of-order and cross-school callbacks change nothing", async () => {
    const m = (await k.x.q(`select id from public.comms_outbox where provider_message_id = 'prov-1'`))[0]!;
    const upd = (s: string, tenant = TA, id = "prov-1") => k.R<boolean>("comms_outbox_delivery_update_v1", { p_tenant_id: tenant, p_provider: "msg91", p_provider_message_id: id, p_status: s, p_at: DAY });
    expect(await upd("read")).toBe(true);
    expect(await upd("delivered")).toBe(false); expect(await upd("read")).toBe(false); expect(await upd("failed")).toBe(false);
    expect((await k.row(m.id)).status).toBe("read");
    expect(await upd("delivered", TB)).toBe(false); expect(await upd("delivered", TA, "unknown")).toBe(false);
  });
  it("retries back off exponentially, then dead-letter after the last attempt; an administrator can requeue", async () => {
    await clearQueue();
    await k.template("plain.t", "in_app", "service", "No variables here", []);
    const m = await k.enqueue({ tpl: "plain.t", dedupe: k.key("retry") });
    const waits: number[] = []; let at = new Date(DAY);
    for (let i = 0; i < 5; i++) {
      const it = (await k.claim(5, at.toISOString(), ["in_app"]))[0]!;
      expect(it.id).toBe(m.id);
      const r = await k.R("comms_outbox_report_v1", { p_id: m.id, p_claim_token: it.claim_token, p_outcome: "retry", p_error_code: "provider_timeout", p_now: at.toISOString() });
      if (r.status === "dead_letter") break;
      waits.push((new Date(r.next_attempt_at).getTime() - at.getTime()) / 1000); at = new Date(r.next_attempt_at);
    }
    expect(waits.length).toBe(4); expect(waits[1]! > waits[0]! && waits[2]! > waits[1]! && waits[3]! > waits[2]!).toBe(true);
    expect(waits[0]!).toBeGreaterThanOrEqual(30); expect(waits[0]!).toBeLessThan(46);
    expect(await k.row(m.id)).toMatchObject({ status: "dead_letter", attempts: 5, error_code: "provider_timeout" });
    expect(await k.code("comms_outbox_requeue_v1", { p_tenant_id: TA, p_actor_id: U.teacher, p_id: m.id })).toBe("42501");
    expect(await k.code("comms_outbox_requeue_v1", { p_tenant_id: TB, p_actor_id: U.pb, p_id: m.id })).toBe("P0404");
    expect((await k.R("comms_outbox_requeue_v1", { p_tenant_id: TA, p_actor_id: U.staff, p_id: m.id })).status).toBe("queued");
    expect(await k.code("comms_outbox_requeue_v1", { p_tenant_id: TA, p_actor_id: U.staff, p_id: m.id })).toBe("P0409");
    expect((await k.x.q(`select count(*)::int n from public.comms_audit_events where action = 'message.dead_letter' and resource_id = $1`, [m.id]))[0]!.n).toBe(1);
  });
  it("a message whose variables were erased cannot be requeued", async () => {
    const dead = (await k.x.q(`select id from public.comms_outbox where status = 'dead_letter' and template_key = 'notice' limit 1`))[0];
    const id = dead?.id ?? (await (async () => { const m = await k.enqueue({ dedupe: k.key("erased") }); await k.x.q(`update public.comms_outbox set status = 'dead_letter', payload = '{}', claim_token = null, lease_expires_at = null where id = $1`, [m.id]); return m.id; })());
    expect(await k.code("comms_outbox_requeue_v1", { p_tenant_id: TA, p_actor_id: U.staff, p_id: id })).toBe("P0409");
  });
  it("a lease that expires on the last attempt dead-letters the message instead of looping forever", async () => {
    await clearQueue();
    const m = await k.enqueue({ dedupe: k.key("crash") });
    await k.x.q(`update public.comms_outbox set max_attempts = 1 where id = $1`, [m.id]);
    await k.claim(5, DAY, ["in_app"]);
    expect(await k.claim(5, "2026-12-19T07:00:00Z", ["in_app"])).toEqual([]);
    expect((await k.row(m.id)).status).toBe("dead_letter");
  });
  it("consent revoked after queueing stops the message at once, and again at claim time even if revoked behind the API", async () => {
    await clearQueue();
    const a = await k.enqueue({ id: G.g1, dedupe: k.key("rev1") }); const b = await k.enqueue({ id: G.g1, dedupe: k.key("rev2") });
    const pref = (opted_in: boolean) => k.R("comms_pref_set_v1", { p_tenant_id: TA, p_actor_id: U.parent1, p_owner_kind: "guardian", p_owner_id: G.g1, p_channel: "in_app", p_category: "service", p_opted_in: opted_in, p_source: "self" });
    await pref(false);
    expect([(await k.row(a.id)).status, (await k.row(b.id)).status, (await k.row(a.id)).suppress_reason]).toEqual(["suppressed", "suppressed", "opted_out"]);
    await pref(true);
    const c = await k.enqueue({ id: G.g1, dedupe: k.key("rev3") });
    await k.x.q(`update public.comms_preferences set opted_in = false where tenant_id = $1 and owner_id = $2 and channel = 'in_app' and category = 'service'`, [TA, G.g1]);
    expect(await k.claim(5, DAY, ["in_app"])).toEqual([]);
    expect((await k.row(c.id)).status).toBe("suppressed");
    await pref(true);
  });
  it("a provider STOP is a channel-wide stop that even critical messages respect on SMS; revoking a contact suppresses its waiting messages", async () => {
    await k.template("stop.c", "sms", "critical", "Urgent {{name}}", ["name"]);
    expect(await k.enqueue({ channel: "sms", tpl: "stop.c", category: "critical", id: G.g2 })).toMatchObject({ status: "queued" });
    expect(await k.R<number>("comms_provider_stop_v1", { p_tenant_id: TA, p_channel: "sms", p_phone: "+919800000002" })).toBeGreaterThanOrEqual(1);
    expect(await k.enqueue({ channel: "sms", tpl: "stop.c", category: "critical", id: G.g2 })).toMatchObject({ status: "suppressed", reason: "channel_stopped" });
    expect(await k.R<number>("comms_provider_stop_v1", { p_tenant_id: TB, p_channel: "sms", p_phone: "+919800000002" })).toBe(0);
    const c = await k.verifiedContact(G.g1, "email", "revoke@example.test");
    await k.template("rv.t", "email", "service", "Hi {{name}}", ["name"], { subject: "S" });
    const m = await k.enqueue({ channel: "email", tpl: "rv.t", id: G.g1, contact: c });
    await k.R("comms_contact_revoke_v1", { p_tenant_id: TA, p_actor_id: U.parent1, p_contact_id: c });
    expect((await k.row(m.id)).status).toBe("suppressed");
  });
  it("a guardian acknowledges only their own message", async () => {
    await k.template("ack.c", "in_app", "critical", "Alert {{name}}", ["name"]);
    const m = await k.enqueue({ tpl: "ack.c", category: "critical", id: G.g1, dedupe: k.key("ack") });
    const it = (await k.claim(50, DAY, ["in_app"])).find((x) => x.id === m.id)!;
    await k.R("comms_outbox_report_v1", { p_id: m.id, p_claim_token: it.claim_token, p_outcome: "sent", p_rendered: { title: "A", body: "B" } });
    expect(await k.code("comms_outbox_ack_v1", { p_tenant_id: TA, p_actor_id: U.parent2, p_id: m.id, p_kind: "acknowledged" })).toBe("P0404");
    expect(await k.code("comms_outbox_ack_v1", { p_tenant_id: TB, p_actor_id: U.parentB, p_id: m.id, p_kind: "acknowledged" })).toBe("P0404");
    expect((await k.R("comms_outbox_ack_v1", { p_tenant_id: TA, p_actor_id: U.parent1, p_id: m.id, p_kind: "acknowledged" })).status).toBe("acknowledged");
  });
});
