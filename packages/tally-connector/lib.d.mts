export const AGENT_VERSION: string;
export const TALLY_DOWN_HINT: string;
export function xmlEscape(s: string): string;
export function paiseToAmount(paise: number): string;
export function tallyDate(isoDate: string): string;
export interface LedgerRef { guid: string; name: string; parent?: string }
export interface SyncItem { id: string; kind: string; guid: string; payload: Record<string, unknown>; party?: LedgerRef | null; account?: LedgerRef | null }
export function buildLedgerXml(item: SyncItem, company: string, currentTallyName?: string): string;
export function buildVoucherXml(item: SyncItem, company: string, names?: Record<string, string>): string;
export function buildLedgerLookupXml(company: string): string;
export function parseLedgerCollection(xml: string): Record<string, string>;
export function parseImportResponse(xml: string): { ok: boolean; detail: string };
