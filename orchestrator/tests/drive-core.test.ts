// The need to talk that decides when Shiro reaches out (drive-core.ts). No database, no network.
//
//   cd orchestrator && npx tsx tests/drive-core.test.ts
import assert from "node:assert/strict";
import { connectionDrive, DEFAULT_DRIVE, reachOutAfterMs, wantsToTalk } from "../src/drive-core.js";

const MIN = 60_000;
const at = (quietMin: number, askable = 1, ownerTurnsToday = 0) => ({ quietMs: quietMin * MIN, askable, ownerTurnsToday });
const minutes = (s: { askable: number; ownerTurnsToday: number }) => Math.round(reachOutAfterMs(s) / MIN);

// never inside the floor, whatever she has to ask
assert.equal(connectionDrive(at(19, 4)), 0);
assert.equal(connectionDrive(at(20, 4)), 0);
assert.ok(!wantsToTalk(at(20, 4)));
assert.ok(connectionDrive(at(21, 1)) > 0);
console.log("1 inside the 20-minute floor the need is zero: she never breaks into a conversation");

// it only grows with the quiet, towards 1
let prev = -1;
for (let m = 20; m <= 600; m += 10) {
  const d = connectionDrive(at(m));
  assert.ok(d >= prev && d < 1);
  prev = d;
}
assert.ok(connectionDrive(at(600)) > 0.99);
console.log("2 it grows steadily with the quiet and never passes 1");

// when, in the situations that matter (the owner's replies were best 30-60 minutes in)
assert.equal(minutes({ askable: 0, ownerTurnsToday: 0 }), 61, "nothing to ask: about an hour");
assert.equal(minutes({ askable: 1, ownerTurnsToday: 0 }), 51);
assert.equal(minutes({ askable: 3, ownerTurnsToday: 0 }), 40, "a lot to ask: sooner");
assert.equal(minutes({ askable: 9, ownerTurnsToday: 0 }), minutes({ askable: 4, ownerTurnsToday: 0 }), "more than four counts as four");
assert.equal(minutes({ askable: 1, ownerTurnsToday: 40 }), 81, "a talkative day: about twice as long past the floor");
assert.equal(minutes({ askable: 1, ownerTurnsToday: 400 }), minutes({ askable: 1, ownerTurnsToday: 40 }), "sated only up to a point");
for (const s of [{ askable: 1, ownerTurnsToday: 0 }, { askable: 2, ownerTurnsToday: 10 }]) {
  const t = reachOutAfterMs(s) / MIN;
  assert.ok(!wantsToTalk(at(t - 1, s.askable, s.ownerTurnsToday)) && wantsToTalk(at(t + 1, s.askable, s.ownerTurnsToday)), "the threshold is crossed where reachOutAfterMs says");
}
console.log("3 she reaches out after ~61 min with nothing to ask, ~51 with one question, ~40 with three; ~81 after a talkative day");

assert.equal(DEFAULT_DRIVE.threshold, 0.6);
console.log("all drive-core tests passed");
