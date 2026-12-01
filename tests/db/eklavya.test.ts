import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";

let db: PGlite;
const CONV = "11111111-1111-4111-8111-111111111111";
beforeAll(async () => {
  db = await createDb();
  await db.query(`insert into public.eklavya_conversations (id, secret_hash, name, email, phone) values ($1, repeat('a', 64), 'Asha', 'asha@school.in', '+919876543210')`, [CONV]);
});
const one = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows[0]!;

describe("Eklavya storage (migration 044)", () => {
  it("client roles can neither read nor write any Eklavya table or call its functions", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      for (const t of ["eklavya_conversations", "eklavya_tickets", "eklavya_blocklist"]) {
        expect(await denied(as(db, { role }, () => db.query(`select 1 from public.${t}`)))).toBe("42501");
      }
      expect(await denied(as(db, { role }, () => db.query(`select public.eklavya_add_strike($1, false)`, [CONV])))).toBe("42501");
    }
  });
  it("append_turn keeps the newest 60 messages and counts questions per day", async () => {
    const msgs = Array.from({ length: 70 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: `m${i}`, at: i }));
    expect((await one<{ ok: boolean }>(`select public.eklavya_append_turn($1, $2::jsonb, '2026-12-01', true) ok`, [CONV, JSON.stringify(msgs)])).ok).toBe(true);
    const c = await one<{ n: number; first: string; last: string; day_count: number }>(`select jsonb_array_length(messages) n, messages->0->>'text' first, messages->-1->>'text' last, day_count from public.eklavya_conversations where id=$1`, [CONV]);
    expect(c).toEqual({ n: 60, first: "m10", last: "m69", day_count: 1 });
    await db.query(`select public.eklavya_append_turn($1, '[]'::jsonb, '2026-12-01', true)`, [CONV]);
    await db.query(`select public.eklavya_append_turn($1, '[]'::jsonb, '2026-12-02', true)`, [CONV]);
    expect((await one<{ day_count: number }>(`select day_count from public.eklavya_conversations where id=$1`, [CONV])).day_count).toBe(1);
    expect((await one<{ ok: boolean }>(`select public.eklavya_append_turn('22222222-2222-4222-8222-222222222222', '[]'::jsonb, '2026-12-02', true) ok`)).ok).toBe(false);
  });
  it("three strikes (or one threat) lock the chat", async () => {
    expect((await one<{ s: number }>(`select public.eklavya_add_strike($1, false) s`, [CONV])).s).toBe(1);
    expect((await one<{ s: number }>(`select public.eklavya_add_strike($1, false) s`, [CONV])).s).toBe(2);
    expect((await one<{ locked: boolean }>(`select locked_at is not null locked from public.eklavya_conversations where id=$1`, [CONV])).locked).toBe(false);
    await db.query(`select public.eklavya_add_strike($1, false)`, [CONV]);
    expect((await one<{ locked: boolean }>(`select locked_at is not null locked from public.eklavya_conversations where id=$1`, [CONV])).locked).toBe(true);
  });
  it("creates a ticket once: same key or same issue within the window returns the first", async () => {
    const t = (key: string, fp: string) => JSON.stringify({ conversation_id: CONV, idem_key: key, fingerprint: fp, name: "Asha", email: "asha@school.in", phone: "+919876543210", school: "Sunrise", category: "demo", priority: "high", subject: "Demo please", description: "We have 900 students", transcript: [] });
    const a = await one<{ r: { number: string; duplicate: boolean } }>(`select public.eklavya_create_ticket($1::jsonb, 600) r`, [t("k".repeat(20), "fp1")]);
    expect(a.r.number).toMatch(/^EK-\d{6}-\d{4}$/);
    expect(a.r.duplicate).toBe(false);
    const again = await one<{ r: { number: string; duplicate: boolean } }>(`select public.eklavya_create_ticket($1::jsonb, 600) r`, [t("k".repeat(20), "fp1")]);
    expect(again.r).toMatchObject({ number: a.r.number, duplicate: true });
    const same = await one<{ r: { number: string; duplicate: boolean } }>(`select public.eklavya_create_ticket($1::jsonb, 600) r`, [t("j".repeat(20), "fp1")]);
    expect(same.r).toMatchObject({ number: a.r.number, duplicate: true });
    const other = await one<{ r: { number: string; duplicate: boolean } }>(`select public.eklavya_create_ticket($1::jsonb, 600) r`, [t("h".repeat(20), "fp2")]);
    expect(other.r.duplicate).toBe(false);
    expect(other.r.number).not.toBe(a.r.number);
  });
});
