// What Shiro expects of the owner, and what she learns from how her questions are received (pattern-core.ts).
// No database, no network.
//
//   cd orchestrator && npx tsx tests/pattern-core.test.ts
import assert from "node:assert/strict";
import {
  bucketOf, hourOf, hourProfile, receptivity, receptivityFactor, SEED_RECEPTIVITY, unusualHour, usualLongestAwayMs, wasAnswered,
} from "../src/pattern-core.js";

const HK = 8 * 3600e3;
const H = 3600e3;
const D = 24 * H;
const base = Date.UTC(2026, 9, 1) - HK; // midnight in Hong Kong
const at = (day: number, hour: number, min = 0) => base + day * D + hour * H + min * 60_000;

assert.equal(hourOf(at(0, 4), HK), 4);
assert.equal(bucketOf(at(0, 23, 59), HK), 7);

// 30 days: around 9-12 and 14-23 every day, a few times an hour; never between 2 and 7
const times: number[] = [];
for (let d = 0; d < 30; d++) for (const h of [9, 10, 11, 14, 15, 18, 21, 22, 23]) for (const m of [5, 25]) times.push(at(d, h, m));
const p = hourProfile(times, HK);
assert.equal(p.days, 30);
assert.ok(p.share[10] > 0.95, "around every day at 10");
assert.ok(p.share[4] < 0.03, "never at 4");
assert.ok(unusualHour(p, 4) && !unusualHour(p, 10));
assert.ok(!unusualHour(hourProfile(times.filter((t) => t < at(10, 0)), HK), 4), "with only 10 days nothing is called unusual yet");
console.log("1 the hours: around at 10 every day, never at 4 → 4 a.m. is unusual, 10 is not (and nothing is, before 14 days)");

// away: nights of 10 hours, and once a 3-day trip
const ref = usualLongestAwayMs(times);
assert.ok(ref !== null && ref >= D, "never under a day");
const withTrip = [...times.filter((t) => t < at(12, 0) || t > at(15, 0))];
assert.ok((usualLongestAwayMs(withTrip) ?? 0) >= D);
assert.equal(usualLongestAwayMs(times.slice(0, 10)), null, "too little to go on");
console.log("2 the usual longest absence: from the gaps between messages, at least a day, unknown with too little");

// learning: answered within the hour or not
const owner = [at(1, 10, 20), at(1, 23, 50)];
assert.ok(wasAnswered(at(1, 10, 0), owner));
assert.ok(!wasAnswered(at(1, 21, 0), owner), "nothing within the hour");
assert.ok(!wasAnswered(at(1, 10, 30), [at(1, 10, 20)]), "a message before the question is not an answer");

const seeded = receptivity([], HK, SEED_RECEPTIVITY);
assert.ok(seeded[4] > 0.75, "12-15: 12 of 15 seen before");
assert.ok(seeded[7] < 0.35, "21-24: 2 of 8 seen before");
// 20 evening questions answered: the evening is learned to be better
const evenings = Array.from({ length: 20 }, (_, i) => ({ at: at(i, 22), answered: true }));
assert.ok(receptivity(evenings, HK, SEED_RECEPTIVITY)[7] > 0.75, "what is seen since outweighs the seed");
assert.ok(Math.abs(receptivity([], HK)[0] - 2 / 3) < 1e-9, "no data at all: two in three");
console.log("3 learning: answered means written to within the hour; the 11/3 data is the start, new answers move it");

assert.ok(receptivityFactor(seeded[4]) < 1, "a good slot: the need builds faster");
assert.ok(receptivityFactor(seeded[7]) > 1.4, "a poor slot: slower");
assert.equal(receptivityFactor(0), 1.6, "at most 1.6 times slower");
assert.equal(receptivityFactor(1), 0.7, "at most 0.7 times the time");
assert.ok(Math.abs(receptivityFactor(2 / 3) - 1) < 1e-9);
console.log("all pattern-core tests passed");
