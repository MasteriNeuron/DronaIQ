/**
 * Field mapping between a school's data and a provider's shape. Rules are data, never code: a fixed set of transforms, no
 * expressions, no evaluation. Paths use dots and [index]; "__proto__", "constructor" and "prototype" are refused so a rule can
 * neither read nor write the object prototype.
 */
export type Transform = "copy" | "trim" | "upper" | "lower" | "number" | "boolean" | "date_iso" | "default" | "map" | "phone_in";
export interface Rule { from: string; to: string; transform?: Transform; values?: Record<string, unknown>; default?: unknown; required?: boolean }
const BAD = new Set(["__proto__", "constructor", "prototype"]);
const parts = (p: string) => p.split(/[.[\]]/).filter(Boolean);
const safe = (p: string[]) => p.length > 0 && p.length <= 8 && !p.some((k) => BAD.has(k));
export function getPath(o: unknown, path: string): unknown {
  const p = parts(path); if (!safe(p)) return undefined;
  let cur: unknown = o;
  for (const k of p) { if (cur === null || typeof cur !== "object" || !Object.prototype.hasOwnProperty.call(cur, k)) return undefined; cur = (cur as Record<string, unknown>)[k]; }
  return cur;
}
function setPath(o: Record<string, unknown>, path: string, v: unknown) {
  const p = parts(path); if (!safe(p)) throw new Error("unsafe target path");
  let cur = o;
  for (const k of p.slice(0, -1)) { const n = cur[k]; cur = (typeof n === "object" && n !== null ? n : (cur[k] = {})) as Record<string, unknown>; }
  cur[p[p.length - 1]!] = v;
}
export class MappingError extends Error { constructor(public field: string, msg: string) { super(msg); this.name = "MappingError"; } }
function apply(r: Rule, v: unknown): unknown {
  switch (r.transform ?? "copy") {
    case "copy": return v;
    case "trim": return typeof v === "string" ? v.trim() : v;
    case "upper": return typeof v === "string" ? v.toUpperCase() : v;
    case "lower": return typeof v === "string" ? v.toLowerCase() : v;
    case "number": { const n = typeof v === "string" ? Number(v.replace(/,/g, "")) : v; if (typeof n !== "number" || !Number.isFinite(n)) throw new MappingError(r.to, "not a number"); return n; }
    case "boolean": return v === true || (typeof v === "string" && ["true", "yes", "y", "1"].includes(v.toLowerCase())) || v === 1;
    case "date_iso": { const d = new Date(v as string); if (Number.isNaN(d.getTime())) throw new MappingError(r.to, "not a date"); return d.toISOString(); }
    case "default": return v === undefined || v === null || v === "" ? r.default : v;
    case "map": { const k = String(v); return r.values && Object.prototype.hasOwnProperty.call(r.values, k) ? r.values[k] : (r.default ?? v); }
    case "phone_in": { const d = String(v ?? "").replace(/\D/g, "").replace(/^0+/, ""); const t = d.length === 12 && d.startsWith("91") ? d.slice(2) : d; if (!/^[6-9]\d{9}$/.test(t)) throw new MappingError(r.to, "not an Indian mobile number"); return `+91${t}`; }
  }
}
/** Applies the rules to a source record. A missing source is skipped unless the transform fills it in or the rule is required. */
export function applyMapping(rules: readonly Rule[], source: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const r of rules) {
    let v = getPath(source, r.from);
    if (v === undefined && r.transform !== "default" && !(r.transform === "map" && r.default !== undefined)) { if (r.required) throw new MappingError(r.to, "a required field is missing"); continue; }
    v = apply(r, v);
    if (v !== undefined) setPath(out, r.to, v);
  }
  return out;
}
