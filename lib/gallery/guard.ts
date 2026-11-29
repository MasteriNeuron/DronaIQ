export interface MediaRecord {
  id: string;
  storageKey: string;
  kind: "image" | "video";
  album: string | null;
  caption: string | null;
  altText: string;
  containsStudents: boolean;
  parentalConsentVerified: boolean;
  isPublic: boolean;
  sortOrder: number;
}

export class ConsentRequiredError extends Error {
  constructor() {
    super("Verified parental consent is required before student media can be public");
    this.name = "ConsentRequiredError";
  }
}

/** DPDP gate for rendering: student-identifying media needs parental_consent_verified === true. */
export function isPubliclyRenderable(m: Pick<MediaRecord, "isPublic" | "containsStudents" | "parentalConsentVerified">): boolean {
  if (m.isPublic !== true) return false;
  return m.containsStudents === false || m.parentalConsentVerified === true;
}

export function filterPublicGallery<T extends Pick<MediaRecord, "isPublic" | "containsStudents" | "parentalConsentVerified">>(items: T[]): T[] {
  return items.filter(isPubliclyRenderable);
}

/** Call before flipping is_public to true. The database enforces the same rule as a CHECK constraint. */
export function assertCanPublish(m: Pick<MediaRecord, "containsStudents" | "parentalConsentVerified">): void {
  if (m.containsStudents !== false && m.parentalConsentVerified !== true) throw new ConsentRequiredError();
}
