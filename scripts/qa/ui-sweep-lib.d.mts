export function assertLoopbackUrl(raw: string): string;
export const DEFAULT_SKIP_TOP: Set<string>;
export function pagesFromApp(appDir: string, skipTop?: Set<string>): string[];
export function findingsFor(input: {
  text?: string;
  overflowX?: { scroll: number; client: number; culprits?: string[] } | null;
  status?: number | null;
  finalPath?: string;
  wantedPath?: string;
  consoleErrors?: string[];
  cspViolations?: string[];
  badApi?: string[];
  stuckLoading?: boolean;
}): string[];
