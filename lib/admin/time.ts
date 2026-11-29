/** Wall clock, isolated so render code stays pure-looking for the React compiler lint (server components read "now" once per request). */
export const nowMs = (): number => Date.now();
export const minutesSince = (iso: string | null | undefined, now = nowMs()): number | null => (iso ? Math.floor((now - Date.parse(iso)) / 60_000) : null);
export const isRecent = (iso: string | null | undefined, withinMinutes: number, now = nowMs()): boolean => { const m = minutesSince(iso, now); return m !== null && m < withinMinutes; };
