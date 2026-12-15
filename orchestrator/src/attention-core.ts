// Everything that might need the owner's attention, gathered into one list before anything is said
// (used by proactive.ts). Each candidate is "now" (worth a message of its own) or "digest" (only
// worth a line in the morning briefing). That is decided here, by rules, never by asking the model:
// asking it every tick whether now is a good moment was what once ate most of the Gemini bill.

export type Level = "now" | "digest";
export type Source = "todo" | "canvas" | "event";

export type Candidate = {
  source: Source;
  level: Level;
  /** Marked in notified_events once it has been said. */
  keys: string[];
  /** The line given to the model (or put in the briefing). */
  text: string;
  /** When it matters, for ordering: the soonest first. */
  whenMs: number;
};

/** Now before digest, then the soonest first. Does not change the array it is given. */
export function rankCandidates(items: Candidate[]): Candidate[] {
  return [...items].sort((a, b) => (a.level === b.level ? a.whenMs - b.whenMs : a.level === "now" ? -1 : 1));
}

export type CalEvent = { id: string; summary: string; startIso: string; endIso: string };
export type Conflict = { a: CalEvent; b: CalEvent; key: string };

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_CONFLICTS = 3;

/**
 * Pairs of events whose times overlap, among those that have not ended and start within the horizon.
 * Touching is not overlapping (one ends at 10:00, the next starts at 10:00). An event with no length
 * is a point and clashes with nothing.
 */
export function findConflicts(events: CalEvent[], nowMs: number, horizonMs = DAY_MS): Conflict[] {
  const live = events
    .map((e) => ({ e, start: new Date(e.startIso).getTime(), end: new Date(e.endIso).getTime() }))
    .filter((x) => Number.isFinite(x.start) && Number.isFinite(x.end) && x.end > x.start && x.end > nowMs && x.start <= nowMs + horizonMs)
    .sort((x, y) => x.start - y.start);

  const found: Conflict[] = [];
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      if (live[j].start >= live[i].end) break; // sorted by start: nothing later can overlap i
      found.push({ a: live[i].e, b: live[j].e, key: `conflict:${live[i].e.id}:${live[j].e.id}` });
      if (found.length >= MAX_CONFLICTS) return found;
    }
  }
  return found;
}
