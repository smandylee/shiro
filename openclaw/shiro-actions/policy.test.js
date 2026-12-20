// node openclaw/shiro-actions/policy.test.js
import assert from "node:assert/strict";
import { decide } from "./policy.js";

const now = Date.UTC(2026, 11, 20, 12);
const ok = { now, stopped: false };
const ev = { ticket: "t1", summary: "치과", startIso: "2026-12-21T15:00:00", endIso: "2026-12-21T16:00:00" };
const dm = { ticket: "t2", to: "123456789012345678", message: "안녕" };

assert.deepEqual(decide("shiro_calendar_create", ev, [], ok), { allow: true });
assert.deepEqual(decide("shiro_send_dm", dm, [], ok), { allow: true });
assert.equal(decide("shiro_send_dm", dm, [], { now, stopped: true }).allow, false, "the stop switch blocks everything");
assert.equal(decide("exec", { ticket: "x" }, [], ok).allow, false, "only Shiro's own actions");
assert.equal(decide("shiro_send_dm", { ...dm, ticket: undefined }, [], ok).allow, false, "no ticket, no action");
assert.equal(decide("shiro_send_dm", { ...dm, to: "민수" }, [], ok).allow, false, "a name is resolved by Shiro first");
assert.equal(decide("shiro_send_dm", { ...dm, message: "x".repeat(2001) }, [], ok).allow, false);
assert.equal(decide("shiro_calendar_create", { ...ev, startIso: "내일" }, [], ok).allow, false);
assert.equal(decide("shiro_calendar_create", { ...ev, startIso: "2026-12-21T15:00:00+09:00" }, [], ok).allow, true, "with an offset too");
assert.equal(decide("shiro_calendar_create", { ...ev, repeatCount: 500 }, [], ok).allow, false);
assert.equal(decide("shiro_calendar_delete", { ticket: "t3" }, [], ok).allow, false);

const five = Array.from({ length: 5 }, (_, i) => ({ at: now - i * 60_000, tool: "shiro_send_dm" }));
const r = decide("shiro_send_dm", dm, five, ok);
assert.equal(r.allow, false);
assert.match(r.reason, /limit 5/);
assert.equal(decide("shiro_send_dm", dm, five.map((d) => ({ ...d, at: d.at - 2 * 3600e3 })), ok).allow, true, "an hour later it is fine again");
assert.equal(decide("shiro_calendar_create", ev, five, ok).allow, true, "limits are per action");
console.log("all shiro-actions policy tests passed");
