/* Usage: npm run seed:platform-admin   (needs NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and PLATFORM_ADMIN_EMAIL in .env.local)
 * Registers an EXISTING auth user as the founder (platform_admins). Sign up at /signup first, verify the email, then run this. Safe to re-run. */
import { createClient } from "@supabase/supabase-js";

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const email = process.env.PLATFORM_ADMIN_EMAIL?.trim().toLowerCase();
  if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Set PLATFORM_ADMIN_EMAIL in .env.local to the founder's email address.");
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  let userId: string | null = null;
  for (let page = 1; page <= 50 && !userId; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`Listing users: ${error.message}`);
    userId = data.users.find((u) => u.email?.toLowerCase() === email)?.id ?? null;
    if (data.users.length < 1000) break;
  }
  if (!userId) throw new Error(`No auth user with email ${email}. Sign up at /signup and verify the email first.`);
  const { error } = await db.from("platform_admins").upsert({ user_id: userId, email }, { onConflict: "user_id" });
  if (error) throw new Error(`Saving platform admin: ${error.message}`);
  console.log(`Platform admin registered: ${email}`);
}
main().catch((e) => { console.error((e as Error).message); process.exit(1); });
