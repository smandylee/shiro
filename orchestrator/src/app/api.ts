import {
  dayKey,
  formatHkd,
  monthBounds,
  monthKey,
  normalizeMethod,
  parseAmount,
  summarize,
  type Expense,
  type ExpenseSource,
} from "../budget-core.js";
import type { AppEvent } from "../google/calendar.js";
import { toItems, type ChatMessage, type StoredTurn } from "./chat-core.js";

// The routes of Shiro Home (the app on the phone and the PC). No web server in here: a request comes in
// as plain values and the answer goes out as a status and a JSON body, and everything it touches comes
// through `deps`, so the whole thing can be tested with stand-ins. app/server.ts is the part that listens.
//
// The app and Shiro read and write the same rows through the same functions (memory/budget.ts, the
// calendar, the to-dos), so what is entered here is known to her and what she writes down shows here.

export type ApiRequest = { method: string; path: string; query: Record<string, string>; body: unknown };
export type ApiResponse = { status: number; body: unknown };

export type AppTodo = { id: number; text: string; due_at: number | null };
export type AppCanvas = { id: string; title: string; course: string | null; dueMs: number; url: string | null };

export type AppDeps = {
  now(): number;
  listEvents(fromIso: string, toIso: string): Promise<AppEvent[]>;
  createEvent(summary: string, startIso: string, endIso: string): Promise<unknown>;
  updateEvent(id: string, patch: { summary?: string; startIso?: string; endIso?: string }): Promise<void>;
  deleteEvent(id: string): Promise<unknown>;
  openTodos(): AppTodo[];
  completeTodo(id: number): boolean;
  canvas(withinDays: number): AppCanvas[];
  listExpenses(fromMs: number, toMs: number): Expense[];
  addExpense(e: { cents: number; category?: unknown; method?: unknown; note?: string; spentAt?: number; source: ExpenseSource }): Expense;
  updateExpense(id: number, patch: { cents?: number; category?: unknown; method?: unknown; note?: string; spentAt?: number }): Expense | undefined;
  removeExpense(id: number): boolean;
  getMonthlyBudget(): number | null;
  setMonthlyBudget(cents: number): void;
  /** The conversation (the owner's one history): the newest `limit` turns, or those after `afterId`. */
  chatTurns(q: { afterId?: number; limit: number }): { turns: StoredTurn[]; narrated: Set<number> };
  /**
   * Sends the owner's message to Shiro as one turn of that conversation; `emit` is told each line of her
   * answer as it is ready. Resolves when the turn is over. Used by server.ts, which streams the lines.
   */
  sendChat(msg: ChatMessage, emit: (event: ChatEvent) => void): Promise<void>;
};

export type ChatEvent = { type: "line"; text: string } | { type: "typing" } | { type: "done" } | { type: "error"; message: string };

const CHAT_PAGE = 60;

const ok = (body: unknown): ApiResponse => ({ status: 200, body });
const bad = (message: string, status = 400): ApiResponse => ({ status, body: { error: message } });
const notFound = (): ApiResponse => bad("not found", 404);

const EVENT_ID = /^[A-Za-z0-9_]{5,1024}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function obj(body: unknown): Record<string, unknown> | null {
  return body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

/** An ISO time with a zone, or null. Shorter than 40 characters; "2026-12-16T10:00:00+08:00". */
function isoTime(v: unknown): string | null {
  return typeof v === "string" && v.length <= 40 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && Number.isFinite(Date.parse(v)) ? v : null;
}

function title(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim() : "";
  return s.length >= 1 && s.length <= 200 ? s : null;
}

function idOf(s: string): number | null {
  return /^\d{1,12}$/.test(s) ? Number(s) : null;
}

function amountOf(v: unknown): number | null {
  return typeof v === "number" || typeof v === "string" ? parseAmount(v) : null;
}

const expenseJson = (e: Expense) => ({ ...e, amount: formatHkd(e.cents) });

function monthSpending(deps: AppDeps, ym: string) {
  const b = monthBounds(ym)!;
  const list = deps.listExpenses(b.fromMs, b.toMs);
  return { month: ym, budgetCents: deps.getMonthlyBudget(), summary: summarize(list), expenses: list.map(expenseJson) };
}

export async function handleApi(req: ApiRequest, deps: AppDeps): Promise<ApiResponse> {
  const { method } = req;
  const parts = req.path.replace(/^\/api\//, "").split("/").filter(Boolean);
  const [a, b, c] = parts;

  try {
    if (method === "GET" && a === "health" && !b) return ok({ ok: true });

    // today: what the first screen shows
    if (method === "GET" && a === "today" && !b) {
      const now = deps.now();
      const today = dayKey(now);
      const from = new Date(Date.parse(`${today}T00:00:00+08:00`));
      const events = await deps.listEvents(from.toISOString(), new Date(from.getTime() + DAY_MS).toISOString());
      return ok({ date: today, events, todos: deps.openTodos(), canvas: deps.canvas(7), spending: monthSpending(deps, monthKey(now)) });
    }

    // calendar
    if (a === "calendar" && b === "events") {
      if (method === "POST" && !c) {
        const o = obj(req.body);
        const summary = title(o?.summary);
        const start = isoTime(o?.startIso);
        const end = isoTime(o?.endIso);
        if (!summary || !start || !end) return bad("summary, startIso and endIso are needed");
        if (Date.parse(end) <= Date.parse(start)) return bad("the end must be after the start");
        await deps.createEvent(summary, start, end);
        return ok({ ok: true });
      }
      if (c && EVENT_ID.test(c)) {
        if (method === "PATCH") {
          const o = obj(req.body);
          const patch: { summary?: string; startIso?: string; endIso?: string } = {};
          if (o?.summary !== undefined) {
            const s = title(o.summary);
            if (!s) return bad("summary is not valid");
            patch.summary = s;
          }
          if (o?.startIso !== undefined) {
            const s = isoTime(o.startIso);
            if (!s) return bad("startIso is not valid");
            patch.startIso = s;
          }
          if (o?.endIso !== undefined) {
            const s = isoTime(o.endIso);
            if (!s) return bad("endIso is not valid");
            patch.endIso = s;
          }
          if (patch.startIso && patch.endIso && Date.parse(patch.endIso) <= Date.parse(patch.startIso)) return bad("the end must be after the start");
          if (Object.keys(patch).length === 0) return bad("nothing to change");
          await deps.updateEvent(c, patch);
          return ok({ ok: true });
        }
        if (method === "DELETE") {
          await deps.deleteEvent(c);
          return ok({ ok: true });
        }
      }
    }
    if (method === "GET" && a === "calendar" && !b) {
      const ym = req.query.month ?? monthKey(deps.now());
      const bounds = monthBounds(ym);
      if (!bounds) return bad("month must look like 2026-12");
      const events = await deps.listEvents(new Date(bounds.fromMs).toISOString(), new Date(bounds.toMs).toISOString());
      const canvas = deps.canvas(366).filter((i) => i.dueMs >= bounds.fromMs && i.dueMs < bounds.toMs);
      return ok({ month: ym, events, canvas });
    }

    // the conversation (sending a message is streamed: server.ts)
    if (method === "GET" && a === "chat" && b === "history" && !c) {
      const after = req.query.after === undefined ? undefined : idOf(req.query.after);
      if (after === null) return bad("after must be a turn id");
      const { turns, narrated } = deps.chatTurns({ afterId: after, limit: CHAT_PAGE });
      return ok({ items: toItems(turns, narrated), lastId: turns.length ? turns[turns.length - 1].id : (after ?? 0) });
    }

    // to-dos
    if (method === "POST" && a === "todos" && b && c === "complete") {
      const id = idOf(b);
      if (id === null) return bad("bad id");
      return deps.completeTodo(id) ? ok({ ok: true }) : notFound();
    }

    // budget
    if (a === "expenses") {
      if (method === "GET" && !b) {
        const ym = req.query.month ?? monthKey(deps.now());
        if (!monthBounds(ym)) return bad("month must look like 2026-12");
        return ok(monthSpending(deps, ym));
      }
      if (method === "POST" && !b) {
        const o = obj(req.body);
        const cents = amountOf(o?.amount);
        if (cents === null) return bad("amount is not valid");
        let spentAt: number | undefined;
        if (o?.date !== undefined) {
          if (!isoTime(o.date)) return bad("date is not valid");
          spentAt = Date.parse(o.date as string);
        }
        const note = typeof o?.note === "string" ? o.note : "";
        return ok(expenseJson(deps.addExpense({ cents, category: o?.category, method: o?.method, note, spentAt, source: "app" })));
      }
      const id = b ? idOf(b) : null;
      if (id !== null && !c) {
        if (method === "DELETE") return deps.removeExpense(id) ? ok({ ok: true }) : notFound();
        if (method === "PATCH") {
          const o = obj(req.body);
          const patch: { cents?: number; category?: unknown; method?: unknown; note?: string; spentAt?: number } = {};
          if (o?.amount !== undefined) {
            const cents = amountOf(o.amount);
            if (cents === null) return bad("amount is not valid");
            patch.cents = cents;
          }
          if (o?.category !== undefined) patch.category = o.category;
          if (o?.method !== undefined) patch.method = o.method;
          if (typeof o?.note === "string") patch.note = o.note;
          if (o?.date !== undefined) {
            if (!isoTime(o.date)) return bad("date is not valid");
            patch.spentAt = Date.parse(o.date as string);
          }
          const updated = deps.updateExpense(id, patch);
          return updated ? ok(expenseJson(updated)) : notFound();
        }
      }
    }
    if (method === "PUT" && a === "budget" && !b) {
      const cents = amountOf(obj(req.body)?.amount);
      if (cents === null) return bad("amount is not valid");
      deps.setMonthlyBudget(cents);
      return ok({ ok: true, budgetCents: cents });
    }

    // an Apple Shortcut sending a payment (iPhone: Wallet "transaction" automation)
    if (method === "POST" && a === "shortcut" && b === "expense" && !c) {
      const o = obj(req.body);
      const cents = amountOf(o?.amount);
      if (cents === null) return bad("amount is not valid");
      const merchant = typeof o?.merchant === "string" ? o.merchant.trim().slice(0, 100) : "";
      const card = typeof o?.card === "string" ? o.card : "";
      return ok(expenseJson(deps.addExpense({ cents, category: "기타", method: normalizeMethod(card), note: merchant, source: "shortcut" })));
    }

    return notFound();
  } catch (err) {
    console.error("[app] request failed:", method, req.path, err instanceof Error ? err.message : err);
    return bad("something went wrong", 500);
  }
}
