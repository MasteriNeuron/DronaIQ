declare module "pg" {
  type Row = any; // eslint-disable-line @typescript-eslint/no-explicit-any
  interface Result<T> { rows: T[]; rowCount: number | null; fields: { name: string }[] }
  export class Client {
    constructor(config: { connectionString: string | undefined });
    connect(): Promise<void>;
    query<T = Row>(sql: string, params?: unknown[]): Promise<Result<T>>;
    end(): Promise<void>;
  }
  export class PoolClient {
    query<T = Row>(sql: string, params?: unknown[]): Promise<Result<T>>;
    release(): void;
  }
  export class Pool {
    constructor(config: { connectionString: string | undefined; max?: number });
    query<T = Row>(sql: string, params?: unknown[]): Promise<Result<T>>;
    connect(): Promise<PoolClient>;
    on(event: string, cb: (...a: unknown[]) => void): void;
    end(): Promise<void>;
  }
  const pg: { Client: typeof Client; Pool: typeof Pool };
  export default pg;
}
