import { ZodError } from "zod";
import { RpcError } from "@/lib/db/rpc";
import { PermissionError } from "@/lib/auth/rbac";
import { PluginDisabledError } from "@/lib/plugins/registry";
import { CsvError } from "@/lib/modules/bulk-import/csv";

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message?: string) {
    super(message ?? code);
    this.name = "ApiError";
  }
}

const NO_STORE = { "Cache-Control": "no-store" };
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { ...NO_STORE, ...headers } });

const RPC_STATUS: Record<string, [number, string]> = {
  P0404: [404, "not_found"], P0403: [403, "forbidden"], P0409: [409, "conflict"], P0410: [410, "gone"], P0411: [410, "gone"],
  P0413: [409, "section_full"], P0414: [409, "session_locked"], P0415: [422, "student_not_enrolled"], P0416: [409, "period_closed"], P0417: [409, "budget_shortfall"], P0418: [503, "billing_not_configured"],
  P0430: [503, "communications_channel_unconfigured"], P0451: [409, "guardian_consent_required"], P0503: [503, "module_adapter_unavailable"],
  "23505": [409, "conflict"], "23503": [409, "conflict"], "23514": [422, "invalid_value"], "22023": [422, "invalid_value"],
  "PGRST202": [503, "database_not_ready"], "PGRST205": [503, "database_not_ready"], "42883": [503, "database_not_ready"], "42P01": [503, "database_not_ready"],
  "22P02": [422, "invalid_value"], "23502": [422, "invalid_value"], "22007": [422, "invalid_value"], "22008": [422, "invalid_value"], "42501": [403, "forbidden"], "55000": [409, "invalid_state"],
};

/** Fixed, plain sentences for the two most common database rules. Never built from the database message, so nothing internal leaks. */
const PLAIN_MESSAGE: Record<string, string> = {
  "23505": "That already exists. Change the code or name and try again.",
  "23514": "One of the values is not allowed. Check the fields (for example, codes use lowercase letters, digits and underscores) and try again.",
  "23503": "This is linked to other records (or points to something that no longer exists), so it cannot be saved or removed as it is.",
};

/** One readable sentence from validation issues, so screens can show what to fix instead of a bare code. Only our own schema messages, never database text. */
export function validationMessage(issues: { path: string; message: string }[]): string {
  const first = issues.slice(0, 3).map((i) => (!i.path || i.message.startsWith(i.path) ? i.message : `${i.path}: ${i.message}`));
  const more = issues.length > 3 ? ` (and ${issues.length - 3} more)` : "";
  return `Please check the details: ${first.join("; ")}${more}.`;
}

/** Maps any thrown value to a safe response. Database messages and stack traces never reach the client. */
export function errorResponse(e: unknown): Response {
  if (e instanceof ApiError) return json({ error: e.code, ...(e.message !== e.code ? { message: e.message } : {}) }, e.status);
  if (e instanceof PermissionError || e instanceof PluginDisabledError) return json({ error: "forbidden" }, 403);
  if (e instanceof ZodError) {
    const issues = e.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    return json({ error: "invalid_request", message: validationMessage(issues), issues }, 400);
  }
  if (e instanceof CsvError) return json({ error: "invalid_csv", message: e.message }, 400);
  if (e instanceof RpcError) {
    const hit = e.code ? RPC_STATUS[e.code] : undefined;
    if (hit) {
      if (hit[1] === "database_not_ready") console.error("[api] database function or table missing (migration not applied, or API schema cache stale)", { rpc: e.fn, code: e.code });
      const plain = e.code ? PLAIN_MESSAGE[e.code] : undefined;
      return json(plain ? { error: hit[1], message: plain } : { error: hit[1] }, hit[0]);
    }
  }
  // Server log only (never sent to the client): without this an unexpected failure leaves no trace to debug from.
  console.error("[api] unhandled error", e instanceof RpcError ? { rpc: e.fn, code: e.code, message: e.message } : e instanceof Error ? { name: e.name, message: e.message } : "non-error thrown");
  // Local development only: show the reason in the response so a failing call can be read in the browser. Never in production.
  if (process.env.NODE_ENV === "development") return json({ error: "server_error", debug: e instanceof RpcError ? { rpc: e.fn, code: e.code, message: e.message } : e instanceof Error ? { name: e.name, message: e.message } : String(e) }, 500);
  return json({ error: "server_error" }, 500);
}

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** True when a route's `id` or `...Id` path parameter is present but is not a UUID. The database would reject it as a bad UUID, which is "not found", not a server fault. */
export function hasMalformedIdParam(params: unknown): boolean {
  if (!params || typeof params !== "object") return false;
  return Object.entries(params as Record<string, unknown>).some(([k, v]) => (k === "id" || /[a-z]Id$/.test(k)) && typeof v === "string" && !UUID_SHAPE.test(v));
}

/** Cookie-authenticated writes must come from our own origin; cross-site form posts and fetches are refused. */
export function isSameOriginWrite(h: { get(n: string): string | null }): boolean {
  if (h.get("sec-fetch-site") === "cross-site") return false;
  const origin = h.get("origin"), host = h.get("host");
  if (!origin) return true;
  try { return !!host && new URL(origin).host === host; } catch { return false; }
}

export async function readJson(req: Request): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 1_000_000) throw new ApiError(413, "payload_too_large");
  try { return await req.json(); } catch { throw new ApiError(400, "invalid_json"); }
}

export const pageFrom = (url: URL) => {
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? 50) || 50));
  const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0) || 0);
  return { limit, offset };
};

export const filtersFrom = (url: URL, keys: readonly string[]) =>
  Object.fromEntries(keys.map((k) => [k, url.searchParams.get(k) ?? undefined]).filter(([, v]) => v !== undefined && v !== ""));

/**
 * A failed database call inside a service. Logs the real reason on the server and returns the safe 500.
 * In development only, the error carries the database message so the response's debug field shows it
 * (a bare "server_error" made a payroll approval failure impossible to diagnose).
 */
export function dbFailure(e: { code?: string; message?: string } | null | undefined, where: string): Error {
  // A rule the database enforces on purpose (maker-checker, duplicate, bad reference) is the caller's problem, not a server fault.
  // Our own `raise exception ... using errcode = 'P04xx'` rules carry a message written for people (e.g. "marks are locked").
  const own = e?.code && /^P0\d{3}$/.test(e.code) ? RPC_STATUS[e.code] : undefined;
  if (own) return new ApiError(own[0], own[1], e?.message);
  if (e?.code === "42501") return new ApiError(403, "forbidden", e.message);
  if (e?.code === "23505" || e?.code === "23503") return new ApiError(409, "conflict", e.message);
  if (e?.code === "23514" || e?.code === "22023") return new ApiError(422, "invalid_value", e.message);
  console.error("[api] database call failed", { where, code: e?.code, message: e?.message });
  if (process.env.NODE_ENV === "development") return new Error(`${where}: ${e?.message ?? "unknown"} (${e?.code ?? "no code"})`);
  return new ApiError(500, "server_error");
}
