// Helpers for scripts/qa/ui-sweep.mjs. Kept free of browser code so they can be unit tested.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** The sweep signs in and clicks through a school, so it may only ever talk to this machine. */
export function assertLoopbackUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`Not a valid URL: ${raw}`);
  }
  if (!LOOPBACK.has(u.hostname)) {
    throw new Error(`Refusing ${u.hostname}: the UI sweep only runs against localhost.`);
  }
  return u.origin;
}

/** Top-level folders of app/ that are not school screens for a signed-in principal. */
export const DEFAULT_SKIP_TOP = new Set([
  "api", "sites", "hq", "onboarding", "dev", "eklavya", "demo", "aira-preview",
  "login", "signup", "reset-password", "forgot-password", "invite",
]);

/**
 * Every page.tsx under appDir that has no dynamic segment, as a URL path.
 * Route groups such as (app) are dropped. Anything under a skipped top-level folder is left out.
 */
export function pagesFromApp(appDir, skipTop = DEFAULT_SKIP_TOP) {
  const out = [];
  const walk = (dir, segs) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name.includes("[") || name.startsWith("@") || name.startsWith("_")) continue;
        const isGroup = name.startsWith("(") && name.endsWith(")");
        walk(full, isGroup ? segs : [...segs, name]);
      } else if (name === "page.tsx" || name === "page.ts" || name === "page.jsx" || name === "page.js") {
        const top = segs[0];
        if (top && skipTop.has(top)) continue;
        out.push("/" + segs.join("/"));
      }
    }
  };
  walk(appDir, []);
  return [...new Set(out)].filter((p) => p !== "/").sort();
}

const ERROR_TEXT = /(Application error|This page couldn.t load|Something went wrong|Unhandled Runtime Error|Internal Server Error|Failed to load|could not be loaded|Couldn.t load)/i;
const BAD_TOKEN = /(\bundefined\b|\bNaN\b|\[object Object\]|\bInvalid Date\b)/;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi;

/** Turns what the page showed into a list of short findings. Pure, so it is easy to test. */
export function findingsFor({ text, overflowX, status, finalPath, wantedPath, consoleErrors, cspViolations, badApi, stuckLoading }) {
  const f = [];
  if (status && status >= 500) f.push(`page status ${status}`);
  if (text && ERROR_TEXT.test(text)) f.push(`error text: "${(text.match(ERROR_TEXT) || [""])[0]}"`);
  const bad = text && text.match(BAD_TOKEN);
  if (bad) f.push(`shows "${bad[0]}" to the user`);
  const uuids = text ? text.match(UUID) : null;
  if (uuids && uuids.length) f.push(`${uuids.length} raw id(s) visible`);
  if (overflowX) f.push(`sideways scroll: page is ${overflowX.scroll}px wide in a ${overflowX.client}px window${overflowX.culprits?.length ? ` (${overflowX.culprits.join(", ")})` : ""}`);
  if (stuckLoading) f.push("still says Loading after 8s");
  for (const c of cspViolations || []) f.push(`CSP: ${c}`);
  for (const c of consoleErrors || []) f.push(`console: ${c}`);
  for (const a of badApi || []) f.push(`API ${a}`);
  if (text !== undefined && text.trim().length < 40) f.push("page is empty");
  if (finalPath && wantedPath && finalPath !== wantedPath && /^\/login/.test(finalPath)) f.push("sent back to sign-in (session lost)");
  return f;
}
