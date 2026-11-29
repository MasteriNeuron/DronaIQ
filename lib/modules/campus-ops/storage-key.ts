/**
 * Validates that an internal B2 storage key never exposes raw external URLs or path traversal.
 * Rejects `http://`, `https://`, `data:`, leading `/`, and `..`.
 */
export function isValidStorageKey(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.length < 3 || trimmed.length > 500) return false;
  if (/^(https?:\/\/|data:|\/)/i.test(trimmed)) return false;
  if (trimmed.includes("..") || trimmed.includes("\\")) return false;
  return /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(trimmed);
}
