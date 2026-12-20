// The turn store's parts Shiro Home uses: ids from addTurn, the newest turns with ids, and which replies
// were narrated (kept until the turn itself is pruned). Needs a working better-sqlite3.
//
//   cd orchestrator && npx tsx tests/shortterm.test.ts
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.SHIRO_DB_PATH = join(mkdtempSync(join(tmpdir(), "shiro-turns-")), "test.sqlite");
const { addTurn, getLatestTurns, getTurnsAfter, markNarrated, narratedAmong } = await import("../src/memory/shortterm.js");

const a = addTurn("ch", "user", "안녕");
const b = addTurn("ch", "model", "[emotion:happy]안녕");
assert.ok(Number.isInteger(a) && b === a + 1, "ids come back, in order");
addTurn("other", "user", "다른 방");
assert.deepEqual(getLatestTurns("ch", 10).map((t) => t.id), [a, b], "only that channel, oldest first");
assert.deepEqual(getLatestTurns("ch", 1).map((t) => t.id), [b], "the newest ones");
assert.deepEqual(getTurnsAfter("ch", a, 10).map((t) => t.id), [b]);
console.log("1 addTurn returns the id; the newest turns come with ids, oldest first");

markNarrated(b);
markNarrated(b);
assert.deepEqual([...narratedAmong([a, b, 999])], [b], "marked once, found among others");
assert.equal(narratedAmong([]).size, 0);
console.log("2 a narrated reply is marked and found");

// The store keeps 200 turns per channel; a pruned turn takes its mark with it.
for (let i = 0; i < 205; i++) addTurn("ch", i % 2 ? "model" : "user", `줄 ${i}`);
assert.equal(getLatestTurns("ch", 500).length, 200);
assert.ok(!getLatestTurns("ch", 500).some((t) => t.id === b), "the old reply is pruned");
assert.equal(narratedAmong([b]).size, 0, "and so is its mark");
console.log("3 pruning an old turn also drops its narrated mark");
console.log("all shortterm tests passed");
