import { ApiError } from "@/lib/api/errors";
import type { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";
import type { z } from "zod";
import type { bulkIssueSchema, bulkRequestSchema } from "./schemas";

type Lifecycle = ReturnType<typeof createCertificateLifecycleService>;
type Actor = { tenantId: string; userId: string; role: string };
export type BulkItem = { id: string; ok: boolean; status?: string; reason?: string; replayed?: boolean; certificate_id?: string; serial_no?: string };

const reasonOf = (e: unknown) => (e instanceof ApiError ? e.code : "failed");

/**
 * One certificate request per student, submitted for review. Each item is independent and idempotent (the key is `<prefix>:<student>`),
 * so a rerun after a partial failure creates nothing twice, and one student's problem never blocks the rest.
 */
export async function bulkCreateRequests(svc: Lifecycle, actor: Actor, input: z.infer<typeof bulkRequestSchema>): Promise<{ items: BulkItem[]; created: number; failed: number }> {
  const items: BulkItem[] = [];
  for (const studentId of input.student_ids) {
    try {
      const r = await svc.createRequest(actor, {
        idempotency_key: `${input.idempotency_prefix}:${studentId}`, type_code: input.type_code, campus_code: input.campus_code, academic_year_label: input.academic_year_label,
        subject_type: "student", student_id: studentId, reason: input.reason, submit_immediately: true,
      });
      const req = (r as { request?: { id: string; status: string } }).request;
      items.push({ id: studentId, ok: true, status: req?.status, replayed: Boolean((r as { replayed?: boolean }).replayed) });
    } catch (e) { items.push({ id: studentId, ok: false, reason: reasonOf(e) }); }
  }
  return { items, created: items.filter((i) => i.ok && !i.replayed).length, failed: items.filter((i) => !i.ok).length };
}

/** Issues approved requests one by one (principal only; the lifecycle service enforces it). Serials are allocated per item, in order, with no gaps for failures. */
export async function bulkIssue(svc: Lifecycle, actor: Actor, input: z.infer<typeof bulkIssueSchema>, afterIssue?: (certificateId: string) => Promise<unknown>): Promise<{ items: BulkItem[]; issued: number; failed: number }> {
  const items: BulkItem[] = [];
  for (const id of input.request_ids) {
    try {
      const r = (await svc.issueFromRequest(actor, id, { requireSignature: input.require_signature })) as { certificate?: { id: string; serial_no?: string }; replayed?: boolean };
      items.push({ id, ok: true, replayed: Boolean(r.replayed), certificate_id: r.certificate?.id, serial_no: r.certificate?.serial_no });
      if (r.certificate?.id && afterIssue) await afterIssue(r.certificate.id).catch(() => undefined);
    } catch (e) { items.push({ id, ok: false, reason: reasonOf(e) }); }
  }
  return { items, issued: items.filter((i) => i.ok && !i.replayed).length, failed: items.filter((i) => !i.ok).length };
}
