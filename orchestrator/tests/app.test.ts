// Shiro Home's routes (app/api.ts) and its listener (app/server.ts): who is let in, what each route does
// and refuses. The calendar, the to-dos and the budget are stand-ins; no Google, no real database.
//
//   cd orchestrator && npx tsx tests/app.test.ts
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// server.ts imports the real stores, which open a database when loaded: point it at a throwaway one.
process.env.SHIRO_DB_PATH = join(mkdtempSync(join(tmpdir(), "shiro-app-")), "test.sqlite");

const { handleApi } = await import("../src/app/api.js");
const { createAppServer } = await import("../src/app/server.js");
type AppDeps = import("../src/app/api.js").AppDeps;
type Expense = import("../src/budget-core.js").Expense;

const NOW = Date.parse("2026-12-16T10:00:00+08:00");

function makeDeps() {
  const calls: string[] = [];
  const expenses: Expense[] = [];
  let nextId = 1;
  let budget: number | null = null;
  const deps: AppDeps = {
    now: () => NOW,
    listEvents: async (from, to) => {
      calls.push(`listEvents ${from} ${to}`);
      return [{ id: "evt12345", summary: "수업", allDay: false, startIso: "2026-12-16T09:00:00+08:00", endIso: "2026-12-16T10:30:00+08:00" }];
    },
    createEvent: async (s, a, b) => void calls.push(`create ${s} ${a} ${b}`),
    updateEvent: async (id, patch) => void calls.push(`update ${id} ${JSON.stringify(patch)}`),
    deleteEvent: async (id) => void calls.push(`delete ${id}`),
    openTodos: () => [{ id: 3, text: "캡스톤", due_at: null }],
    completeTodo: (id) => id === 3,
    canvas: () => [{ id: "c1", title: "과제 1", course: "DB", dueMs: Date.parse("2026-12-18T23:59:00+08:00"), url: null }],
    listExpenses: (from, to) => expenses.filter((e) => e.spentAt >= from && e.spentAt < to),
    addExpense: (e) => {
      const row: Expense = { id: nextId++, cents: e.cents, category: String(e.category ?? "기타"), method: String(e.method ?? "카드"), note: e.note ?? "", spentAt: e.spentAt ?? NOW, source: e.source };
      expenses.push(row);
      return row;
    },
    updateExpense: (id, patch) => {
      const row = expenses.find((e) => e.id === id);
      if (!row) return undefined;
      Object.assign(row, patch.cents !== undefined ? { cents: patch.cents } : {}, patch.note !== undefined ? { note: patch.note } : {});
      return row;
    },
    removeExpense: (id) => {
      const i = expenses.findIndex((e) => e.id === id);
      if (i < 0) return false;
      expenses.splice(i, 1);
      return true;
    },
    getMonthlyBudget: () => budget,
    setMonthlyBudget: (c) => void (budget = c),
    chatTurns: ({ afterId, limit }) => {
      const all = [
        { id: 10, role: "user" as const, text: "안녕", at: NOW },
        { id: 11, role: "model" as const, text: "[emotion:happy]안녕 주인님", at: NOW + 1 },
        { id: 12, role: "user" as const, text: "(시로가 먼저 질문했어)", at: NOW + 2 },
        { id: 13, role: "model" as const, text: "[emotion:happy]점심 뭐 먹었어?", at: NOW + 3 },
      ];
      calls.push(`chatTurns ${afterId ?? "-"} ${limit}`);
      const turns = afterId === undefined ? all.slice(-limit) : all.filter((t) => t.id > afterId).slice(0, limit);
      return { turns, narrated: new Set<number>() };
    },
    sendChat: async ({ text, narration, files }, emit) => {
      calls.push(`sendChat ${text} ${narration}${files.length ? ` files:${files.map((f) => `${f.name}/${f.type}/${f.data.length}`).join(",")}` : ""}`);
      if (text === "fail") throw new Error("model down");
      emit({ type: "typing" });
      emit({ type: "line", text: "응!" });
      emit({ type: "line", text: narration ? "-# 시로가 고개를 끄덕인다." : "알았어" });
    },
  };
  return { deps, calls, expenses };
}

const call = (deps: AppDeps, method: string, path: string, body?: unknown, query: Record<string, string> = {}) =>
  handleApi({ method, path, query, body }, deps);

// 1 today
{
  const { deps, calls } = makeDeps();
  const r = await call(deps, "GET", "/api/today");
  assert.equal(r.status, 200);
  const b = r.body as { date: string; events: unknown[]; todos: unknown[]; canvas: unknown[]; spending: { month: string } };
  assert.equal(b.date, "2026-12-16");
  assert.equal(b.events.length, 1);
  assert.equal(b.todos.length, 1);
  assert.equal(b.canvas.length, 1);
  assert.equal(b.spending.month, "2026-12");
  assert.match(calls[0], /listEvents 2026-12-15T16:00:00.000Z 2026-12-16T16:00:00.000Z/, "today in Hong Kong time is 16:00Z to 16:00Z");
}
console.log("1 today: events, to-dos, deadlines and the month's spending in one answer");

// 2 calendar
{
  const { deps, calls } = makeDeps();
  const month = await call(deps, "GET", "/api/calendar", undefined, { month: "2026-12" });
  assert.equal(month.status, 200);
  assert.equal((month.body as { canvas: unknown[] }).canvas.length, 1, "a deadline in the month is listed");
  const other = await call(deps, "GET", "/api/calendar", undefined, { month: "2027-02" });
  assert.equal((other.body as { canvas: unknown[] }).canvas.length, 0, "and not in another month");
  assert.equal((await call(deps, "GET", "/api/calendar", undefined, { month: "bad" })).status, 400);

  const made = await call(deps, "POST", "/api/calendar/events", { summary: "치과", startIso: "2026-12-20T15:00:00+08:00", endIso: "2026-12-20T16:00:00+08:00" });
  assert.equal(made.status, 200);
  assert.equal((await call(deps, "POST", "/api/calendar/events", { summary: "x", startIso: "2026-12-20T16:00:00+08:00", endIso: "2026-12-20T15:00:00+08:00" })).status, 400, "ends before it starts");
  assert.equal((await call(deps, "POST", "/api/calendar/events", { summary: "", startIso: "2026-12-20T15:00:00+08:00", endIso: "2026-12-20T16:00:00+08:00" })).status, 400, "no title");
  assert.equal((await call(deps, "POST", "/api/calendar/events", { summary: "x", startIso: "tomorrow", endIso: "later" })).status, 400, "not a time");

  assert.equal((await call(deps, "PATCH", "/api/calendar/events/evt12345", { summary: "치과 (옮김)" })).status, 200);
  assert.equal((await call(deps, "PATCH", "/api/calendar/events/evt12345", {})).status, 400, "nothing to change");
  assert.equal((await call(deps, "PATCH", "/api/calendar/events/evt12345", { startIso: "nonsense" })).status, 400);
  assert.equal((await call(deps, "PATCH", "/api/calendar/events/a%20b", { summary: "x" })).status, 404, "an id that cannot be Google's is not passed on");
  assert.equal((await call(deps, "DELETE", "/api/calendar/events/evt12345")).status, 200);
  assert.ok(calls.some((c) => c.startsWith("create 치과")) && calls.includes("delete evt12345"));
  assert.ok(calls.some((c) => c.startsWith("update evt12345")));
}
console.log("2 calendar: month view, add, change, delete; bad input is refused before it reaches Google");

// 3 to-dos
{
  const { deps } = makeDeps();
  assert.equal((await call(deps, "POST", "/api/todos/3/complete")).status, 200);
  assert.equal((await call(deps, "POST", "/api/todos/99/complete")).status, 404);
  assert.equal((await call(deps, "POST", "/api/todos/abc/complete")).status, 400);
}
console.log("3 to-dos: closed from the app");

// 4 the budget
{
  const { deps, expenses } = makeDeps();
  const added = await call(deps, "POST", "/api/expenses", { amount: "48.5", category: "식비", method: "옥토퍼스", note: "점심" });
  assert.equal(added.status, 200);
  const row = added.body as { id: number; cents: number; amount: string; source: string };
  assert.equal(row.cents, 4850);
  assert.equal(row.amount, "HK$48.50");
  assert.equal(row.source, "app");
  for (const amount of [0, -1, "abc", null, undefined, "9999999"]) assert.equal((await call(deps, "POST", "/api/expenses", { amount })).status, 400, String(amount));
  assert.equal((await call(deps, "POST", "/api/expenses", { amount: 5, date: "yesterday" })).status, 400, "a bad date is refused, not ignored");

  const month = await call(deps, "GET", "/api/expenses", undefined, { month: "2026-12" });
  const mb = month.body as { summary: { totalCents: number; count: number }; budgetCents: number | null; expenses: unknown[] };
  assert.equal(mb.summary.totalCents, 4850);
  assert.equal(mb.budgetCents, null);
  assert.equal(mb.expenses.length, 1);
  assert.equal(((await call(deps, "GET", "/api/expenses", undefined, { month: "2026-11" })).body as { expenses: unknown[] }).expenses.length, 0, "another month is empty");

  assert.equal((await call(deps, "PUT", "/api/budget", { amount: 5000 })).status, 200);
  assert.equal(((await call(deps, "GET", "/api/expenses")).body as { budgetCents: number }).budgetCents, 500000);
  assert.equal((await call(deps, "PUT", "/api/budget", { amount: 0 })).status, 400);

  assert.equal((await call(deps, "PATCH", `/api/expenses/${row.id}`, { amount: 60, note: "점심+커피" })).status, 200);
  assert.equal(expenses[0].cents, 6000);
  assert.equal((await call(deps, "PATCH", "/api/expenses/999", { amount: 60 })).status, 404);
  assert.equal((await call(deps, "PATCH", `/api/expenses/${row.id}`, { amount: "no" })).status, 400);
  assert.equal((await call(deps, "DELETE", `/api/expenses/${row.id}`)).status, 200);
  assert.equal((await call(deps, "DELETE", `/api/expenses/${row.id}`)).status, 404);
}
console.log("4 budget: add, list by month, budget, change, delete; bad amounts and dates refused");

// 5 an Apple Shortcut sending a payment
{
  const { deps, expenses } = makeDeps();
  const r = await call(deps, "POST", "/api/shortcut/expense", { amount: "32", merchant: "  Maxim's  ", card: "Octopus" });
  assert.equal(r.status, 200);
  assert.equal(expenses[0].source, "shortcut");
  assert.equal(expenses[0].method, "옥토퍼스");
  assert.equal(expenses[0].note, "Maxim's");
  assert.equal(expenses[0].category, "기타", "the app sorts it later");
  assert.equal((await call(deps, "POST", "/api/shortcut/expense", { amount: "0.0", merchant: "x" })).status, 400, "an empty payment (the shortcut sometimes sends 0.0) is refused");
}
console.log("5 shortcut: a payment is recorded as 기타, an empty one is refused");

// 6 unknown routes, and a dependency that throws
{
  const { deps } = makeDeps();
  assert.equal((await call(deps, "GET", "/api/nothing")).status, 404);
  assert.equal((await call(deps, "PUT", "/api/today")).status, 404, "a wrong method is not found, not an error");
  const broken: AppDeps = {
    ...deps,
    listEvents: async () => {
      throw new Error("google is down");
    },
  };
  const r = await call(broken, "GET", "/api/today");
  assert.equal(r.status, 500);
  assert.deepEqual(r.body, { error: "something went wrong" }, "the reason is not shown to the app");
}
console.log("6 unknown routes are 404; a failing dependency is a plain 500");

// 7 the listener: who is let in
{
  const { deps } = makeDeps();
  const TOKEN = "test-token-0123456789";
  const server = createAppServer(TOKEN, deps, new Map());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const get = (path: string, token?: string) => fetch(base + path, token ? { headers: { Authorization: `Bearer ${token}` } } : {});

  assert.equal((await get("/api/health")).status, 401, "no token");
  assert.equal((await get("/api/health", "wrong-token-0123456789")).status, 401, "wrong token");
  assert.equal((await get("/api/health", TOKEN.slice(0, -1))).status, 401, "a token that is almost right");
  const ok = await get("/api/health", TOKEN);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true });
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.equal((await get("/", TOKEN)).status, 404, "no pages loaded: nothing but /api");

  const post = (body: string) => fetch(`${base}/api/expenses`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body });
  assert.equal((await post(JSON.stringify({ amount: 10 }))).status, 200);
  assert.equal((await post("{not json")).status, 400, "a body that is not JSON");
  assert.equal((await fetch(`${base}/api/expenses`, { method: "POST", body: "{}" })).status, 401, "a write without a token");

  await new Promise<void>((resolve) => server.close(() => resolve()));
}
console.log("7 listener: no token or a wrong one is 401; bad JSON is 400; only /api is served");

// 8. the app's own pages: exactly the files in the folder, nothing else, no token needed, no data in them
{
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { loadWebFiles } = await import("../src/app/web-files.js");
  const dir = mkdtempSync(join(tmpdir(), "shiro-web-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>시로 홈</title>");
  writeFileSync(join(dir, "app.js"), "export {};");
  writeFileSync(join(dir, ".secret.js"), "no");
  writeFileSync(join(dir, "notes.txt"), "no");
  mkdirSync(join(dir, "sub"));
  writeFileSync(join(dir, "sub", "deep.js"), "no");
  const web = loadWebFiles(dir);
  assert.deepEqual([...web.keys()].sort(), ["/", "/app.js", "/index.html"], "dotfiles, unknown types and subfolders are left out");
  assert.equal(loadWebFiles(join(dir, "missing")).size, 0, "no folder: no pages, no crash");

  const server = createAppServer("pages-test-token-0123456789", makeDeps().deps, web);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const page = await fetch(base + "/");
  assert.equal(page.status, 200, "the page needs no token");
  assert.match(page.headers.get("content-type") ?? "", /text\/html/);
  assert.match(page.headers.get("content-security-policy") ?? "", /default-src 'self'/);
  assert.match(page.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");
  assert.match(await page.text(), /시로 홈/);
  assert.match((await fetch(base + "/app.js")).headers.get("content-type") ?? "", /javascript/);
  for (const path of ["/notes.txt", "/.secret.js", "/sub/deep.js", "/../api.ts", "/%2e%2e/api.ts", "/app.js/", "/APP.JS", "//app.js"]) {
    assert.equal((await fetch(base + path)).status, 404, `not served: ${path}`);
  }
  assert.equal((await fetch(base + "/", { method: "POST" })).status, 404, "pages are only read");
  assert.equal((await fetch(base + "/api/today")).status, 401, "the data still needs the token");
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
console.log("8 pages: only the folder's own files by exact name, with a strict content policy; the data still needs the token");

// 9. the conversation: history as shown, and a message whose answer is streamed line by line
{
  const { deps, calls } = makeDeps();
  const first = await call(deps, "GET", "/api/chat/history");
  assert.equal(first.status, 200);
  const page = first.body as { items: { id: number; from: string; first?: boolean; lines: { text: string }[] }[]; lastId: number };
  assert.deepEqual(page.items.map((i) => [i.id, i.from]), [[10, "owner"], [11, "shiro"], [13, "shiro"]], "the stand-in turn is not shown");
  assert.equal(page.items[1].lines[0].text, "안녕 주인님", "her tag is taken out");
  assert.equal(page.items[2].first, true);
  assert.equal(page.lastId, 13);
  const after = (await call(deps, "GET", "/api/chat/history", undefined, { after: "11" })).body as { items: { id: number }[]; lastId: number };
  assert.deepEqual(after.items.map((i) => i.id), [13]);
  const none = (await call(deps, "GET", "/api/chat/history", undefined, { after: "13" })).body as { items: unknown[]; lastId: number };
  assert.deepEqual([none.items.length, none.lastId], [0, 13], "nothing new: the same last id back");
  assert.equal((await call(deps, "GET", "/api/chat/history", undefined, { after: "x" })).status, 400);
  assert.ok(calls.includes("chatTurns - 60") && calls.includes("chatTurns 11 60"));

  const TOKEN9 = "chat-test-token-0123456789";
  const server = createAppServer(TOKEN9, deps, new Map());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const say = (body: unknown, token = TOKEN9) =>
    fetch(`${base}/api/chat`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const events = async (res: Response) => (await res.text()).trim().split("\n").map((l) => JSON.parse(l));

  const res = await say({ text: "안녕", narration: true });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /ndjson/);
  assert.deepEqual(await events(res), [{ type: "typing" }, { type: "line", text: "응!" }, { type: "line", text: "-# 시로가 고개를 끄덕인다." }, { type: "done" }]);
  assert.ok(calls.includes("sendChat 안녕 true"));
  assert.deepEqual(await events(await say({ text: "fail" })), [{ type: "error", message: "something went wrong" }], "a failing turn ends with an error, nothing more");
  assert.equal((await say({ text: "" })).status, 400, "an empty message");
  assert.equal((await say({ text: "가".repeat(4001) })).status, 400, "a message that is too long");
  assert.equal((await say({ text: "안녕" }, "wrong-token-0123456789")).status, 401, "no token, no Shiro");
  assert.ok(!calls.some((c) => c.startsWith("sendChat ") && c.includes("가가가")), "a refused message never reaches her");
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
console.log("9 conversation: history without stand-ins or tags; a message streams typing, her lines, done; bad or unauthorised ones never reach her");

console.log("ok");
process.exit(0);
