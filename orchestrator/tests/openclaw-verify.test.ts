// Reading OpenClaw's transcript to see whether an approved command ran as approved (openclaw/verify-core.ts).
// The lines below have the shape of the server's real session files. No network, no files.
//
//   cd orchestrator && npx tsx tests/openclaw-verify.test.ts
import assert from "node:assert/strict";
import { describeVerdict, execTrail, verifyExec } from "../src/openclaw/verify-core.js";

const call = (command: string, host?: string) =>
  JSON.stringify({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "exec", arguments: { command, ...(host ? { host } : {}) } }] } });
const result = (status: string, text = "") =>
  JSON.stringify({ type: "message", message: { role: "toolResult", toolName: "exec", content: [{ type: "text", text }], details: { status }, isError: status === "error" } });
const talk = (role: string, text: string) => JSON.stringify({ type: "message", message: { role, content: [{ type: "text", text }] } });
const noise = [JSON.stringify({ type: "custom", customType: "run", data: {} }), "not json", ""];

const approved = "dir C:\\Users";

// run once, word for word
let v = verifyExec([...noise, talk("user", "실행해줘"), call(approved), result("completed", "Volume in drive C"), talk("assistant", "됐어")], approved);
assert.deepEqual(v, { kind: "match", status: "completed" });
assert.equal(verifyExec([call(`  ${approved}\r\n`), result("completed")], approved).kind, "match", "only outer whitespace and line endings may differ");
console.log("1 the approved command, run once as written: match");

// what the server's real transcripts show: the node not connected, then other hosts tried
const tried = [call(approved), result("error", JSON.stringify({ status: "error", tool: "exec", error: "exec host=node requires a connected node" })), call(approved, "gateway"), result("error", JSON.stringify({ status: "error", error: "exec host not allowed (requested gateway; configured host is node)" }))];
v = verifyExec(tried, approved);
assert.equal(v.kind, "mismatch", "a second try, somewhere else, is not what was approved");
assert.match(describeVerdict(v).owner, /@gateway/);
console.log("2 the real failure: tried again on another host → mismatch, and the owner is told where");

assert.equal(verifyExec([call("dir C:\\Users\\Public")], approved).kind, "mismatch", "a different command");
assert.equal(verifyExec([call(`${approved} && del secrets.txt`), result("completed")], approved).kind, "mismatch", "something added");
assert.equal(verifyExec([call(approved), call(approved)], approved).kind, "mismatch", "run twice");
console.log("3 a changed, extended or repeated command → mismatch");

assert.deepEqual(verifyExec([talk("assistant", "실행했어! 결과는 …")], approved), { kind: "none" }, "the agent saying it ran is not a run");
assert.deepEqual(verifyExec([call(approved), result("approval-pending")], approved), { kind: "pending" });
assert.deepEqual(verifyExec([call(approved), result("error", JSON.stringify({ error: "exec host=node requires a connected node" }))], approved), { kind: "error", error: "exec host=node requires a connected node" });
assert.equal(verifyExec([call(approved)], approved).kind, "unknown", "a call with no result recorded");
console.log("4 no run (whatever the agent says), waiting for approval on the PC, an error, no result");

const trail = execTrail(tried);
assert.equal(trail.attempts.length, 2);
assert.deepEqual(trail.attempts.map((a) => a.host), [undefined, "gateway"]);
assert.deepEqual(trail.outcomes.map((o) => o.status), ["error", "error"]);
for (const k of [verifyExec([], approved), v]) assert.ok(describeVerdict(k).owner.startsWith("("), "every verdict reads as an aside to the owner");
console.log("all openclaw-verify tests passed");
