import { portalFetchJson } from "@/lib/portal/api";
import type {
  Acquisition, AuditEntry, Book, BookDetail, CampusChoices, Copy, CopyLookup, Dashboard, Discrepancy, DigitalResource, DocLink, Fine, Loan, Member, MemberDetail, NotifyRun, Paged, Policy, Receivable,
  Report, Reservation, Me,
} from "./types";

const L = "/api/v1/library";
const qs = (o: Record<string, string | number | boolean | null | undefined>): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "" && v !== false) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};
type Body = Record<string, unknown>;
type Opt = { signal?: AbortSignal };
const get = <T>(path: string, o?: Opt) => portalFetchJson<T>(path, { signal: o?.signal });
const send = <T>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: Body, headers?: Record<string, string>) => portalFetchJson<T>(path, { method, body, headers });

/** Every call the library screens make. `tests/library-ui.test.ts` checks each path against the route files, so a rename cannot leave a dead button. */
export const api = {
  campuses: (o?: Opt) => get<CampusChoices>(`${L}/campuses`, o),
  me: (o?: Opt) => get<Me>(`${L}/me`, o),
  dashboard: (campus?: string, o?: Opt) => get<Dashboard>(`${L}/dashboard${qs({ campus_id: campus })}`, o),
  policy: (o?: Opt) => get<Policy>(`${L}/policy`, o),
  updatePolicy: (b: Body) => send<Policy>("PATCH", `${L}/policy`, b),

  books: (f: { q?: string; category?: string; campus_id?: string; limit?: number; offset?: number } = {}, o?: Opt) => get<{ items: Book[] }>(`${L}/books${qs(f)}`, o),
  createBook: (b: Body) => send<Book>("POST", `${L}/books`, b),
  updateBook: (id: string, b: Body) => send<Book>("PATCH", `${L}/books/${id}`, b),
  bookDetail: (id: string, o?: Opt) => get<BookDetail>(`${L}/books/${id}/detail`, o),
  setBookCampus: (id: string, campusId: string) => send<Body>("POST", `${L}/books/${id}/campus`, { campus_id: campusId }),
  copies: (bookId: string, o?: Opt) => get<{ items: Copy[] }>(`${L}/books/${bookId}/copies`, o),
  addCopy: (bookId: string, b: Body) => send<Body>("POST", `${L}/books/${bookId}/copies`, b),
  setCopyStatus: (bookId: string, copyId: string, b: Body) => send<Body>("POST", `${L}/books/${bookId}/copies/${copyId}/status`, b),
  stocktake: (bookId: string, observed: string[]) => send<Body>("POST", `${L}/books/${bookId}/stocktake`, { observed_accessions: observed }),
  lookupCopy: (code: string, o?: Opt) => get<CopyLookup>(`${L}/copies/lookup${qs({ code })}`, o),
  discrepancies: (status?: string, o?: Opt) => get<{ items: Discrepancy[] }>(`${L}/stock/discrepancies${qs({ status })}`, o),
  ackDiscrepancy: (id: string) => send<Body>("POST", `${L}/stock/discrepancies/${id}/acknowledge`),
  reconcile: (bookId?: string) => send<Body>("POST", `${L}/stock/reconcile`, bookId ? { book_id: bookId } : {}),

  loans: (f: { status?: string; overdue?: boolean; q?: string; campus_id?: string; book_id?: string; limit?: number; offset?: number } = {}, o?: Opt) => get<Paged<Loan>>(`${L}/loans${qs(f)}`, o),
  overdueCsvUrl: `${L}/loans?format=csv`,
  issue: (b: Body, key: string) => send<Loan & { replayed?: boolean }>("POST", `${L}/loans`, { ...b, idempotency_key: key }),
  returnLoan: (id: string, b: Body) => send<Loan & { replayed?: boolean }>("POST", `${L}/loans/${id}/return`, b),
  renew: (id: string, key: string) => send<Body>("POST", `${L}/loans/${id}/renew`, undefined, { "Idempotency-Key": key }),
  reservations: (f: { status?: string; book_id?: string; campus_id?: string; limit?: number; offset?: number } = {}, o?: Opt) => get<Paged<Reservation>>(`${L}/reservations${qs(f)}`, o),
  reserve: (b: Body, key: string) => send<Body>("POST", `${L}/reservations`, { ...b, idempotency_key: key }),
  cancelReservation: (id: string) => send<Body>("POST", `${L}/reservations/${id}/cancel`),
  expireReservations: () => send<Body>("POST", `${L}/reservations/expire`),

  members: (f: { type?: string; q?: string; campus_id?: string; limit?: number; offset?: number } = {}, o?: Opt) => get<Paged<Member>>(`${L}/members${qs(f)}`, o),
  member: (type: string, id: string, o?: Opt) => get<MemberDetail>(`${L}/members/${type}/${id}`, o),
  noDues: (studentId: string, o?: Opt) => get<{ library_cleared: boolean; open_loans: number; pending_fines: number; pending_fine_paise: number; active_collections: number; open_disputes: number }>(`${L}/students/${studentId}/no-dues`, o),

  fines: (f: { status?: string; campus_id?: string; limit?: number; offset?: number } = {}, o?: Opt) => get<Paged<Fine> & { sum_paise: number }>(`${L}/fines${qs(f)}`, o),
  waive: (loanId: string, reason: string) => send<Body>("POST", `${L}/loans/${loanId}/waive-fine`, { fine_waiver_reason: reason }),
  openDispute: (loanId: string, reason: string) => send<Body>("POST", `${L}/loans/${loanId}/dispute`, { reason }),
  resolveDispute: (id: string, accept: boolean, note: string) => send<Body>("POST", `${L}/fines/disputes/${id}/resolve`, { accept, note }),
  requestCollection: (loanId: string, key: string) => send<Body>("POST", `${L}/loans/${loanId}/collection`, undefined, { "Idempotency-Key": key }),
  settleCollection: (feeRequestId: string) => send<Body>("POST", `${L}/fines/collections/settle`, { fee_request_id: feeRequestId }),

  digital: (campus?: string, o?: Opt) => get<{ items: DigitalResource[] }>(`${L}/digital${qs({ campus_id: campus })}`, o),
  saveLicence: (bookId: string, b: Body) => send<Body>("POST", `${L}/books/${bookId}/digital/licenses`, b),
  setLicenceActive: (id: string, active: boolean) => send<Body>("POST", `${L}/digital-licenses/${id}/active`, { active }),
  openDigital: (bookId: string) => send<{ book_id: string; license_id: string; url: string; expires_in: number }>("POST", `${L}/books/${bookId}/digital/access`),

  acquisitions: (f: { status?: string; limit?: number; offset?: number } = {}, o?: Opt) => get<Paged<Acquisition>>(`${L}/acquisitions${qs(f)}`, o),
  propose: (b: Body) => send<Acquisition>("POST", `${L}/acquisitions/propose`, b),
  receivable: (itemId: string, o?: Opt) => get<Receivable>(`${L}/acquisitions/items/${itemId}/receivable`, o),
  receive: (itemId: string, b: Body) => send<Body>("POST", `${L}/acquisitions/items/${itemId}/receive`, b),
  closeAcquisition: (id: string, reason: string) => send<Body>("POST", `${L}/acquisitions/${id}/close`, { reason }),

  report: (f: { kind: string; from?: string; to?: string; campus_id?: string }, o?: Opt) => get<Report>(`${L}/reports${qs(f)}`, o),
  audit: (f: { action?: string; from?: string; to?: string; limit?: number; offset?: number } = {}, o?: Opt) => get<Paged<AuditEntry>>(`${L}/audit${qs(f)}`, o),
  docs: (entityType: string, entityId: string, o?: Opt) => get<{ items: DocLink[] }>(`${L}/documents${qs({ entity_type: entityType, entity_id: entityId })}`, o),
  linkDoc: (b: Body) => send<DocLink>("POST", `${L}/documents`, b),
  unlinkDoc: (id: string) => send<Body>("DELETE", `${L}/documents/${id}`),
  runNotices: () => send<NotifyRun>("POST", `${L}/notifications/run`, {}),
} as const;

/** The paths above, with an example id, for the contract test. */
export const API_PATHS: ReadonlyArray<{ method: string; path: string }> = [
  ["GET", `${L}/campuses`], ["GET", `${L}/me`], ["GET", `${L}/dashboard`], ["GET", `${L}/policy`], ["PATCH", `${L}/policy`],
  ["GET", `${L}/books`], ["POST", `${L}/books`], ["PATCH", `${L}/books/ID`], ["GET", `${L}/books/ID/detail`], ["POST", `${L}/books/ID/campus`],
  ["GET", `${L}/books/ID/copies`], ["POST", `${L}/books/ID/copies`], ["POST", `${L}/books/ID/copies/ID/status`], ["POST", `${L}/books/ID/stocktake`],
  ["GET", `${L}/copies/lookup`], ["GET", `${L}/stock/discrepancies`], ["POST", `${L}/stock/discrepancies/ID/acknowledge`], ["POST", `${L}/stock/reconcile`],
  ["GET", `${L}/loans`], ["POST", `${L}/loans`], ["POST", `${L}/loans/ID/return`], ["POST", `${L}/loans/ID/renew`],
  ["GET", `${L}/reservations`], ["POST", `${L}/reservations`], ["POST", `${L}/reservations/ID/cancel`], ["POST", `${L}/reservations/expire`],
  ["GET", `${L}/members`], ["GET", `${L}/members/student/ID`], ["GET", `${L}/students/ID/no-dues`],
  ["GET", `${L}/fines`], ["POST", `${L}/loans/ID/waive-fine`], ["POST", `${L}/loans/ID/dispute`], ["POST", `${L}/fines/disputes/ID/resolve`], ["POST", `${L}/loans/ID/collection`], ["POST", `${L}/fines/collections/settle`],
  ["GET", `${L}/digital`], ["POST", `${L}/books/ID/digital/licenses`], ["POST", `${L}/digital-licenses/ID/active`], ["POST", `${L}/books/ID/digital/access`],
  ["GET", `${L}/acquisitions`], ["POST", `${L}/acquisitions/propose`], ["GET", `${L}/acquisitions/items/ID/receivable`], ["POST", `${L}/acquisitions/items/ID/receive`], ["POST", `${L}/acquisitions/ID/close`],
  ["GET", `${L}/reports`], ["GET", `${L}/audit`], ["GET", `${L}/documents`], ["POST", `${L}/documents`], ["DELETE", `${L}/documents/ID`], ["POST", `${L}/notifications/run`],
].map(([method, path]) => ({ method: method!, path: path! }));
