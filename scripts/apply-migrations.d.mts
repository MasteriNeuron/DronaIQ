export interface MigrationClient { query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>; exec(sql: string): Promise<unknown> }
export interface MigrationFile { version: string; name: string; sql: string; checksum: string }
export interface ApplyResult { applied: string[]; baselined: string[]; pending: string[]; upToDate: boolean }
export function sequenceOf(version: string): number;
export function parseEnvFile(text: string): Record<string, string>;
export function loadMigrationFiles(dir: string): MigrationFile[];
export function applyMigrations(client: MigrationClient, opts: { dir: string; baselineThrough?: number; baselineThroughVersion?: string; dryRun?: boolean; log?: (m: string) => void }): Promise<ApplyResult>;
export function parseArgs(argv: string[]): { status: boolean; dryRun: boolean; baselineThrough: number | undefined; baselineThroughVersion: string | undefined };
export function sslOptionFor(url: string, env: Record<string, string | undefined>): false | { ca?: string; rejectUnauthorized: boolean };
