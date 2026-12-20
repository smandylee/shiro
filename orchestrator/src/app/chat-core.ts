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

/** What the app may send as one message, or null. */
export function messageOf(body: unknown): { text: string; narration: boolean } | null {
  const o = body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const text = typeof o?.text === "string" ? o.text.replace(/\r\n?/g, "\n").trim() : "";
  if (text.length < 1 || text.length > MAX_MESSAGE) return null;
  return { text, narration: o?.narration === true };
}
