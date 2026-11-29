/** Minimal RPC seam (satisfied by the Supabase client and by the PGlite test adapter). */
export interface RpcResult { data: unknown; error: { code?: string; message: string } | null }
export interface Rpc { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<RpcResult> }

export class RpcError extends Error {
  constructor(readonly fn: string, readonly code: string | undefined, message: string) {
    super(`${fn} failed: ${message}`);
    this.name = "RpcError";
  }
}

export async function call<T = unknown>(db: Rpc, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new RpcError(fn, error.code, error.message);
  return data as T;
}

/** Rows from a set-returning function (Supabase returns an array; scalars come back bare). */
export const rows = <T>(data: unknown): T[] => (Array.isArray(data) ? (data as T[]) : data == null ? [] : [data as T]);

export const SQLSTATE = {
  insufficient: "P0402", notFound: "P0404", notEntitled: "P0403", noAccount: "P0412", legalHold: "P0423",
  noticePending: "P0425", noConsent: "P0451",
} as const;
