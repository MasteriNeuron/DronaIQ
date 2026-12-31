import { describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
describe.runIf(pgEnabled)("real postgres smoke", () => {
  it("applies every migration on a real server", async () => {
    const d = await createRealDb();
    try { const c = await d.conn(); const r = await c.query(`select count(*)::int n from pg_proc where proname='generate_exam_paper'`); expect(r.rows[0].n).toBe(1); } finally { await d.drop(); }
  }, 300_000);
});
