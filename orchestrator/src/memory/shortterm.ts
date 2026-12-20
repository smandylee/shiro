import { db } from "./db.js";
import type { ChatTurn } from "../llm/gemini.js";

const insertTurn = db.prepare(
  "INSERT INTO turns (channel_id, role, text, created_at) VALUES (?, ?, ?, ?)"
);

const selectRecent = db.prepare(
  "SELECT role, text FROM turns WHERE channel_id = ? ORDER BY id DESC LIMIT ?"
);

// Only the most recent turns are ever read back (HISTORY_LIMIT is 20), so keep
// a generous buffer per channel and drop the rest instead of growing forever.
const KEEP_PER_CHANNEL = 200;
const pruneChannel = db.prepare(
  `DELETE FROM turns WHERE channel_id = ? AND id NOT IN (
     SELECT id FROM turns WHERE channel_id = ? ORDER BY id DESC LIMIT ${KEEP_PER_CHANNEL}
   )`
);

/** Stores one turn; returns its id. */
export function addTurn(channelId: string, role: "user" | "model", text: string): number {
  const id = Number(insertTurn.run(channelId, role, text, Date.now()).lastInsertRowid);
  pruneChannel.run(channelId, channelId);
  dropOrphanMarks.run();
  return id;
}

// Which of her replies were written as narration (the narration room, in Discord or the app). The
// history itself keeps only the words; Shiro Home needs to know how to show an old reply again.
db.exec("CREATE TABLE IF NOT EXISTS narrated_turns (turn_id INTEGER PRIMARY KEY)");
const insertNarrated = db.prepare("INSERT OR IGNORE INTO narrated_turns (turn_id) VALUES (?)");
const dropOrphanMarks = db.prepare("DELETE FROM narrated_turns WHERE turn_id NOT IN (SELECT id FROM turns)");

export function markNarrated(turnId: number): void {
  insertNarrated.run(turnId);
}

/** The ids among `ids` that are narrated replies. */
export function narratedAmong(ids: number[]): Set<number> {
  if (ids.length === 0) return new Set();
  const rows = db.prepare(`SELECT turn_id FROM narrated_turns WHERE turn_id IN (${ids.map(() => "?").join(",")})`).all(...ids) as { turn_id: number }[];
  return new Set(rows.map((r) => r.turn_id));
}

const selectLast = db.prepare(
  "SELECT role, text, created_at FROM turns WHERE channel_id = ? ORDER BY id DESC LIMIT 1"
);

/** The newest turn in a channel, with when it was said — null for a fresh channel. */
export function getLastTurn(channelId: string): { role: "user" | "model"; text: string; at: number } | null {
  const row = selectLast.get(channelId) as { role: "user" | "model"; text: string; created_at: number } | undefined;
  return row ? { role: row.role, text: row.text, at: row.created_at } : null;
}

const selectRecentTimed = db.prepare(
  "SELECT role, text, created_at FROM turns WHERE channel_id = ? ORDER BY id DESC LIMIT ?"
);

/** Like getRecentHistory, with when each turn was said (epoch ms), oldest first. */
export function getRecentTurnsWithTime(
  channelId: string,
  limit: number
): { role: "user" | "model"; text: string; at: number }[] {
  const rows = selectRecentTimed.all(channelId, limit) as { role: "user" | "model"; text: string; created_at: number }[];
  return rows.reverse().map((r) => ({ role: r.role, text: r.text, at: r.created_at }));
}

const selectAfter = db.prepare(
  "SELECT id, role, text, created_at FROM turns WHERE channel_id = ? AND id > ? ORDER BY id ASC LIMIT ?"
);

/** Turns newer than `afterId`, oldest first — for reading only what is new since last time. */
export function getTurnsAfter(
  channelId: string,
  afterId: number,
  limit: number
): { id: number; role: "user" | "model"; text: string; at: number }[] {
  const rows = selectAfter.all(channelId, afterId, limit) as {
    id: number;
    role: "user" | "model";
    text: string;
    created_at: number;
  }[];
  return rows.map((r) => ({ id: r.id, role: r.role, text: r.text, at: r.created_at }));
}

const selectLatestWithIds = db.prepare(
  "SELECT id, role, text, created_at FROM turns WHERE channel_id = ? ORDER BY id DESC LIMIT ?"
);

/** The newest `limit` turns with their ids, oldest first — for showing the conversation in Shiro Home. */
export function getLatestTurns(channelId: string, limit: number): { id: number; role: "user" | "model"; text: string; at: number }[] {
  const rows = selectLatestWithIds.all(channelId, limit) as { id: number; role: "user" | "model"; text: string; created_at: number }[];
  return rows.reverse().map((r) => ({ id: r.id, role: r.role, text: r.text, at: r.created_at }));
}

const countOwnerSince = db.prepare(
  "SELECT COUNT(*) AS n FROM turns WHERE channel_id = ? AND role = 'user' AND created_at >= ? AND text NOT LIKE '(시로가%' AND text NOT LIKE '(게임을 구경%'"
);

/** How many times the owner has written since `sinceMs` (the stand-ins for her speaking first are not counted). */
export function countOwnerTurnsSince(channelId: string, sinceMs: number): number {
  return (countOwnerSince.get(channelId, sinceMs) as { n: number }).n;
}

const selectFirstSince = db.prepare("SELECT MIN(id) AS id FROM turns WHERE channel_id = ? AND created_at >= ?");

/**
 * The `afterId` that makes getTurnsAfter start at the first turn from `sinceMs`
 * on — for a reader that has never read this channel and shouldn't begin with
 * its oldest history. When nothing is that recent, nothing will be returned.
 */
export function turnIdBefore(channelId: string, sinceMs: number): number {
  const row = selectFirstSince.get(channelId, sinceMs) as { id: number | null };
  return row.id === null ? Number.MAX_SAFE_INTEGER : row.id - 1;
}

/** The owner's side of a turn in which Shiro started the conversation with a question. */
export const ASKED = "(시로가 먼저 질문했어)";
// Stand-ins the system writes for turns Shiro opened (a question, a briefing, a
// game remark): not something the owner said.
const SYSTEM_NOTE = /^\((시로가|게임을 구경)/;

/**
 * Whether the last question Shiro asked on her own is still waiting for the
 * owner. Looks back from the newest turn: an ASKED marker reached before any
 * real message from the owner means they haven't answered. Briefings and
 * remarks made in between don't count as an answer, and don't hide the question.
 */
export function hasUnansweredQuestion(channelId: string): boolean {
  const recent = getRecentHistory(channelId, 40);
  for (let i = recent.length - 1; i >= 0; i--) {
    const t = recent[i];
    if (t.role !== "user") continue;
    if (t.text === ASKED) return true;
    if (!SYSTEM_NOTE.test(t.text)) return false;
  }
  return false;
}

export function getRecentHistory(channelId: string, limit: number): ChatTurn[] {
  const rows = selectRecent.all(channelId, limit) as { role: "user" | "model"; text: string }[];
  return rows.reverse();
}
