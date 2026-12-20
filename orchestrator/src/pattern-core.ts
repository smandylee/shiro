// What Shiro expects of the owner, learned from when they have been around, and what she learns from
// how her questions were received. No database, no clock: timestamps in, expectations out.
//
// Two things. Expecting: in which hours of the day the owner is usually around, and how long they are
// usually away at most, so that something out of the ordinary (a message at 4 a.m., a silence much
// longer than usual) can be noticed. Learning: in which hours of the day her questions get answered,
// so that her need to talk builds faster when she is likely to be answered and slower when not.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The owner's hour of the day (0-23) and calendar day, for a moment. */
export function hourOf(ms: number, offsetMs: number): number {
  return new Date(ms + offsetMs).getUTCHours();
}
const dayOf = (ms: number, offsetMs: number) => Math.floor((ms + offsetMs) / DAY_MS);

export type HourProfile = {
  /** For each hour, the share of active days on which the owner was around in that hour (smoothed). */
  share: number[];
  /** Days with any activity: how much there is to go on. */
  days: number;
};

/** In which hours of the day the owner is around, from the times they wrote. */
export function hourProfile(times: number[], offsetMs: number): HourProfile {
  const days = new Set<number>();
  const seen = new Set<string>();
  const count = new Array(24).fill(0);
  for (const t of times) {
    const d = dayOf(t, offsetMs);
    const h = hourOf(t, offsetMs);
    days.add(d);
    const key = `${d}:${h}`;
    if (!seen.has(key)) {
      seen.add(key);
      count[h] += 1;
    }
  }
  const n = days.size;
  return { share: count.map((c) => (c + 0.5) / (n + 1)), days: n };
}

/** Enough to go on before anything is called unusual. */
export const MIN_DAYS = 14;

/** Whether being around in this hour is out of the ordinary for the owner. */
export function unusualHour(profile: HourProfile, hour: number, below = 0.05): boolean {
  return profile.days >= MIN_DAYS && profile.share[hour] < below;
}

/**
 * How long the owner is usually away at most: the 95th percentile of the gaps between times they wrote
 * (only gaps of an hour or more count as being away). Never under a day: a night's sleep is not news.
 */
export function usualLongestAwayMs(times: number[]): number | null {
  const sorted = [...times].sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const g = sorted[i] - sorted[i - 1];
    if (g >= HOUR_MS) gaps.push(g);
  }
  if (gaps.length < 20) return null;
  gaps.sort((a, b) => a - b);
  return Math.max(DAY_MS, gaps[Math.floor(gaps.length * 0.95)]);
}

// ---- learning: how her questions are received, by the hour ----

export const BUCKETS = 8; // three hours each: 0-3, 3-6, ..., 21-24
export const bucketOf = (ms: number, offsetMs: number) => Math.floor(hourOf(ms, offsetMs) / 3);

export type Ask = { at: number; answered: boolean };
export type Tally = { answered: number; asked: number };

/**
 * Her questions answered within the hour, by three-hour slot: what was seen before (seeds) plus what
 * has been seen since. Each slot leans towards two in three until there is enough to say otherwise.
 */
export function receptivity(asks: Ask[], offsetMs: number, seeds: Tally[] = []): number[] {
  const tally: Tally[] = Array.from({ length: BUCKETS }, (_, i) => ({ answered: seeds[i]?.answered ?? 0, asked: seeds[i]?.asked ?? 0 }));
  for (const a of asks) {
    const b = tally[bucketOf(a.at, offsetMs)];
    b.asked += 1;
    if (a.answered) b.answered += 1;
  }
  return tally.map((t) => (t.answered + 1) / (t.asked + 1.5));
}

/** How a slot's answer rate scales the time her need takes to build: faster where she is answered. */
export function receptivityFactor(rate: number): number {
  return Math.min(1.6, Math.max(0.7, (2 / 3) / Math.max(rate, 0.01)));
}

/** Whether an ask was answered: the owner wrote within the hour after it. */
export function wasAnswered(askAt: number, ownerTimes: number[], withinMs = HOUR_MS): boolean {
  return ownerTimes.some((t) => t > askAt && t <= askAt + withinMs);
}

/**
 * Her questions answered within the hour by slot, as the owner's replies showed them before this was
 * learned live (WORKLOG 11/3: 67 questions, Aug-Nov 2026): the starting point.
 */
export const SEED_RECEPTIVITY: Tally[] = [
  { answered: 2, asked: 4 },
  { answered: 3, asked: 3 },
  { answered: 4, asked: 6 },
  { answered: 10, asked: 12 },
  { answered: 12, asked: 15 },
  { answered: 4, asked: 6 },
  { answered: 8, asked: 13 },
  { answered: 2, asked: 8 },
];
