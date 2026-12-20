// Shiro Home on made-up data, for looking at the pages without the real server (which needs the
// database and Google). The routes are the real ones (app/api.ts); only what they touch is a stand-in,
// held in memory, so adding, changing and deleting work until it is stopped.
//
//   cd orchestrator && npx tsx tests/app-preview.ts      → http://127.0.0.1:18801  (token: preview-token-0123456789)
//
// Runs on the MacBook too: nothing here opens a database.

import { createServer } from "node:http";
import { handleApi, type AppDeps } from "../src/app/api.js";
import { loadWebFiles, WEB_HEADERS } from "../src/app/web-files.js";
import type { Expense } from "../src/budget-core.js";
import type { AppEvent } from "../src/google/calendar.js";

const TOKEN = "preview-token-0123456789";
const PORT = Number(process.env.PORT ?? 18801);
const now = Date.now();
const DAY = 86400000;
const hk = (ms: number) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
const today = hk(now);
const t = (dayOffset: number, time: string) => `${hk(now + dayOffset * DAY)}T${time}:00+08:00`;

let nextEvent = 1;
const events: AppEvent[] = [];
const ev = (dayOffset: number, a: string, b: string, summary: string, extra: Partial<AppEvent> = {}) =>
  events.push({ id: `prev${nextEvent++}x`, summary, allDay: false, startIso: t(dayOffset, a), endIso: t(dayOffset, b), ...extra });
ev(0, "10:30", "12:20", "데이터베이스 수업");
ev(0, "15:00", "17:00", "AI 기말시험");
ev(0, "19:00", "21:00", "친구들이랑 저녁");
ev(-3, "16:00", "17:00", "팀플 회의");
ev(-5, "11:00", "12:00", "치과");
ev(2, "10:30", "12:20", "데이터베이스 수업", { seriesId: "series1" });
ev(4, "09:30", "11:30", "알고리즘 기말");
ev(9, "14:00", "16:00", "영화 보기");
events.push({ id: `prev${nextEvent++}x`, summary: "크리스마스", allDay: true, startDate: hk(now + 5 * DAY), endDate: hk(now + 6 * DAY) });

const todos = [
  { id: 1, text: "AI 정리노트 마지막 장 보기", due_at: Date.parse(t(0, "14:30")) },
  { id: 2, text: "장보기", due_at: null as number | null },
  { id: 3, text: "은행 서류 내기", due_at: Date.parse(t(-1, "18:00")) },
];
const canvas = [
  { id: "c1", title: "Assignment 4", course: "COMP", dueMs: Date.parse(t(1, "23:59")), url: "https://canvas.example.edu/a4" },
  { id: "c2", title: "Lab Report 6", course: "ENG", dueMs: Date.parse(t(4, "23:59")), url: null },
];

const expenses: Expense[] = [];
let nextExpense = 1;
const spend = (dayOffset: number, time: string, cents: number, category: string, method: string, note: string, source: Expense["source"] = "app") =>
  expenses.push({ id: nextExpense++, cents, category, method, note, spentAt: Date.parse(t(dayOffset, time)), source });
const dom = Number(today.slice(8));
for (let d = 1; d < dom; d++) {
  const off = d - dom;
  spend(off, "08:50", 960, "교통", "옥토퍼스", "MTR");
  spend(off, "12:40", 4200 + (d % 5) * 900, "식비", "옥토퍼스", d % 3 ? "학교 식당" : "쌀국수");
  if (d % 4 === 0) spend(off, "20:10", 8540 + d * 30, "식비", "카드", "배달 (Foodpanda)");
  if (d % 7 === 2) spend(off, "15:20", 23900, "쇼핑", "카드", "옷");
}
spend(-dom + 5, "22:30", 5800, "생활", "카드", "Spotify");
spend(0, "09:40", 960, "교통", "옥토퍼스", "MTR");
spend(0, "12:24", 6800, "식비", "옥토퍼스", "쌀국수", "shiro");
for (let d = 1; d <= 28; d++) spend(-dom - (31 - d), "13:00", 5200 + (d % 6) * 700, "식비", "옥토퍼스", "점심"); // last month
let budget: number | null = 600000;

const deps: AppDeps = {
  now: () => Date.now(),
  listEvents: async (from, to) => events.filter((e) => {
    const s = e.allDay ? Date.parse(`${e.startDate}T00:00:00+08:00`) : Date.parse(e.startIso!);
    return s >= Date.parse(from) && s < Date.parse(to);
  }),
  createEvent: async (summary, startIso, endIso) => void events.push({ id: `prev${nextEvent++}x`, summary, allDay: false, startIso, endIso }),
  updateEvent: async (id, patch) => {
    const e = events.find((x) => x.id === id);
    if (!e) throw new Error("no such event");
    Object.assign(e, patch);
  },
  deleteEvent: async (id) => void events.splice(events.findIndex((x) => x.id === id), 1),
  openTodos: () => todos,
  completeTodo: (id) => {
    const i = todos.findIndex((x) => x.id === id);
    if (i < 0) return false;
    todos.splice(i, 1);
    return true;
  },
  canvas: (days) => canvas.filter((c) => c.dueMs > Date.now() && c.dueMs < Date.now() + days * DAY),
  listExpenses: (from, to) => expenses.filter((e) => e.spentAt >= from && e.spentAt < to),
  addExpense: (e) => {
    const row: Expense = { id: nextExpense++, cents: e.cents, category: String(e.category ?? "기타"), method: String(e.method ?? "카드"), note: e.note ?? "", spentAt: e.spentAt ?? Date.now(), source: e.source };
    expenses.push(row);
    return row;
  },
  updateExpense: (id, patch) => {
    const e = expenses.find((x) => x.id === id);
    if (!e) return undefined;
    if (patch.cents !== undefined) e.cents = patch.cents;
    if (patch.category !== undefined) e.category = String(patch.category);
    if (patch.method !== undefined) e.method = String(patch.method);
    if (patch.note !== undefined) e.note = patch.note;
    if (patch.spentAt !== undefined) e.spentAt = patch.spentAt;
    return e;
  },
  removeExpense: (id) => {
    const i = expenses.findIndex((x) => x.id === id);
    if (i < 0) return false;
    expenses.splice(i, 1);
    return true;
  },
  getMonthlyBudget: () => budget,
  setMonthlyBudget: (cents) => void (budget = cents),
};

const web = loadWebFiles();
createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://preview.local");
  if (!url.pathname.startsWith("/api/")) {
    const file = web.get(url.pathname);
    if (!file) return void res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": file.type, ...WEB_HEADERS });
    return void res.end(file.body);
  }
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return void res.writeHead(401, { "Content-Type": "application/json" }).end('{"error":"unauthorized"}');
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
  const out = await handleApi({ method: req.method ?? "GET", path: url.pathname, query: Object.fromEntries(url.searchParams), body }, deps);
  res.writeHead(out.status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(out.body));
}).listen(PORT, "127.0.0.1", () => console.log(`preview: http://127.0.0.1:${PORT}  token: ${TOKEN}`));
