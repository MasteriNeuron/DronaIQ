import "server-only";
import { mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { DatabaseSync, StatementSync } from "node:sqlite";

/**
 * Aira chat store: one SQLite database file per school.
 *
 *   <AIRA_CHAT_DIR or ~/data/aira>/schools/<tenant uuid>.db
 *
 * Isolation is structural: a handle is opened only for a tenant id that is a canonical UUID (resolved by the server,
 * never sent by the browser), and every statement runs on that school's own file, so no query can ever see another
 * school's conversations. The directory lives outside the deploy folder, so `git reset --hard` never touches it.
 *
 * Speed: WAL mode, prepared statements, a small LRU of open files, and write-behind batching — appends are queued in
 * memory and flushed in one transaction per school every second (or at 500 queued rows), so a reply never waits on
 * the disk. Reads (moderation lookups, the unanswered list, a visitor's own history) flush that school's queue first.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/**
 * Schools with an open file. Reopening a file is the expensive part, so every school chatting right now stays open
 * (WAL uses 3 file handles each: keep `ulimit -n` above 3 x this + 500). Files idle for IDLE_MS are closed.
 */
const MAX_OPEN = Number(process.env.AIRA_CHAT_MAX_OPEN ?? 400);
/** Soft limit: above MAX_OPEN only files idle for 30 s are closed, so busy schools are never closed and reopened per
 * message. HARD_MAX is the true ceiling (file handles), reached only if more schools than that chat in the same 30 s. */
const HARD_MAX = Number(process.env.AIRA_CHAT_HARD_MAX ?? MAX_OPEN * 3);
const IDLE_MS = 10 * 60_000, BUSY_MS = 30_000;
/**
 * WAL: commits do not wait for the disk to sync (a process crash loses nothing; a power cut at most the last second).
 * It keeps 3 file handles per open school; on a host with a low open-file limit set AIRA_CHAT_JOURNAL=delete.
 */
const JOURNAL = process.env.AIRA_CHAT_JOURNAL === "delete" ? "delete" : "wal";
const FLUSH_MS = Number(process.env.AIRA_CHAT_FLUSH_MS ?? 1000), FLUSH_ROWS = 500;

export type ChatScope = "public_website" | "authenticated_portal";
export interface ChatSession { id: string; scope: ChatScope; user_id: string | null; user_role: string; visitor_key: string | null; language: string; created_at: string; last_active_at: string }
export interface ChatMessage { id: string; session_id: string; role: "user" | "assistant"; content: string; question: string | null; topic: string | null; grounded: number; flagged: number; provider: string | null; citations: string; created_at: string }
export type NewMessage = Omit<ChatMessage, "id" | "created_at" | "citations" | "grounded" | "flagged"> & { citations?: unknown[]; grounded?: boolean; flagged?: boolean };

const PRAGMAS = () => `pragma journal_mode = ${JOURNAL}; pragma synchronous = normal; pragma busy_timeout = 3000; pragma foreign_keys = on; pragma temp_store = memory; pragma cache_size = -64; pragma mmap_size = 0; pragma wal_autocheckpoint = 2000;`;
const SCHEMA = `
  create table if not exists sessions (
    id text primary key, scope text not null, user_id text, user_role text not null, visitor_key text,
    language text not null, created_at text not null, last_active_at text not null);
  create index if not exists sessions_visitor on sessions (visitor_key, last_active_at);
  create index if not exists sessions_user on sessions (user_id, last_active_at);
  create index if not exists sessions_active on sessions (last_active_at);
  create table if not exists messages (
    id text primary key, session_id text not null references sessions(id) on delete cascade,
    role text not null check (role in ('user','assistant')), content text not null, question text, topic text,
    grounded integer not null default 1, flagged integer not null default 0, provider text,
    citations text not null default '[]', created_at text not null);
  create index if not exists messages_session on messages (session_id, created_at);
  create index if not exists messages_unanswered on messages (created_at) where role = 'assistant' and grounded = 0;
`;

interface Handle {
  db: DatabaseSync;
  st: Record<"insSession" | "touch" | "findSessionRow" | "insMsg" | "getMsg" | "listMsgs" | "unanswered" | "recentByVisitor" | "purge" | "count", StatementSync>;
  queue: { sessions: Map<string, ChatSession>; touches: Map<string, string>; messages: (ChatMessage)[] };
  timer: ReturnType<typeof setTimeout> | null;
  used: number;
}

/** Statements are prepared on first use, so opening a school's file costs almost nothing. */
function lazyStatements<K extends string>(db: DatabaseSync, sql: Record<K, string>): Record<K, StatementSync> {
  const cache = {} as Record<K, StatementSync>;
  return new Proxy(cache, { get: (c, k: string) => (c[k as K] ??= db.prepare(sql[k as K])) });
}

let sqlite: typeof import("node:sqlite") | null = null;
async function sqliteModule() {
  // node:sqlite is loaded on first use, so pages that never chat never pay for it
  if (!sqlite) sqlite = await import("node:sqlite");
  return sqlite;
}

export function chatDir(): string {
  return process.env.AIRA_CHAT_DIR ?? join(homedir(), "data", "aira");
}

const open = new Map<string, Handle>(); // insertion order = LRU order
let dirReady = false;

function assertTenant(tenantId: string) {
  if (!UUID.test(tenantId)) throw new Error("invalid tenant id");
}

/**
 * Returns the open handle for a school, opening it if needed. Synchronous on purpose: callers use the handle in the
 * same tick, so the LRU can never close a file between "get" and "use".
 */
function handle(tenantId: string): Handle {
  assertTenant(tenantId);
  const hit = open.get(tenantId);
  if (hit) { hit.used = Date.now(); open.delete(tenantId); open.set(tenantId, hit); return hit; }
  if (!sqlite) throw new Error("chat store not ready");
  const { DatabaseSync } = sqlite;
  const memory = process.env.AIRA_CHAT_DIR === ":memory:";
  let file = ":memory:";
  if (!memory) {
    const dir = join(chatDir(), "schools");
    if (!dirReady) { mkdirSync(dir, { recursive: true, mode: 0o700 }); dirReady = true; }
    file = join(dir, `${tenantId}.db`);
  }
  const db = new DatabaseSync(file);
  db.exec(PRAGMAS());
  // create the tables once per file, not on every open
  if (Number((db.prepare("pragma user_version").get() as { user_version: number }).user_version) < 1) db.exec(`${SCHEMA} pragma user_version = 1;`);
  const h: Handle = {
    db,
    st: lazyStatements(db, {
      insSession: `insert or ignore into sessions (id, scope, user_id, user_role, visitor_key, language, created_at, last_active_at) values (?, ?, ?, ?, ?, ?, ?, ?)`,
      touch: `update sessions set last_active_at = ? where id = ?`,
      findSessionRow: `select * from sessions where id = ?`,
      insMsg: `insert or ignore into messages (id, session_id, role, content, question, topic, grounded, flagged, provider, citations, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      getMsg: `select * from messages where id = ?`,
      listMsgs: `select * from messages where session_id = ? order by created_at, rowid limit ?`,
      unanswered: `select lower(trim(question)) as q, count(*) as n, max(created_at) as last from messages
                              where role = 'assistant' and grounded = 0 and question is not null and created_at >= ?
                              group by lower(trim(question)) order by n desc, last desc limit ?`,
      recentByVisitor: `select count(*) as n from messages m join sessions s on s.id = m.session_id
                                   where m.role = 'user' and s.visitor_key = ? and m.created_at >= ?`,
      purge: `delete from sessions where last_active_at < ?`,
      count: `select (select count(*) from sessions) as sessions, (select count(*) from messages) as messages`,
    }),
    queue: { sessions: new Map(), touches: new Map(), messages: [] },
    timer: null,
    used: Date.now(),
  };
  open.set(tenantId, h);
  while (open.size > MAX_OPEN) {
    const [oldId, old] = open.entries().next().value as [string, Handle];
    if (open.size <= HARD_MAX && old.used > Date.now() - BUSY_MS) break; // everyone open is busy: keep them
    flushHandle(old);
    old.db.close();
    open.delete(oldId);
  }
  return h;
}

// close files of schools nobody has chatted with for a while
const sweep = setInterval(() => {
  const now = Date.now();
  for (const [id, h] of open) {
    // idle for 10 minutes, or above the soft limit and quiet for 30 s
    if (h.used < now - IDLE_MS || (open.size > MAX_OPEN && h.used < now - BUSY_MS)) { flushHandle(h); h.db.close(); open.delete(id); }
  }
}, 30_000);
sweep.unref?.();

function flushHandle(h: Handle) {
  if (h.timer) { clearTimeout(h.timer); h.timer = null; }
  const { sessions, touches, messages } = h.queue;
  if (!sessions.size && !touches.size && !messages.length) return;
  h.queue = { sessions: new Map(), touches: new Map(), messages: [] };
  h.db.exec("begin");
  try {
    for (const s of sessions.values()) h.st.insSession.run(s.id, s.scope, s.user_id, s.user_role, s.visitor_key, s.language, s.created_at, s.last_active_at);
    for (const m of messages) h.st.insMsg.run(m.id, m.session_id, m.role, m.content, m.question, m.topic, m.grounded, m.flagged, m.provider, m.citations, m.created_at);
    for (const [id, at] of touches) h.st.touch.run(at, id);
    h.db.exec("commit");
  } catch (e) {
    h.db.exec("rollback");
    console.error("[aira] chat flush failed", (e as Error).message);
  }
}

function schedule(h: Handle) {
  if (h.queue.messages.length >= FLUSH_ROWS) return flushHandle(h);
  if (!h.timer) { h.timer = setTimeout(() => flushHandle(h), FLUSH_MS); h.timer.unref?.(); }
}

const now = () => new Date().toISOString();

export const chatStore = {
  /** Starts a conversation. Returns at once; the row is written with the next batch. */
  async createSession(tenantId: string, s: Pick<ChatSession, "scope" | "user_id" | "user_role" | "visitor_key" | "language">): Promise<ChatSession> {
    await sqliteModule(); const h = handle(tenantId);
    const at = now();
    const row: ChatSession = { id: randomUUID(), created_at: at, last_active_at: at, ...s };
    h.queue.sessions.set(row.id, row);
    schedule(h);
    return row;
  },

  async findSession(tenantId: string, id: string): Promise<ChatSession | null> {
    if (!UUID.test(id)) return null;
    await sqliteModule(); const h = handle(tenantId);
    const queued = h.queue.sessions.get(id);
    if (queued) return queued;
    return (h.st.findSessionRow.get(id) as ChatSession | undefined) ?? null;
  },

  async append(tenantId: string, sessionId: string, msgs: NewMessage[]): Promise<ChatMessage[]> {
    await sqliteModule(); const h = handle(tenantId);
    const base = Date.now();
    const rows = msgs.map((m, i): ChatMessage => ({
      id: randomUUID(), session_id: sessionId, role: m.role, content: m.content.slice(0, 8000),
      question: m.question?.slice(0, 500) ?? null, topic: m.topic ?? null, grounded: m.grounded === false ? 0 : 1,
      flagged: m.flagged ? 1 : 0, provider: m.provider ?? null, citations: JSON.stringify(m.citations ?? []),
      created_at: new Date(base + i).toISOString(),
    }));
    h.queue.messages.push(...rows);
    h.queue.touches.set(sessionId, now());
    schedule(h);
    return rows;
  },

  async getMessage(tenantId: string, id: string): Promise<ChatMessage | null> {
    if (!UUID.test(id)) return null;
    await sqliteModule(); const h = handle(tenantId);
    flushHandle(h);
    return (h.st.getMsg.get(id) as ChatMessage | undefined) ?? null;
  },

  async listMessages(tenantId: string, sessionId: string, limit = 200): Promise<ChatMessage[]> {
    if (!UUID.test(sessionId)) return [];
    await sqliteModule(); const h = handle(tenantId);
    flushHandle(h);
    return h.st.listMsgs.all(sessionId, limit) as unknown as ChatMessage[];
  },

  /** Questions the assistant could not answer, grouped and counted, newest window first. */
  async unanswered(tenantId: string, sinceIso: string, limit = 50): Promise<{ q: string; n: number; last: string }[]> {
    await sqliteModule(); const h = handle(tenantId);
    flushHandle(h);
    return h.st.unanswered.all(sinceIso, limit) as unknown as { q: string; n: number; last: string }[];
  },

  /** How many messages a visitor sent since a time (spam and flood detection). Counts queued rows too. */
  async visitorMessagesSince(tenantId: string, visitorKey: string, sinceIso: string): Promise<number> {
    await sqliteModule(); const h = handle(tenantId);
    flushHandle(h);
    return Number((h.st.recentByVisitor.get(visitorKey, sinceIso) as { n: number }).n);
  },

  /** Deletes conversations idle for longer than the school's retention window. */
  async purge(tenantId: string, retentionDays: number): Promise<number> {
    await sqliteModule(); const h = handle(tenantId);
    flushHandle(h);
    const cutoff = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
    return Number(h.st.purge.run(cutoff).changes);
  },

  async counts(tenantId: string) {
    await sqliteModule(); const h = handle(tenantId);
    flushHandle(h);
    return h.st.count.get() as { sessions: number; messages: number };
  },

  /** A consistent copy of one school's file (for the nightly backup). */
  async backupTo(tenantId: string, file: string) {
    await sqliteModule(); const h = handle(tenantId);
    flushHandle(h);
    h.db.prepare("vacuum into ?").run(file);
  },

  /** Writes everything queued, for every open school (on shutdown and in tests). */
  flushAll() { for (const h of open.values()) flushHandle(h); },
  closeAll() { for (const h of open.values()) { flushHandle(h); h.db.close(); } open.clear(); },
  openCount: () => open.size,
};

// Do not lose the last quarter-second of messages when the server is stopped for a deploy.
// A signal listener would cancel Node's default exit, so once flushed the signal is re-sent when nobody else handles it.
process.once("beforeExit", () => { try { chatStore.flushAll(); } catch { /* shutting down */ } });
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.once(sig, () => {
    try { chatStore.flushAll(); } catch { /* shutting down */ }
    if (process.listenerCount(sig) === 0) process.kill(process.pid, sig);
  });
}

/** Every school that has a chat file on this server (for the nightly job). */
export function schoolsWithChats(): string[] {
  try {
    return readdirSync(join(chatDir(), "schools")).map((f) => f.replace(/\.db$/, "")).filter((id) => UUID.test(id));
  } catch { return []; }
}
