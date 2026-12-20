import { db } from "./memory/db.js";
import { getSetting, setSetting } from "./memory/settings.js";
import { note, entriesSince } from "./mind.js";
import {
  bucketOf, hourOf, hourProfile, receptivity, receptivityFactor, SEED_RECEPTIVITY, unusualHour, usualLongestAwayMs, wasAnswered,
} from "./pattern-core.js";

// Expecting and learning (pattern-core.ts says what each means). Kept here: when the owner was around —
// the times only, never what was said — for 180 days. Filled at first from the times of her long-term
// memories, so the pattern is there from the start rather than after weeks.

db.exec(`
  CREATE TABLE IF NOT EXISTS owner_activity (at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_owner_activity_at ON owner_activity(at);
`);

const OFFSET_MS = Number(process.env.SHIRO_TZ_OFFSET_MIN ?? 480) * 60_000;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const KEEP_MS = 180 * DAY_MS;
const PROFILE_MS = 60 * DAY_MS;
const LEARN_MS = 30 * DAY_MS;

const insert = db.prepare("INSERT INTO owner_activity (at) VALUES (?)");
const since = db.prepare("SELECT at FROM owner_activity WHERE at >= ? ORDER BY at ASC");
const lastStmt = db.prepare("SELECT MAX(at) AS at FROM owner_activity");
const prune = db.prepare("DELETE FROM owner_activity WHERE at < ?");

function backfillOnce(): void {
  if (getSetting("ownerActivityBackfilled")) return;
  try {
    const rows = db.prepare("SELECT created_at AS at FROM long_memories WHERE speaker = '주인님'").all() as { at: number }[];
    db.transaction(() => rows.forEach((r) => insert.run(r.at)))();
    console.log(`[pattern] owner activity filled from ${rows.length} remembered exchanges`);
  } catch {
    /* no long-term memory table (a fresh install): start empty */
  }
  setSetting("ownerActivityBackfilled", "1");
}
backfillOnce();

const timesSince = (ms: number) => (since.all(ms) as { at: number }[]).map((r) => r.at);

const clock = (ms: number) => {
  const h = hourOf(ms, OFFSET_MS);
  return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}시`;
};

/**
 * The owner just wrote (any channel: Discord, voice, the app). Recorded, and if this hour is out of the
 * ordinary for them, noted once that day. Never throws.
 */
export function noticeOwnerArrival(now = Date.now()): void {
  try {
    const history = timesSince(now - PROFILE_MS);
    insert.run(now);
    if (Math.random() < 0.01) prune.run(now - KEEP_MS);
    const profile = hourProfile(history, OFFSET_MS);
    const hour = hourOf(now, OFFSET_MS);
    const day = Math.floor((now + OFFSET_MS) / DAY_MS);
    if (unusualHour(profile, hour) && getSetting("patternUnusualHourDay") !== String(day)) {
      setSetting("patternUnusualHourDay", String(day));
      note("pattern", "noticed", `주인님이 ${clock(now)}에 말을 걸어옴 (평소엔 거의 없는 시간)`, `최근 ${profile.days}일 중 이 시간에 있던 날 ${Math.round(profile.share[hour] * 100)}%`, now);
    }
  } catch (err) {
    console.error("[pattern] could not record the owner's activity:", err instanceof Error ? err.message : err);
  }
}

/** On the tick: a silence much longer than the owner's usual longest absence is noted, once per absence. */
export function noticeLongSilence(now = Date.now()): void {
  try {
    const last = (lastStmt.get() as { at: number | null }).at;
    if (!last) return;
    const usual = usualLongestAwayMs(timesSince(now - PROFILE_MS));
    if (usual === null || now - last <= usual) return;
    if (getSetting("patternSilenceNotedFor") === String(last)) return;
    setSetting("patternSilenceNotedFor", String(last));
    note("pattern", "noticed", `주인님 소식이 ${Math.round((now - last) / HOUR_MS)}시간째 없음`, `평소 가장 긴 공백은 ${Math.round(usual / HOUR_MS)}시간쯤`, now);
  } catch (err) {
    console.error("[pattern] could not check the silence:", err instanceof Error ? err.message : err);
  }
}

/**
 * How the owner has received her questions in this three-hour slot, as a factor on the time her need to
 * talk takes to build (below 1: faster), with the rate behind it. From the questions she asked in the last
 * 30 days (mind_log) and whether the owner wrote within the hour, on top of what was seen before.
 */
export function receptivityNow(now = Date.now()): { factor: number; rate: number } {
  try {
    const owner = timesSince(now - LEARN_MS);
    const asks = entriesSince(now - LEARN_MS, "chatter", "said")
      .filter((e) => e.at < now - HOUR_MS) // the hour has to be over before it counts either way
      .map((e) => ({ at: e.at, answered: wasAnswered(e.at, owner) }));
    const rate = receptivity(asks, OFFSET_MS, SEED_RECEPTIVITY)[bucketOf(now, OFFSET_MS)];
    return { factor: receptivityFactor(rate), rate };
  } catch (err) {
    // The neutral answer, but said out loud: a silent fallback would look exactly like a real 67%.
    console.error("[pattern] could not work out how questions are received:", err instanceof Error ? err.message : err);
    return { factor: 1, rate: 2 / 3 };
  }
}
