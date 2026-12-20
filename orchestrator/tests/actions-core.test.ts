// The tickets between Shiro, OpenClaw and Shiro's executor (actions-core.ts). No network.
//
//   cd orchestrator && npx tsx tests/actions-core.test.ts
import assert from "node:assert/strict";
import { canonical, TICKET_MS, Tickets } from "../src/openclaw/actions-core.js";

const now = 1_000_000;
const work = async () => "done";
const args = { to: "123456789012345678", message: "안녕" };

const t = new Tickets<string>();
t.issue("a", "shiro_send_dm", args, work, now);
const r = t.redeem("shiro_send_dm", { message: "안녕", to: "123456789012345678", ticket: "a" }, now + 1000);
assert.ok("work" in r, "same arguments in another order, fresh, unused: runs");
assert.equal(await (r as { work: () => Promise<string> }).work(), "done");
assert.deepEqual(t.redeem("shiro_send_dm", { ...args, ticket: "a" }, now + 2000), { refused: "unknown or used ticket" }, "only once");

t.issue("b", "shiro_send_dm", args, work, now);
assert.deepEqual(t.redeem("shiro_send_dm", { ...args, message: "다른 말", ticket: "b" }, now), { refused: "arguments differ from Shiro's request" });
t.issue("c", "shiro_send_dm", args, work, now);
assert.deepEqual(t.redeem("shiro_calendar_delete", { ...args, ticket: "c" }, now), { refused: "ticket is for another action" });
t.issue("d", "shiro_send_dm", args, work, now);
assert.deepEqual(t.redeem("shiro_send_dm", { ...args, ticket: "d" }, now + TICKET_MS + 1), { refused: "ticket expired" });
assert.deepEqual(t.redeem("shiro_send_dm", { ...args }, now), { refused: "unknown or used ticket" }, "no ticket");

assert.equal(canonical({ a: 1, b: undefined, ticket: "x" }), canonical({ a: 1 }), "absent and undefined are the same");
console.log("all actions-core tests passed");
