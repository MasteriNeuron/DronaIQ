/** eSSL / ZKTeco ADMS ("iclock") push protocol: parsing and responses. Pure functions, no I/O. */

const SN = /^[A-Za-z0-9_-]{4,40}$/;

export interface AdmsQuery { serial: string | null; table: string | null; stamp: number | null; options: string | null; pushVer: string | null; firmware: string | null }

export function parseAdmsQuery(url: URL): AdmsQuery {
  const p = url.searchParams;
  const get = (k: string) => p.get(k) ?? p.get(k.toLowerCase()) ?? null;
  const sn = get("SN");
  const stamp = get("Stamp") ?? get("stamp");
  return {
    serial: sn && SN.test(sn) ? sn : null,
    table: get("table")?.toUpperCase().slice(0, 20) ?? null,
    stamp: stamp && /^\d{1,15}$/.test(stamp) ? Number(stamp) : null,
    options: get("options"),
    pushVer: get("pushver")?.slice(0, 40) ?? null,
    firmware: (get("DeviceType") ?? get("FWVersion"))?.slice(0, 80) ?? null,
  };
}

/**
 * Handshake reply. Data minimisation is enforced HERE: the device is told to transmit attendance logs only
 * (TransFlag AttLog), so fingerprint/face templates and user records never leave the school.
 */
export function handshakeResponse(serial: string, lastStamp: number): string {
  return [
    `GET OPTION FROM: ${serial}`,
    `ATTLOGStamp=${lastStamp}`,
    "OPERLOGStamp=9999",
    "ATTPHOTOStamp=None",
    "ErrorDelay=60",
    "Delay=30",
    "TransTimes=00:00;12:00",
    "TransInterval=1",
    "TransFlag=TransData AttLog",
    "TimeZone=330",
    "Realtime=1",
    "Encrypt=None",
  ].join("\n") + "\n";
}

export interface ParsedPunch { pin: string; ts: string; status: number | null; verify: number | null }
export interface ParsedAttlog { punches: ParsedPunch[]; rejected: number }

const LINE_TIME = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/;
const PIN = /^[A-Za-z0-9]{1,24}$/;
const intOrNull = (s: string | undefined) => (s !== undefined && /^\d{1,3}$/.test(s.trim()) ? Number(s.trim()) : null);

/** ATTLOG body: one punch per line, tab separated: PIN, "YYYY-MM-DD HH:MM:SS", Status, Verify, Workcode, ... Device time is school-local time. */
export function parseAttlog(body: string, utcOffset = "+05:30", maxLines = 1000): ParsedAttlog {
  const out: ParsedAttlog = { punches: [], rejected: 0 };
  const lines = body.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length > maxLines) { out.rejected += lines.length - maxLines; lines.length = maxLines; }
  for (const line of lines) {
    const f = line.split("\t");
    const pin = f[0]?.trim() ?? "";
    const m = LINE_TIME.exec(f[1]?.trim() ?? "");
    if (!PIN.test(pin) || !m) { out.rejected++; continue; }
    const [, y, mo, d, h, mi, s] = m;
    if (Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31 || Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) { out.rejected++; continue; }
    out.punches.push({ pin, ts: `${y}-${mo}-${d}T${h}:${mi}:${s}${utcOffset}`, status: intOrNull(f[2]), verify: intOrNull(f[3]) });
  }
  return out;
}

/** Tables a device may push. Everything else (USERINFO, FP, FACE, FINGERTMP, OPERLOG, ...) is acknowledged and DISCARDED unread. */
export const ACCEPTED_TABLES = new Set(["ATTLOG"]);
