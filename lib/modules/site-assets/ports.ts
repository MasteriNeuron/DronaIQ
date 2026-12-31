/** Edges of the asset lifecycle. Real implementations are wired in core/wiring.ts; tests use controlled fakes and say so. */
export interface StoragePort {
  /** A fresh object key in the tenant's PRIVATE folder plus a short-lived upload link for exactly this type and size. */
  presignPrivateUpload(i: { tenantId: string; mime: string; size: number }): Promise<{ key: string; url: string; method: "PUT"; headers: Record<string, string> }>;
  head(i: { tenantId: string; key: string }): Promise<{ size: number }>;
  read(i: { tenantId: string; key: string; maxBytes: number }): Promise<Uint8Array>;
  copyToPublic(i: { tenantId: string; privateKey: string; publicKey: string; mime: string }): Promise<void>;
  remove(i: { tenantId: string; key: string }): Promise<void>;
  /** Moves a legacy public object into the tenant's private folder (same file name) and deletes the public copy. Repeatable. */
  moveToPrivate(i: { tenantId: string; publicKey: string }): Promise<void>;
  /** Rollback of moveToPrivate: puts the stored bytes back at the old public location. It never changes what the application serves. */
  restoreToPublic(i: { tenantId: string; publicKey: string }): Promise<void>;
  /** Is the object still reachable in the tenant's public folder? Used to verify a cutover. */
  publicObjectExists(i: { tenantId: string; publicKey: string }): Promise<boolean>;
  presignRead(i: { tenantId: string; key: string; seconds: number }): Promise<string>;
}

/** Malware scanning. "pending" means NO scan happened; the system never reports clean without a real verdict. */
export type ScanVerdict = "clean" | "infected" | "error" | "pending";
export interface ScannerPort { scan(i: { tenantId: string; key: string; bytes: Uint8Array }): Promise<ScanVerdict> }
export const pendingScanner: ScannerPort = { scan: async () => "pending" };

/** Publication consent for identifiable students. Module 4 owns the answer; this module only asks. */
export type ConsentState = "verified" | "missing" | "withdrawn" | "source_unavailable";
export interface ConsentPort { check(i: { tenantId: string; assetId: string; purpose: "website_publication" }): Promise<{ state: ConsentState; ref?: string }> }
/** Until Module 4 exposes its contract: unavailable, so identifiable child media can never be published. */
export const unavailableConsent: ConsentPort = { check: async () => ({ state: "source_unavailable" }) };
