/** Reads the connection settings for the seeder from the environment (.env.local). Kept in scripts/ because it names the service key. */
export function readSeedEnv(env: Record<string, string | undefined>): { url: string; serviceKey: string } {
  const url = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL, serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY in .env.local.");
  return { url, serviceKey };
}
