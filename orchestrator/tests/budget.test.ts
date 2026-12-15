// The budget (가계부): amounts in Hong Kong cents, the month's sums (budget-core.ts), and the rows in a
// throwaway database (memory/budget.ts). Nothing touches the real database.
//
//   cd orchestrator && npx tsx tests/budget.test.ts
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.SHIRO_DB_PATH = join(mkdtempSync(join(tmpdir(), "shiro-budget-")), "test.sqlite");

const core = await import("../src/budget-core.js");
const store = await import("../src/memory/budget.js");
const { parseAmount, formatHkd, normalizeCategory, normalizeMethod, dayKey, monthKey, monthBounds, summarize } = core;

// 1 amounts
assert.equal(parseAmount("48"), 4800);
assert.equal(parseAmount("48.5"), 4850);
assert.equal(parseAmount("HK$ 1,200"), 120000);
assert.equal(parseAmount(0.1 + 0.2), 30, "float noise is rounded to cents");
for (const bad of ["", "abc", "0", "-5", NaN, 0, -1, "2000000"]) assert.equal(parseAmount(bad as string), null, String(bad));
assert.equal(formatHkd(4800), "HK$48");
assert.equal(formatHkd(4850), "HK$48.50");
assert.equal(formatHkd(120000), "HK$1,200");
assert.equal(formatHkd(5), "HK$0.05");
console.log("1 amounts: parsed to cents, shown as HK$");

// 2 categories and methods fall back instead of failing
assert.equal(normalizeCategory("식비"), "식비");
assert.equal(normalizeCategory("우주여행"), "기타");
assert.equal(normalizeCategory(undefined), "기타");
assert.equal(normalizeMethod("Octopus"), "옥토퍼스");
assert.equal(normalizeMethod("cash"), "현금");
assert.equal(normalizeMethod("현금"), "현금");
assert.equal(normalizeMethod("수표"), "카드");
console.log("2 category and method: a known one, or a plain fallback");

// 3 days and months are in Hong Kong time (UTC+8)
const lateNight = Date.parse("2026-12-15T23:30:00+08:00"); // 15:30 UTC the same day
const justPast = Date.parse("2026-12-16T00:10:00+08:00"); // 16:10 UTC the day before
assert.equal(dayKey(lateNight), "2026-12-15");
assert.equal(dayKey(justPast), "2026-12-16");
assert.equal(monthKey(Date.parse("2026-12-31T23:59:00+08:00")), "2026-12");
assert.equal(monthKey(Date.parse("2027-01-01T00:00:00+08:00")), "2027-01");
const dec = monthBounds("2026-12")!;
assert.equal(dec.fromMs, Date.parse("2026-12-01T00:00:00+08:00"));
assert.equal(dec.toMs, Date.parse("2027-01-01T00:00:00+08:00"));
for (const bad of ["2026-13", "2026-1", "26-12", "", "2026-12-01"]) assert.equal(monthBounds(bad), null, bad);
console.log("3 days and months follow Hong Kong time");

// 4 the month's sums
const mk = (id: number, cents: number, category: string, at: string) => ({ id, cents, category, method: "카드", note: "", spentAt: Date.parse(at), source: "app" as const });
const sum = summarize([
  mk(1, 4800, "식비", "2026-12-02T12:00:00+08:00"),
  mk(2, 1500, "교통", "2026-12-02T09:00:00+08:00"),
  mk(3, 9000, "식비", "2026-12-10T19:00:00+08:00"),
]);
assert.equal(sum.totalCents, 15300);
assert.equal(sum.count, 3);
assert.deepEqual(sum.byCategory, [{ category: "식비", cents: 13800 }, { category: "교통", cents: 1500 }]);
assert.deepEqual(sum.byDay, [{ date: "2026-12-02", cents: 6300 }, { date: "2026-12-10", cents: 9000 }]);
assert.deepEqual(summarize([]), { totalCents: 0, count: 0, byCategory: [], byDay: [] });
console.log("4 sums: total, per category (largest first), per day (oldest first)");

// 5 rows: add, read back, list by month, change, remove
const a = store.addExpense({ cents: 4800, category: "식비", method: "옥토퍼스", note: "점심", spentAt: Date.parse("2026-12-02T12:00:00+08:00"), source: "shiro" });
assert.equal(a.cents, 4800);
assert.equal(a.method, "옥토퍼스");
assert.equal(a.source, "shiro");
const b = store.addExpense({ cents: 9000, category: "없는분류", spentAt: Date.parse("2026-12-10T19:00:00+08:00"), source: "app" });
assert.equal(b.category, "기타", "an unknown category becomes 기타");
assert.equal(b.method, "카드", "no method becomes 카드");
store.addExpense({ cents: 100, spentAt: Date.parse("2027-01-03T10:00:00+08:00"), source: "app" });
const decRange = monthBounds("2026-12")!;
const inDec = store.listExpenses(decRange.fromMs, decRange.toMs);
assert.deepEqual(inDec.map((e) => e.id), [b.id, a.id], "the month only, newest first");
assert.equal(store.getExpense(a.id)?.note, "점심");
const edited = store.updateExpense(a.id, { cents: 5200, note: "점심 + 커피" })!;
assert.equal(edited.cents, 5200);
assert.equal(edited.category, "식비", "what was not changed stays");
assert.equal(store.updateExpense(99999, { cents: 1 }), undefined);
assert.equal(store.removeExpense(b.id), true);
assert.equal(store.removeExpense(b.id), false);
assert.equal(store.listExpenses(decRange.fromMs, decRange.toMs).length, 1);
for (const bad of [0, -5, 1.5, 200_000_000, NaN]) assert.throws(() => store.addExpense({ cents: bad, source: "app" }), /amount out of range/, String(bad));
assert.throws(() => store.updateExpense(a.id, { cents: 0 }), /amount out of range/);
console.log("5 rows: added, listed by month, changed, removed; a bad amount is refused");

// 6 the monthly budget
assert.equal(store.getMonthlyBudget(), null, "none set at first");
store.setMonthlyBudget(500000);
assert.equal(store.getMonthlyBudget(), 500000);
assert.throws(() => store.setMonthlyBudget(0), /amount out of range/);
console.log("6 the monthly budget is kept");

console.log("ok");
