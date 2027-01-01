import { DOC_API } from "@/lib/modules/documents/routes";
import { sha256Hex, validateUploadFile } from "./ui-logic";

export class ApiFailure extends Error {
  constructor(readonly status: number, readonly code: string, readonly detail?: string) { super(code); this.name = "ApiFailure"; }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
const qs = (o: Record<string, string | number | boolean | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

export const CERT_API = {
  requests: "/api/v1/certificates/requests",
  request: (id: string) => `/api/v1/certificates/requests/${id}`,
  approve: (id: string) => `/api/v1/certificates/requests/${id}/approve`,
  issue: (id: string) => `/api/v1/certificates/requests/${id}/issue`,
  transition: (id: string) => `/api/v1/certificates/requests/${id}/transition`,
  clearances: (id: string) => `/api/v1/certificates/requests/${id}/clearances`,
  issued: "/api/v1/certificates",
  revoke: (id: string) => `/api/v1/certificates/${id}/revoke`,
  types: "/api/v1/certificates/types",
} as const;

export function createDocumentsApi(f: FetchLike = (u, i) => fetch(u, i)) {
  async function req<T>(url: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try { res = await f(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }, credentials: "same-origin" }); }
    catch { throw new ApiFailure(0, "network", "Could not reach the server."); }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiFailure(res.status, (body as { error?: string }).error ?? "server_error", (body as { message?: string }).message);
    return body as T;
  }
  const post = <T>(url: string, body?: unknown) => req<T>(url, { method: "POST", body: JSON.stringify(body ?? {}) });

  return {
    list: (filters: Record<string, string | number | boolean | undefined>) => req<{ items: Doc[]; total: number; limit: number; offset: number }>(`${DOC_API.list}${qs(filters)}`),
    detail: (id: string) => req<DocDetail>(DOC_API.detail(id)),
    create: (body: Record<string, unknown>) => post<{ document: Doc }>(DOC_API.list, body),
    update: (id: string, body: Record<string, unknown>) => req<{ document: Doc }>(DOC_API.detail(id), { method: "PATCH", body: JSON.stringify(body) }),
    setStatus: (id: string, to: "active" | "archived" | "deleted", reason?: string) => post<{ document: Doc }>(DOC_API.status(id), { to, reason }),
    fileUrl: (id: string, purpose: "preview" | "download", version?: number) => req<{ url: string; mime_type: string; filename: string; version_no: number; expires_in_seconds: number; certificate_revoked: boolean }>(`${DOC_API.file(id)}${qs({ purpose, version })}`),
    share: (id: string, body: { grantee_user_id: string; can_download: boolean; ttl_days: number; note?: string }) => post<{ id: string; expires_at: string }>(DOC_API.shares(id), body),
    revokeShare: (id: string, shareId: string) => req<{ id: string }>(DOC_API.share(id, shareId), { method: "DELETE" }),
    report: () => req<Report>(DOC_API.report),
    missing: (subject_kind: "student" | "staff", category: string) => req<{ total: number; items: { id: string; name: string; admission_no: string | null; class_label: string | null }[] }>(`${DOC_API.missing}${qs({ subject_kind, category })}`),
    setRequirement: (body: { subject_kind: "student" | "staff"; category: string; label: string; required: boolean }) => post(DOC_API.requirements, body),
    audit: (filters: Record<string, string | undefined>) => req<AuditRow[]>(`${DOC_API.audit}${qs(filters)}`),
    openAttachment: (token: string) => post<{ ok: true; url: string; title: string; mime_type: string; uses_left: number } | { ok: false; reason: string }>(DOC_API.openAttachment, { token }),

    /** Whole upload: check the file, hash it, ask for a signed URL, send the bytes straight to storage, then ask the server to verify. */
    async upload(documentId: string, file: File, opts: { newExpiresOn?: string | null } = {}) {
      const problem = validateUploadFile(file);
      if (problem) throw new ApiFailure(0, "invalid_file", problem);
      const bytes = await file.arrayBuffer();
      const begun = await post<{ version_id: string; version_no: number; upload: { url: string; method: "PUT"; headers: Record<string, string> } }>(DOC_API.beginUpload(documentId), {
        mime_type: file.type, size_bytes: file.size, sha256: await sha256Hex(bytes), filename: file.name, new_expires_on: opts.newExpiresOn ?? null,
      });
      let put: Response;
      try { put = await f(begun.upload.url, { method: begun.upload.method, headers: begun.upload.headers, body: bytes }); }
      catch { throw new ApiFailure(0, "network", "The file could not be sent to storage."); }
      if (!put.ok) throw new ApiFailure(put.status, "storage_rejected", "Storage refused the file.");
      return post<{ document: Doc; replayed: boolean }>(DOC_API.confirmUpload(documentId), { version_id: begun.version_id });
    },

    // certificates (existing M25 lifecycle endpoints)
    requests: (filters: Record<string, string | number | undefined>) => req<{ items: CertRequest[] }>(`${CERT_API.requests}${qs(filters)}`),
    requestDetail: (id: string) => req<{ request: CertRequest; history: unknown[]; clearances: Clearance[]; approvals: unknown[] }>(CERT_API.request(id)),
    approveRequest: (id: string, reason?: string) => post(CERT_API.approve(id), { reason }),
    issueRequest: (id: string) => post<{ certificate: { id: string; serial_no: string } | null; replayed: boolean }>(CERT_API.issue(id), {}),
    transition: (id: string, to_status: string, reason?: string) => post(CERT_API.transition(id), { to_status, reason }),
    requestClearances: (id: string, departments?: string[]) => post(CERT_API.clearances(id), { action: "request", departments }),
    decideClearance: (id: string, body: { department: string; status: string; reason?: string; waiver_reason?: string }) => post(CERT_API.clearances(id), body),
    issued: (filters: Record<string, string | number | undefined>) => req<{ items: IssuedCert[] }>(`${CERT_API.issued}${qs(filters)}`),
    revoke: (id: string, revoked_reason: string) => post(CERT_API.revoke(id), { revoked_reason }),
    bulkRequests: (body: { type_code: string; academic_year_label: string; student_ids: string[]; idempotency_prefix: string; reason?: string }) => post<BulkResult>(DOC_API.bulkRequests, body),
    bulkIssue: (request_ids: string[]) => post<BulkResult>(DOC_API.bulkIssue, { request_ids }),
  };
}
export type DocumentsApi = ReturnType<typeof createDocumentsApi>;

export interface Doc {
  id: string; title: string; category: string; subject_kind: string; subject_id: string | null; visibility: string; status: string; tags: string[]; expires_on: string | null; campus_code: string;
  certificate_id: string | null; version_count: number; created_by: string; created_at: string; updated_at: string; ref: string;
  current: { version_no: number; mime_type: string; size_bytes: number; original_filename: string | null; confirmed_at: string } | null;
}
export interface DocDetail {
  document: Doc; access: { via: string; can_download: boolean; can_manage: boolean; can_share: boolean; certificate_revoked: boolean };
  versions: { version_no: number; status: string; mime_type: string; size_bytes: number; original_filename: string | null; sha256: string; created_at: string }[];
  shares: { id: string; grantee_user_id: string; can_download: boolean; expires_at: string }[];
}
export interface Report {
  by_category: Record<string, number>; totals: { active: number; archived: number; deleted: number }; storage_bytes: number; expiring_30: number; expired: number; pending_uploads: number;
  active_shares: number; denied_7d: number; downloads_7d: number; expiring: { id: string; title: string; category: string; expires_on: string; days_left: number }[];
  requirements: { subject_kind: string; category: string; label: string; is_required: boolean }[];
}
export interface AuditRow { id: string; document_id: string | null; title: string | null; actor_user_id: string | null; actor_role: string | null; action: string; outcome: string; via: string | null; reason: string | null; created_at: string }
export interface CertRequest { id: string; type_code: string; category: string; status: string; academic_year_label: string; subject_type: string; student_id: string | null; staff_id: string | null; reason: string | null; issued_certificate_id: string | null; version: number; created_at: string; campus_code: string }
export interface Clearance { id: string; department: string; department_label: string | null; status: string; reason: string | null; external_status: string | null; source_module: string | null }
export interface IssuedCert { id: string; certificate_type: string; serial_no: string | null; status: string; academic_year_label: string; issued_at: string | null; revoked_at: string | null; student_ref_id: string | null }
export interface BulkResult { items: { id: string; label?: string; ok: boolean; reason?: string; status?: string; serial_no?: string; certificate_id?: string; replayed?: boolean }[]; created?: number; issued?: number; failed: number }
