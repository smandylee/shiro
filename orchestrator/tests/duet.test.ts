// The four things taken from Claude Duet's design: the /알림 choices (notify-core), one list of what
// needs attention (attention-core), progress notices for long jobs (taskwatch-core), and a last look
// at what is sent to other people (outbound-guard). No network and no database.
//
//   cd orchestrator && npx tsx tests/duet.test.ts
import assert from "node:assert/strict";
import { NOTIFY_KINDS, describeNotify, inQuietHours, isNotifyKey, isOnValue, notifySettingKey } from "../src/notify-core.js";
import { findConflicts, rankCandidates, type CalEvent, type Candidate } from "../src/attention-core.js";
import { dueNotice, elapsedText, GIVE_UP_MIN } from "../src/taskwatch-core.js";
import { describeRedacted, screenOutgoing } from "../src/outbound-guard.js";

// 1 /알림: a kind is on unless the owner turned it off
assert.equal(isOnValue(undefined), true, "nothing stored is on");
assert.equal(isOnValue("on"), true);
assert.equal(isOnValue("off"), false);
assert.equal(notifySettingKey("briefing"), "notify:briefing");
assert.ok(isNotifyKey("chatter") && !isNotifyKey("nonsense") && !isNotifyKey(undefined));
assert.equal(new Set(NOTIFY_KINDS.map((k) => k.key)).size, NOTIFY_KINDS.length, "kinds are unique");
const shown = describeNotify((k) => k !== "chatter");
assert.match(shown, /🟢 아침 브리핑 — 켜짐/);
assert.match(shown, /⚪ 먼저 말 걸기 — 꺼짐/);
assert.equal(shown.split("\n").length, NOTIFY_KINDS.length);
assert.equal(inQuietHours(23, 23, 8), true);
assert.equal(inQuietHours(3, 23, 8), true);
assert.equal(inQuietHours(8, 23, 8), false);
assert.equal(inQuietHours(12, 23, 8), false);
assert.equal(inQuietHours(13, 12, 14), true, "a window inside one day works too");
console.log("1 /알림 kinds: on by default, off only when said, quiet hours over midnight");

// 2 attention: now before digest, soonest first
const c = (level: Candidate["level"], whenMs: number, text: string): Candidate => ({ source: "todo", level, keys: [text], text, whenMs });
const ranked = rankCandidates([c("digest", 1, "d1"), c("now", 30, "n30"), c("now", 10, "n10"), c("digest", 5, "d5")]).map((x) => x.text);
assert.deepEqual(ranked, ["n10", "n30", "d1", "d5"]);
const input = [c("digest", 2, "b"), c("now", 1, "a")];
rankCandidates(input);
assert.equal(input[0].text, "b", "the array given is not reordered");
console.log("2 attention list: urgent first, then by time");

// 3 attention: overlapping events
const NOW = Date.parse("2026-12-16T09:00:00+08:00");
const ev = (id: string, s: string, e: string): CalEvent => ({
  id,
  summary: id,
  startIso: `2026-12-16T${s}:00+08:00`,
  endIso: `2026-12-16T${e}:00+08:00`,
});
assert.deepEqual(
  findConflicts([ev("a", "10:00", "11:00"), ev("b", "10:30", "11:30")], NOW).map((x) => x.key),
  ["conflict:a:b"]
);
assert.equal(findConflicts([ev("a", "10:00", "11:00"), ev("b", "11:00", "12:00")], NOW).length, 0, "touching is not overlapping");
assert.equal(findConflicts([ev("a", "10:00", "10:00"), ev("b", "10:00", "11:00")], NOW).length, 0, "a point clashes with nothing");
assert.equal(findConflicts([ev("a", "07:00", "08:00"), ev("b", "07:30", "08:30")], NOW).length, 0, "events already over are ignored");
assert.equal(findConflicts([ev("b", "10:30", "11:30"), ev("a", "10:00", "11:00")], NOW)[0].key, "conflict:a:b", "order of the list does not matter");
const far = (id: string): CalEvent => ({ id, summary: id, startIso: "2026-12-19T10:00:00+08:00", endIso: "2026-12-19T11:00:00+08:00" });
assert.equal(findConflicts([far("x"), far("y")], NOW).length, 0, "beyond the horizon is not raised yet");
const many = [ev("a", "10:00", "12:00"), ev("b", "10:10", "12:00"), ev("c", "10:20", "12:00"), ev("d", "10:30", "12:00")];
assert.equal(findConflicts(many, NOW).length, 3, "at most three pairs");
assert.equal(findConflicts([{ id: "z", summary: "z", startIso: "garbage", endIso: "garbage" }, ev("a", "10:00", "11:00")], NOW).length, 0, "a bad date is skipped, not thrown");
console.log("3 calendar: overlaps found, touching and finished events are not");

// 4 long jobs: when a notice is due
const T0 = 1_000_000_000_000;
const min = (n: number) => T0 + n * 60_000;
const fresh = { startedMs: T0, lastNoticeMs: null as number | null, finalSent: false };
assert.equal(dueNotice(fresh, min(9)), null, "nothing in the first ten minutes");
assert.deepEqual(dueNotice(fresh, min(10)), { minutes: 10, final: false });
assert.equal(dueNotice({ ...fresh, lastNoticeMs: min(10) }, min(24)), null, "then every fifteen");
assert.deepEqual(dueNotice({ ...fresh, lastNoticeMs: min(10) }, min(25)), { minutes: 25, final: false });
assert.deepEqual(dueNotice({ ...fresh, lastNoticeMs: min(170) }, min(GIVE_UP_MIN)), { minutes: GIVE_UP_MIN, final: true });
assert.equal(dueNotice({ ...fresh, finalSent: true }, min(400)), null, "after the last word, silence");
assert.equal(elapsedText(0), "방금 시작");
assert.equal(elapsedText(12), "12분째");
assert.equal(elapsedText(60), "1시간째");
assert.equal(elapsedText(65), "1시간 5분째");
console.log("4 long jobs: first word at ten minutes, then every fifteen, one last at three hours");

// 5 outgoing: card numbers, ID numbers, keys
const card = screenOutgoing("카드는 4242 4242 4242 4242 야");
assert.equal(card.text, "카드는 [카드번호 가림] 야");
assert.deepEqual(card.redacted, ["card"]);
assert.equal(screenOutgoing("4242-4242-4242-4242").text, "[카드번호 가림]", "dashes");
assert.equal(screenOutgoing("4242424242424242").text, "[카드번호 가림]", "one run");
assert.equal(screenOutgoing("1234 5678 9012 3456").text, "1234 5678 9012 3456", "fails the checksum: not a card");
assert.equal(screenOutgoing("전화 010-1234-5678 로 줘").text, "전화 010-1234-5678 로 줘", "a phone number is not a card");
assert.equal(screenOutgoing("2026년 12월 16일 09:30").text, "2026년 12월 16일 09:30", "dates are left alone");
const rrn = screenOutgoing("주민번호 900101-1234567 입니다");
assert.equal(rrn.text, "주민번호 [주민번호 가림] 입니다");
assert.deepEqual(rrn.redacted, ["idnum"]);
assert.equal(screenOutgoing("900101-5234567").text, "900101-5234567", "a seventh digit that cannot start an ID is not one");
assert.equal(screenOutgoing("901301-1234567").text, "901301-1234567", "month 13 does not exist");
const key = screenOutgoing(`키는 AIza${"a".repeat(35)} 야`);
assert.equal(key.text, "키는 [키·토큰 가림] 야");
assert.deepEqual(key.redacted, ["secret"]);
assert.equal(screenOutgoing(`sk-${"x".repeat(30)}`).text, "[키·토큰 가림]");
assert.equal(screenOutgoing("-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----").text, "[키·토큰 가림]");
const both = screenOutgoing("카드 4242424242424242 그리고 900101-1234567");
assert.deepEqual([...both.redacted].sort(), ["card", "idnum"]);
assert.equal(describeRedacted(["card", "idnum"]), "카드번호·주민번호");
assert.equal(screenOutgoing("그냥 평범한 말이야.").text, "그냥 평범한 말이야.");
assert.deepEqual(screenOutgoing("그냥 평범한 말이야.").redacted, []);
console.log("5 outgoing: cards, ID numbers and keys are taken out; phones, dates and plain text are not");

console.log("ok");
