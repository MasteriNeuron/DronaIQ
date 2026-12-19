import { ApiError } from "@/lib/api/errors";

/** Minimal shape of a PostgREST / supabase-js RPC error. */
export interface LibraryRpcError { code?: string | null; message?: string | null }

/**
 * One mapping for every library RPC so no database failure is reported as a generic 500 when the caller can act on it.
 * Database messages are written by the library functions themselves (no row data, no SQL) and are safe to show.
 */
export function mapLibraryRpcError(error: LibraryRpcError): ApiError {
  const message = error.message ?? undefined;
  switch (error.code) {
    case "P0404": return new ApiError(404, "not_found", message);
    case "P0409": return new ApiError(409, "conflict", message);
    case "23505": return new ApiError(409, "conflict", message);
    case "42501": return new ApiError(403, "forbidden", message);
    case "P0503": return new ApiError(503, "dependency_unavailable", message);
    case "22023": case "22P02": case "23503": case "23514": case "22007": case "22008":
      return new ApiError(422, "invalid_value", message);
    case "40P01": case "40001":
      return new ApiError(409, "concurrent_update", "The record was changed at the same moment; please retry");
    default: return new ApiError(500, "server_error");
  }
}
