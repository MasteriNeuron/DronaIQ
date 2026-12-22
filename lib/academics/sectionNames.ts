/**
 * Reads what a principal types for new sections: "A-H", "C, D, E", "A to F", or the school's own names
 * ("Ganga, Yamuna", "Rose", "Science-1"). Returns clean, unique names in order, or a plain-language problem.
 */
export const MAX_SECTION_NAME = 20;
export const MAX_SECTIONS_PER_ADD = 26;

export function parseSectionNames(input: string): { ok: true; names: string[] } | { ok: false; message: string } {
  const parts = input.split(/[,;\n]+/).map((p) => p.trim().replace(/\s+/g, " ")).filter(Boolean);
  if (!parts.length) return { ok: false, message: "Type at least one section name, for example A-H or Ganga, Yamuna." };
  const out: string[] = [];
  for (const p of parts) {
    const range = /^([A-Za-z])\s*(?:-|–|to)\s*([A-Za-z])$/i.exec(p);
    if (range) {
      const a = range[1]!.toUpperCase().charCodeAt(0), b = range[2]!.toUpperCase().charCodeAt(0);
      if (b < a) return { ok: false, message: `"${p}" goes backwards. Write it as ${String.fromCharCode(b)}-${String.fromCharCode(a)}.` };
      for (let c = a; c <= b; c++) out.push(String.fromCharCode(c));
      continue;
    }
    const num = /^(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})$/.exec(p);
    if (num) {
      const a = Number(num[1]), b = Number(num[2]);
      if (b < a || b - a >= MAX_SECTIONS_PER_ADD) return { ok: false, message: `"${p}" is not a range we can add.` };
      for (let n = a; n <= b; n++) out.push(String(n));
      continue;
    }
    if (p.length > MAX_SECTION_NAME) return { ok: false, message: `"${p}" is longer than ${MAX_SECTION_NAME} characters.` };
    if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .()'&/-]*$/u.test(p)) return { ok: false, message: `"${p}" has characters a section name cannot use.` };
    out.push(/^[a-z]$/.test(p) ? p.toUpperCase() : p);
  }
  const seen = new Set<string>();
  const names = out.filter((n) => { const k = n.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  if (names.length > MAX_SECTIONS_PER_ADD) return { ok: false, message: `Add at most ${MAX_SECTIONS_PER_ADD} sections at a time.` };
  return { ok: true, names };
}
