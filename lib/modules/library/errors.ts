import { ApiError } from "@/lib/api/errors";

/** Minimal shape of a PostgREST / supabase-js RPC error. */
export interface LibraryRpcError { code?: string | null; message?: string | null }

/**
 * One mapping for every library RPC. Only messages written by the library functions themselves (their own SQLSTATEs
 * P0404, P0409, P0503, 42501 and 22023) are passed on. Constraint, type and cast failures (23505, 23503, 23514, 22P02, 22007, 22008)
 * carry table, column and value text from PostgreSQL, so those are replaced by a generic message.
 */
export function mapLibraryRpcError(error: LibraryRpcError): ApiError {
  const message = error.message ?? undefined;
  switch (error.code) {
    case "P0404": return new ApiError(404, "not_found", message);
    case "P0409": return message?.startsWith("campus_suspended") ? new ApiError(409, "campus_suspended", "This campus is suspended: its library can be read but not changed") : new ApiError(409, "conflict", message);
    case "42501": return new ApiError(403, "forbidden", message);
    case "P0503": return new ApiError(503, "dependency_unavailable", message);
    case "22023": return new ApiError(422, "invalid_value", message);
    case "23505": return new ApiError(409, "conflict", "That record already exists or conflicts with an existing one");
    case "23503": return new ApiError(422, "invalid_reference", "A referenced record does not exist");
    case "23514": case "22P02": case "22007": case "22008":
      return new ApiError(422, "invalid_value", "One of the values is not valid");
    case "40P01": case "40001":
      return new ApiError(409, "concurrent_update", "The record was changed at the same moment; please retry");
    default: return new ApiError(500, "server_error");
  }
}
