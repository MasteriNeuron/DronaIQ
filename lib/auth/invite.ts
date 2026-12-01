/** Pending-invitation cookie: lets an invitee sign up or sign in (email link, Google, code) and still land on /invite. */
export const INVITE_COOKIE = "dq_invite";
export const INVITE_TOKEN_RE = /^dq_inv_[A-Za-z0-9_-]{43}$/;
export const isInviteToken = (v: unknown): v is string => typeof v === "string" && INVITE_TOKEN_RE.test(v);
export const inviteCookieOptions = (secure: boolean) => ({ httpOnly: true as const, sameSite: "lax" as const, secure, path: "/", maxAge: 7 * 86_400 });
