export interface SmokeResult { name: string; url: string; expect: string; passed: boolean; detail: string }
export function buildChecks(platformUrl: string, demoUrl: string): { name: string; url: string; method: string; expect: string }[];
export function runSmoke(o: { platformUrl: string; demoUrl: string; fetchImpl?: typeof fetch; timeoutMs?: number }): Promise<SmokeResult[]>;
