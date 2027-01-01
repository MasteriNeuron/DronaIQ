import { describe, expect, it } from "vitest";
import { errorResponse } from "@/lib/api/errors";
import { RpcError } from "@/lib/db/rpc";

const mk = (code: string) => new RpcError("fn_x", code, 'duplicate key value violates unique constraint "hostels_tenant_id_code_key"');

describe("database rule errors", () => {
  it("unique violation gives a fixed plain sentence and no database text", async () => {
    const res = errorResponse(mk("23505"));
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body.error).toBe("conflict");
    expect(body.message).toMatch(/already exists/i);
    expect(JSON.stringify(body)).not.toMatch(/constraint|hostels_|duplicate key/i);
  });
  it("foreign key violation gives a plain sentence", async () => {
    const body = await errorResponse(mk("23503")).json();
    expect(body.message).toMatch(/linked to other records/i);
  });
  it("codes without a plain sentence stay bare", async () => {
    const body = await errorResponse(mk("P0409")).json();
    expect(body).toEqual({ error: "conflict" });
  });
});
