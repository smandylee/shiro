import { parseEmotionTag } from "../persona.js";
import { dialogueOnly, stripMarks } from "../tts/marks.js";

// The conversation as Shiro Home shows it. The history is the same one Discord and the narration room
// write to (keyed by the owner's DM), so this only decides how a stored turn looks: no tags or voice
// marks, the stand-in lines for her speaking first left out (the reply they precede is marked instead),
// and in a narrated reply, which lines are narration and which are her lines.

export type StoredTurn = { id: number; role: "user" | "model"; text: string; at: number };

export type ChatLine = { text: string; narration: boolean };
export type ChatItem = {
  id: number;
  from: "owner" | "shiro";
  at: number;
  lines: ChatLine[];
  /** She started this one herself (a question, a briefing, a remark while watching). */
  first?: boolean;
  narrated?: boolean;
};

// The owner's side of a turn she started (chatter.ts ASKED, proactive.ts, watch.ts): not something said.
const STAND_IN = /^\((시로가|게임을 구경)/;

function linesOf(text: string, narrated: boolean): ChatLine[] {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.map((l) => ({ text: l, narration: narrated && dialogueOnly(l) === "" }));
}

/** Stored turns, oldest first, to what is shown. `narrated` holds the ids of narrated replies. */
export function toItems(turns: StoredTurn[], narrated: Set<number>): ChatItem[] {
  const items: ChatItem[] = [];
  let startedByHer = false;
  for (const t of turns) {
    if (t.role === "user") {
      if (STAND_IN.test(t.text.trim())) {
        startedByHer = true;
        continue;
      }
      startedByHer = false;
      const lines = linesOf(t.text, false);
      if (lines.length) items.push({ id: t.id, from: "owner", at: t.at, lines });
      continue;
    }
    const isNarrated = narrated.has(t.id);
    const text = stripMarks(parseEmotionTag(t.text).text);
    const lines = linesOf(text, isNarrated);
    if (lines.length) {
      items.push({ id: t.id, from: "shiro", at: t.at, lines, ...(startedByHer ? { first: true } : {}), ...(isNarrated ? { narrated: true } : {}) });
    }
    startedByHer = false;
  }
  return items;
}

export const MAX_MESSAGE = 4000;
export const MAX_FILES = 4;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_BYTES = 20 * 1024 * 1024;

/** A file sent with a message: what Shiro is shown (turn.ts decides what she can read). */
export type ChatFile = { name: string; type: string; data: Buffer };
export type ChatMessage = { text: string; narration: boolean; files: ChatFile[] };

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** What the app may send as one message (words, files or both), or null. */
export function messageOf(body: unknown): ChatMessage | null {
  const o = body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const text = typeof o?.text === "string" ? o.text.replace(/\r\n?/g, "\n").trim() : "";
  if (text.length > MAX_MESSAGE) return null;
  const raw = o?.files === undefined ? [] : o.files;
  if (!Array.isArray(raw) || raw.length > MAX_FILES) return null;
  const files: ChatFile[] = [];
  let total = 0;
  for (const f of raw) {
    const r = f !== null && typeof f === "object" ? (f as Record<string, unknown>) : {};
    const name = typeof r.name === "string" ? r.name.replace(/[\u0000-\u001f/\\]/g, "").trim().slice(0, 120) : "";
    const type = typeof r.type === "string" ? r.type.trim().toLowerCase() : "";
    if (!name || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(type) || typeof r.data !== "string" || !BASE64.test(r.data)) return null;
    const data = Buffer.from(r.data, "base64");
    total += data.length;
    if (data.length === 0 || data.length > MAX_FILE_BYTES || total > MAX_FILES_BYTES) return null;
    files.push({ name, type, data });
  }
  if (text.length < 1 && files.length === 0) return null;
  return { text, narration: o?.narration === true, files };
}

/** The line kept in the conversation for what was attached, so it still shows (and she knows) later. */
export function attachedNote(files: ChatFile[]): string {
  if (files.length === 0) return "";
  const kind = (f: ChatFile) => (f.type.startsWith("image/") ? "사진" : "파일");
  return `[첨부: ${files.map((f) => `${kind(f)} ${f.name}`).join(", ")}]`;
}
