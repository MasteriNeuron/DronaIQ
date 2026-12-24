import "server-only";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { RpcError } from "@/lib/db/rpc";
import { createExtendedDayService } from "./service";

export const extFor = () => createExtendedDayService(createAdminClient() as never);
export const actorOf = (ctx: { tenantId: string; userId: string }) => ({
  tenantId: ctx.tenantId,
  userId: ctx.userId,
});
export const queryOf = (req: Request): Record<string, string | undefined> =>
  Object.fromEntries(new URL(req.url).searchParams.entries());

/**
 * Door-level permission check only; real M35 duty, campus scope (M28),
 * guardian ownership (M4), and maker-checker separation are enforced in PostgreSQL RPCs.
 */
export const EXT_PERM = ["notifications:read", "portal:read"] as const;
export const EXT_PLUGIN = "core.rbac" as const;

export function extResult(data: unknown, status = 200) {
  if (data && typeof data === "object" && "denied" in (data as Record<string, unknown>)) {
    return NextResponse.json(data, { status: 403 });
  }
  return NextResponse.json(data, { status });
}

export function extError(err: unknown) {
  if (err instanceof RpcError) {
    if (err.code === "42501") {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 403 });
    }
    if (err.code === "P0404") {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 404 });
    }
    if (err.code === "P0409" || err.code === "23505") {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 409 });
    }
    if (err.code === "22023" || err.code === "23514" || err.code === "22P02") {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 400 });
    }
  }
  throw err;
}

/** Neutralise CSV formula injection (=, +, -, @, tab, CR) on exported cells. */
export function csvCell(val: unknown): string {
  const s = val == null ? "" : String(val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toSafeCsv(headers: string[], rows: Record<string, unknown>[]): string {
  const head = headers.map(csvCell).join(",");
  const body = rows.map((r) => headers.map((h) => csvCell(r[h])).join(","));
  return [head, ...body].join("\r\n");
}
