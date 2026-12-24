// How Shiro Home shows the conversation (app/chat-core.ts). No database, no network.
//
//   cd orchestrator && npx tsx tests/chat-core.test.ts
import assert from "node:assert/strict";
import { attachedNote, MAX_FILE_BYTES, messageOf, toItems, type StoredTurn } from "../src/app/chat-core.js";

const at = 1_800_000_000_000;
const turns: StoredTurn[] = [
  { id: 1, role: "user", text: "오늘 시험이야", at },
  { id: 2, role: "model", text: "[emotion:surprised]헉 오늘이야?\n[emotion:happy][voice:warm]잘 보고 와!", at: at + 1 },
  { id: 3, role: "user", text: "(시로가 먼저 질문했어)", at: at + 2 },
  { id: 4, role: "model", text: "[emotion:happy]시험 어땠어?", at: at + 3 },
  { id: 5, role: "user", text: "잘 봤어\n\n  진짜로  ", at: at + 4 },
  { id: 6, role: "model", text: '[emotion:love]시로가 꼬리를 살랑 흔든다.\n"잘했어, 주인님."\n그녀는 웃으며 "역시"라고 속삭였다.', at: at + 5 },
  { id: 7, role: "user", text: "(시로가 먼저 말을 걸었어)", at: at + 6 },
  { id: 8, role: "user", text: "응?", at: at + 7 },
  { id: 9, role: "model", text: "[emotion:neutral]", at: at + 8 },
];
const items = toItems(turns, new Set([6]));

assert.deepEqual(items.map((i) => [i.id, i.from]), [[1, "owner"], [2, "shiro"], [4, "shiro"], [5, "owner"], [6, "shiro"], [8, "owner"]]);
assert.deepEqual(items[1].lines.map((l) => l.text), ["헉 오늘이야?", "잘 보고 와!"], "the tags and voice marks are gone");
console.log("1 tags and voice marks are taken out; an empty reply is not shown");

assert.equal(items[2].first, true, "the reply after a stand-in is marked as her starting");
assert.equal(items[1].first, undefined);
assert.ok(!items.some((i) => i.lines.some((l) => l.text.startsWith("(시로가"))), "the stand-ins are not shown");
assert.equal(items[5].first, undefined, "the owner's own message after a stand-in clears it");
console.log("2 the stand-in lines are hidden; the reply they precede is marked as hers");

assert.deepEqual(items[3].lines.map((l) => l.text), ["잘 봤어", "진짜로"], "blank lines dropped, ends trimmed");
assert.equal(items[4].narrated, true);
assert.deepEqual(items[4].lines.map((l) => l.narration), [true, false, false], "narration, then her line, then a line with a quoted part");
assert.ok(items[1].lines.every((l) => !l.narration), "an ordinary reply has no narration");
console.log("3 a narrated reply: lines without a quoted line are narration");

assert.deepEqual(messageOf({ text: "  안녕\r\n시로  " }), { text: "안녕\n시로", narration: false, files: [] });
assert.deepEqual(messageOf({ text: "장면", narration: true }), { text: "장면", narration: true, files: [] });
assert.deepEqual(messageOf({ text: "x", narration: "yes" }), { text: "x", narration: false, files: [] }, "only true turns narration on");
for (const bad of [null, [], "text", {}, { text: "" }, { text: "   " }, { text: 5 }, { text: "가".repeat(4001) }]) assert.equal(messageOf(bad), null, JSON.stringify(bad)?.slice(0, 30));
console.log("4 a message: 1 to 4000 characters of text, narration only when it is true");

// files: with words or alone; at most 4, 10 MB each, 20 MB in all; a name, a type, base64
const png = { name: "영수증.png", type: "image/png", data: Buffer.from("not really a png").toString("base64") };
const withFile = messageOf({ text: "이거 봐", files: [png] });
assert.equal(withFile?.files.length, 1);
assert.equal(withFile?.files[0].data.toString(), "not really a png");
assert.equal(messageOf({ files: [png] })?.text, "", "a file alone is a message");
assert.equal(messageOf({ text: "x", files: [png, png, png, png, png] }), null, "five files");
assert.equal(messageOf({ text: "x", files: [{ ...png, data: "%%%" }] }), null, "not base64");
assert.equal(messageOf({ text: "x", files: [{ ...png, type: "image" }] }), null, "not a type");
assert.equal(messageOf({ text: "x", files: [{ ...png, data: "" }] }), null, "empty");
const big = Buffer.alloc(MAX_FILE_BYTES + 1).toString("base64");
assert.equal(messageOf({ text: "x", files: [{ ...png, data: big }] }), null, "over 10 MB");
const nine = Buffer.alloc(9 * 1024 * 1024).toString("base64");
assert.equal(messageOf({ text: "x", files: [{ ...png, data: nine }, { ...png, data: nine }, { ...png, data: nine }] }), null, "over 20 MB in all");
assert.equal(messageOf({ text: "x", files: [{ ...png, name: "../../etc/passwd" }] })?.files[0].name, "....etcpasswd", "no paths in a name");
assert.equal(attachedNote([withFile!.files[0], { name: "a.pdf", type: "application/pdf", data: Buffer.from("x") }]), "[첨부: 사진 영수증.png, 파일 a.pdf]");
assert.equal(attachedNote([]), "");
console.log("5 files with a message: checked here, the note that stays in the conversation");
console.log("all chat-core tests passed");
