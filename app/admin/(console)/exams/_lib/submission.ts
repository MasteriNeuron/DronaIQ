/** Reads the answer to a marks submission. The server replies 200 even when it rejects the rows, so the body decides. */
export type SubmissionRow = { row?: number; message?: string; student_id?: string };

export function describeMarksSubmission(
  res: { status?: unknown; errors?: unknown; applied?: unknown },
  nameOf: (studentId: string) => string,
): { ok: true; applied: number } | { ok: false; message: string } {
  const errors = Array.isArray(res.errors) ? (res.errors as SubmissionRow[]) : [];
  if (res.status === "rejected" || errors.length > 0) {
    const lines = errors.slice(0, 3).map((e) => {
      const who = e.student_id ? `${nameOf(e.student_id)}: ` : e.row ? `Row ${e.row}: ` : "";
      return `${who}${e.message ?? "not accepted"}`;
    });
    const more = errors.length > 3 ? ` (and ${errors.length - 3} more)` : "";
    return { ok: false, message: `Marks were not saved. ${lines.join("; ") || "The server did not accept these rows."}${more}` };
  }
  return { ok: true, applied: typeof res.applied === "number" ? res.applied : 0 };
}
