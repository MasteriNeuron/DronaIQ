import { SITE_URL } from "@/lib/marketing/site";

/** DronaIQ brand tokens (email clients need literal hex values, so these mirror the --color-adm-* theme tokens). */
const NAVY = "#0A2142", GOLD = "#D49B27", CANVAS = "#F8FAFC", INK = "#0F172A", MUTE = "#64748B", LINE = "#E2E8F0";
const MONO = "'SFMono-Regular',Menlo,Consolas,'Liberation Mono','Courier New',monospace";
const SANS = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export const DEFAULT_EMAIL_FROM = "DronaIQ <no-reply@dronaiq.in>";
/** Supabase Auth substitutes this server-side; paste the exported HTML into Authentication → Email Templates. */
export const SUPABASE_TOKEN_PLACEHOLDER = "{{ .Token }}";

export interface OtpEmailInput {
  /** Exactly six digits. */
  code: string;
  /** How long the code stays valid. Defaults to 10. */
  expiresInMinutes?: number;
  /** Absolute origin that serves /brand/dronaiq-badge.png. Defaults to the platform URL. */
  baseUrl?: string;
}
export interface OtpEmail { from: string; subject: string; html: string; text: string }

/** Sender for all DronaIQ system email: EMAIL_FROM when set, else the default. Header-injection characters are rejected. */
export function emailFrom(env: Record<string, string | undefined> = process.env): string {
  const v = env.EMAIL_FROM?.trim();
  return v && !/[\r\n]/.test(v) ? v : DEFAULT_EMAIL_FROM;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function layout(code: string, minutes: number, baseUrl: string): { html: string; text: string } {
  const badge = `${baseUrl.replace(/\/$/, "")}/brand/dronaiq-badge.png`;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>Your DronaIQ verification code</title>
</head>
<body style="margin:0;padding:0;background:${CANVAS};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Your DronaIQ code is ${esc(code)}. It expires in ${minutes} minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CANVAS};padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#FFFFFF;border:1px solid ${LINE};border-radius:12px;overflow:hidden;">
<tr><td align="center" style="background:${NAVY};padding:24px 24px 20px;border-bottom:4px solid ${GOLD};">
<img src="${esc(badge)}" width="56" height="56" alt="DronaIQ" style="display:block;border:0;margin:0 auto 10px;">
<div style="font-family:${SANS};font-size:20px;font-weight:600;letter-spacing:.2px;color:#FFFFFF;"><span style="color:${GOLD};">Drona</span>IQ</div>
</td></tr>
<tr><td style="padding:28px 28px 8px;font-family:${SANS};color:${INK};">
<h1 style="margin:0 0 8px;font-size:20px;line-height:1.3;color:${NAVY};">Your verification code</h1>
<p style="margin:0;font-size:15px;line-height:1.6;color:${INK};">Use this code to sign in to your school's DronaIQ console.</p>
</td></tr>
<tr><td align="center" style="padding:20px 28px;">
<div style="display:inline-block;background:${CANVAS};border:1px solid ${LINE};border-left:4px solid ${GOLD};border-radius:8px;padding:16px 24px;font-family:${MONO};font-size:34px;font-weight:700;letter-spacing:8px;color:${NAVY};">${esc(code)}</div>
</td></tr>
<tr><td style="padding:0 28px 24px;font-family:${SANS};font-size:13px;line-height:1.6;color:${MUTE};">
This code expires in ${minutes} minutes and can be used once. DronaIQ will never ask you for it by phone, WhatsApp or chat.<br><br>
If you didn't try to sign in, you can safely ignore this email. Your account stays secure.
</td></tr>
<tr><td style="background:${CANVAS};border-top:1px solid ${LINE};padding:16px 28px;font-family:${SANS};font-size:12px;line-height:1.5;color:${MUTE};" align="center">
DronaIQ &middot; The operating system for Indian schools<br>This is an automated message. Please do not reply.
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  const text = [
    "DronaIQ: your verification code", "",
    `Your code: ${code}`, "",
    `It expires in ${minutes} minutes and can be used once.`,
    "DronaIQ will never ask you for it by phone, WhatsApp or chat.", "",
    "If you didn't try to sign in, you can safely ignore this email.", "",
    "-- DronaIQ, the operating system for Indian schools",
    "This is an automated message. Please do not reply.", "",
  ].join("\n");
  return { html, text };
}

/** Builds the OTP email. The code must be exactly six digits; anything else throws rather than being rendered. */
export function otpEmail(input: OtpEmailInput, env: Record<string, string | undefined> = process.env): OtpEmail {
  if (!/^[0-9]{6}$/.test(input.code)) throw new Error("OTP code must be exactly 6 digits.");
  const minutes = input.expiresInMinutes ?? 10;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120) throw new Error("expiresInMinutes must be a whole number from 1 to 120.");
  const { html, text } = layout(input.code, minutes, input.baseUrl ?? SITE_URL);
  return { from: emailFrom(env), subject: `${input.code} is your DronaIQ verification code`, html, text };
}

/** Static HTML for Supabase Auth (Authentication → Email Templates → Magic link / Confirm signup). Supabase fills in the token. */
export const SUPABASE_OTP_HTML: string = layout(SUPABASE_TOKEN_PLACEHOLDER, 10, SITE_URL).html;
