import { json } from "./errors";
import type { MisResult } from "@/lib/modules/mis/service";

/** JSON by default; `?format=csv` returns the same figures as a download (formula cells defused by the CSV serializer). */
export function misResponse(r: MisResult & { format: string }, name: string): Response {
  if (r.format !== "csv") return json(r.data);
  return new Response(r.csv(), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"`, "Cache-Control": "no-store" } });
}
