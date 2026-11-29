export interface HqUser { id: string; email: string }

/** Decision seam (pure, tested): a missing user and a non-admin are indistinguishable. */
export async function decideHq(deps: { getUser(): Promise<{ id: string; email?: string | null } | null>; isAdmin(id: string): Promise<boolean> }): Promise<HqUser | null> {
  const u = await deps.getUser();
  if (!u) return null;
  return (await deps.isAdmin(u.id)) ? { id: u.id, email: u.email ?? "" } : null;
}

/** Estimated MRR (₹): active schools × base + active students of active schools × per-student. */
export function estimateMrr(activeSchools: number, activeSchoolStudents: number, base = 1499, perStudent = 10): number {
  return activeSchools * base + activeSchoolStudents * perStudent;
}
