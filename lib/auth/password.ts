/** Strong-password policy shared by signup, reset and their tests. Returns a user-facing reason or null when acceptable. */
export function passwordProblem(pw: string, ctx: { email?: string } = {}): string | null {
  if (pw.length < 10) return "Use at least 10 characters.";
  if (pw.length > 128) return "Use at most 128 characters.";
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw)) return "Mix upper-case and lower-case letters.";
  if (!/\d/.test(pw)) return "Include at least one number.";
  if (!/[^A-Za-z0-9]/.test(pw)) return "Include at least one symbol, such as ! or #.";
  const low = pw.toLowerCase();
  if (/password|qwerty|123456|dronaiq|school/.test(low)) return "That password is too easy to guess.";
  const local = ctx.email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 4 && low.includes(local)) return "Do not use your email name in the password.";
  return null;
}
