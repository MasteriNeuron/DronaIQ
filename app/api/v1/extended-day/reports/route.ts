import { NextResponse } from "next/server";
import { tenantRoute } from "@/lib/api/v1";
import { EXT_PERM, EXT_PLUGIN, actorOf, extError, extFor, extResult, queryOf, toSafeCsv } from "@/lib/modules/extended-day/http";

const KINDS = new Set(["participation", "attendance", "billing"]);

export const GET = tenantRoute(EXT_PERM, EXT_PLUGIN, async ({ req, ctx }) => {
  try {
    const q = queryOf(req);
    const kind = KINDS.has(q.kind ?? "") ? (q.kind as "participation" | "attendance" | "billing") : "participation";
    const rows = (await extFor().report(actorOf(ctx), kind)) as Record<string, unknown>[];
    if (q.format === "csv") {
      const headers = rows.length > 0 ? Object.keys(rows[0]!) : [];
      const csv = toSafeCsv(headers, rows);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="extended-day-${kind}.csv"`,
        },
      });
    }
    return extResult(rows);
  } catch (err) {
    return extError(err);
  }
});
