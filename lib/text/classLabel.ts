/** Adds "Class" only when the label does not already start with it ("8" becomes "Class 8", "Class 8" stays). Empty gives "". */
export function classText(label: string | number | null | undefined): string {
  const t = String(label ?? "").trim();
  if (!t) return "";
  return /^class\b/i.test(t) ? t : `Class ${t}`;
}
