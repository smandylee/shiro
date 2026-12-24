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
import { attachedNote, messageOf } from "../src/app/chat-core.js";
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

// The conversation: a little of yesterday and this morning, one question she started, one narrated reply.
type Turn = { id: number; role: "user" | "model"; text: string; at: number };
const turns: Turn[] = [];
const narrated = new Set<number>();
let nextTurn = 1;
const say = (role: Turn["role"], text: string, at: number, isNarrated = false) => {
  turns.push({ id: nextTurn, role, text, at });
  if (isNarrated) narrated.add(nextTurn);
  return nextTurn++;
};
say("user", "내일 오후 3시에 AI 기말시험이야", now - DAY - 3 * 3600000);
say("model", "[emotion:surprised]헉 내일이구나!\n[emotion:happy]오늘은 일찍 자, 주인님.", now - DAY - 3 * 3600000 + 30000);
say("user", "(시로가 먼저 질문했어)", now - 2 * 3600000);
say("model", "[emotion:happy]주인님, 일어났어? 시험 전에 아침은 먹었어?", now - 2 * 3600000 + 1000);
say("user", "응 토스트 먹었어", now - 2 * 3600000 + 600000);
say("model", '[emotion:love]시로가 만족스럽다는 듯 꼬리를 한 번 크게 흔든다.\n"잘했어. 시험 끝나면 맛있는 거 먹자."\n창밖으로 아침 햇살이 길게 들어와 책상 위 노트를 비춘다.', now - 2 * 3600000 + 630000, true);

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
  chatTurns: ({ afterId, limit }) => {
    const list = afterId === undefined ? turns.slice(-limit) : turns.filter((t) => t.id > afterId).slice(0, limit);
    return { turns: list, narrated: new Set(list.filter((t) => narrated.has(t.id)).map((t) => t.id)) };
  },
  // A stand-in Shiro: a typing beat, then her lines one by one, and the exchange kept like runTurn keeps it.
  sendChat: async ({ text: words, narration: isNarrated, files }, emit) => {
    const note = attachedNote(files);
    const text = [words, note].filter(Boolean).join("\n");
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    emit({ type: "typing" });
    await wait(700);
    const lines = isNarrated
      ? ["시로가 고개를 갸웃하며 주인님을 올려다본다.", `"${text.slice(0, 30)}... 라고? 정말?"`, "꼬리 끝이 살짝 말려 올라간다."]
      : files.length
        ? [`${files.length}개 받았어! ${files.map((f) => `${f.name}(${Math.round(f.data.length / 1024)}KB)`).join(", ")}`, "잘 볼게, 주인님."]
        : [`"${text.slice(0, 30)}" 말이지?`, "알았어, 주인님. 시로가 기억해 둘게."];
    for (const line of lines) {
      emit({ type: "line", text: isNarrated && !line.startsWith('"') ? `-# ${line}` : line });
      await wait(450);
    }
    say("user", text, Date.now());
    say("model", `[emotion:happy]${lines.join("\n")}`, Date.now(), isNarrated);
  },
};

const web = loadWebFiles();
createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://preview.local");
  // Preview only: a message from her as if it came in on Discord meanwhile (for the room's polling).
  if (url.pathname === "/__preview/from-shiro" && req.method === "POST") {
    say("user", "(시로가 먼저 말을 걸었어)", Date.now());
    say("model", "[emotion:happy]주인님, 디스코드에서 보낸 말도 여기 보여?", Date.now());
    return void res.writeHead(204).end();
  }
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
  if (url.pathname === "/api/chat" && req.method === "POST") {
    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8" });
    const msg = messageOf(body);
    if (!msg) return void res.writeHead(400, { "Content-Type": "application/json" }).end('{"error":"bad message"}');
    await deps.sendChat(msg, (e) => res.write(`${JSON.stringify(e)}\n`));
    res.write(`${JSON.stringify({ type: "done" })}\n`);
    return void res.end();
  }
  const out = await handleApi({ method: req.method ?? "GET", path: url.pathname, query: Object.fromEntries(url.searchParams), body }, deps);
  res.writeHead(out.status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(out.body));
}).listen(PORT, "127.0.0.1", () => console.log(`preview: http://127.0.0.1:${PORT}  token: ${TOKEN}`));
