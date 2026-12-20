/** Minimal typing for the `pg` driver, used only by the real-PostgreSQL concurrency tests (no @types/pg installed). */
declare module "pg" {
  export interface QueryResult<R = Record<string, unknown>> { rows: R[]; rowCount: number | null }
  export class Client {
    constructor(opts: { connectionString: string });
    connect(): Promise<void>; end(): Promise<void>;
    query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<R>>;
  }
  export class Pool {
    constructor(opts: { connectionString: string; max?: number });
    query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<R>>;
    end(): Promise<void>;
  }
}
