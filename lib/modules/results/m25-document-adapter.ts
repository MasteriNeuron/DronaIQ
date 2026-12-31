/**
 * Frozen Module 25 (`feat/m25-documents-certificates` @ `c120d25`) integration boundary.
 *
 * Inspection finding:
 * - Frozen Module 25 supports `certificate_requests`, `certificate_type_configs`,
 *   `certificate_vault_artifacts`, and public QR verification (`v2.0`).
 * - However, `issued_certificates.certificate_type` CHECK constraint permits only
 *   `('tc','bonafide','character','study','achievement','migration')` and does NOT
 *   include a `report_card` type or external-result-document issuance endpoint.
 *
 * Per assignment rules, Module 10 does NOT modify Module 25 and does NOT create a
 * competing document vault. Live report-card PDF vault issuance stays disabled
 * (`status: 'pending_m25_contract'`) until the proposed contract below is approved:
 *
 * Proposed contract: `report-card-document.v1`
 *  Input:  { tenant_id, report_card_version_id, student_id, academic_session_id,
 *            exam_term_id, version_number, payload_sha256, rendered_html_or_pdf_bytes }
 *  Output: { artifact_id, vault_key, sha256_hash, verification_token, status }
 */
export interface ReportCardDocumentRequest {
  tenantId: string;
  reportCardVersionId: string;
  studentId: string;
  versionNumber: number;
  payloadSha256: string;
}

export interface ReportCardDocumentResult {
  status: "pending_m25_contract";
  contract: "report-card-document.v1";
  enabled: false;
  reason: string;
}

export function requestReportCardDocumentViaM25(
  input: ReportCardDocumentRequest,
): ReportCardDocumentResult {
  void input;
  return {
    status: "pending_m25_contract",
    contract: "report-card-document.v1",
    enabled: false,
    reason:
      "Frozen Module 25 (c120d25) does not yet expose a report-card issuance endpoint or `report_card` certificate type. Integration remains disabled pending owner approval of report-card-document.v1.",
  };
}
