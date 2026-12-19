/** Types for the parts of the real-PostgreSQL harness that TypeScript tests use. */
export interface PgClientLike {
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
  end(): Promise<void>;
}
export interface DisposableDb {
  name: string;
  url: string;
  migrations: number;
  connect(): Promise<PgClientLike>;
  drop(): Promise<void>;
}
export interface SchoolFixture {
  tenant: string;
  session: string;
  vehicle: string;
  route: string;
  stops: string[];
  students: string[];
  users: { principal: string; admin: string; admin2: string; accountant: string; parent: string };
}
export function createDatabase(): Promise<DisposableDb>;
export function makeSchool(c: PgClientLike, o?: { seats?: number; students?: number; noVehicle?: boolean }): Promise<SchoolFixture>;
export function apply(c: PgClientLike, s: SchoolFixture, actor: string, student: string, key?: string, opts?: Record<string, unknown>): Promise<{ application: { id: string } }>;
export function allocate(c: PgClientLike, s: SchoolFixture, actor: string, appId: string, wl?: boolean): Promise<Record<string, unknown>>;
export function strongKey(prefix?: string): string;
