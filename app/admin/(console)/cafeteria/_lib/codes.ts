/** Cafeteria codes for windows, plans, recipes and variants are lowercase in the database: "Lunch 1" becomes "lunch_1". */
export function lowerCode(v: string): string {
  return v.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
}

/** Day numbers follow the database: 1 = Monday ... 7 = Sunday. */
export const ALL_DAYS: number[] = [1, 2, 3, 4, 5, 6, 7];
