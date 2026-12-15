import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { cachedUpcomingCanvas, canvasEnabled } from "../canvas/feed.js";
import { createEvent, deleteEvent, listEventsBetween, updateEvent } from "../google/calendar.js";
import { addExpense, getMonthlyBudget, listExpenses, removeExpense, setMonthlyBudget, updateExpense } from "../memory/budget.js";
import { completeTodo, listOpenTodos } from "../memory/todos.js";
import { handleApi, type AppDeps } from "./api.js";

// The listener for Shiro Home. Everything it answers is in api.ts; this file only does what a web
// server must: check who is asking, read the request, write the answer.
//
// Fail closed, like the avatar bridge: without SHIRO_APP_TOKEN (16 characters or more) it does not
// start at all. It listens on 127.0.0.1 unless SHIRO_APP_HOST says otherwise, and the way to use it
// from the phone is to give it the server's Tailscale address there, so it is never open to the internet.

const MAX_BODY = 64 * 1024;

export function realDeps(): AppDeps {
  return {
    now: () => Date.now(),
    listEvents: listEventsBetween,
    createEvent: (summary, startIso, endIso) => createEvent(summary, startIso, endIso),
    updateEvent,
    deleteEvent,
    openTodos: () => listOpenTodos().map((t) => ({ id: t.id, text: t.text, due_at: t.due_at })),
    completeTodo,
    canvas: (days) =>
      canvasEnabled() ? cachedUpcomingCanvas(days).map((i) => ({ id: i.id, title: i.title, course: i.course, dueMs: i.dueMs, url: i.url })) : [],
    listExpenses,
    addExpense,
    updateExpense,
    removeExpense,
    getMonthlyBudget,
    setMonthlyBudget,
  };
}

const digest = (s: string) => createHash("sha256").update(s).digest();

function authorized(req: IncomingMessage, token: string): boolean {
  const header = req.headers.authorization ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  return timingSafeEqual(digest(given), digest(token));
}

function readBody(req: IncomingMessage): Promise<{ ok: true; body: unknown } | { ok: false }> {
  return new Promise((resolve) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        resolve({ ok: false });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({ ok: true, body: undefined });
      try {
        resolve({ ok: true, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
      } catch {
        resolve({ ok: false });
      }
    });
    req.on("error", () => resolve({ ok: false }));
  });
}

/** The server, not yet listening. Exported so it can be tested on any port with stand-in deps. */
export function createAppServer(token: string, deps: AppDeps): Server {
  return createServer(async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url ?? "/", "http://app.local");
      if (!url.pathname.startsWith("/api/")) return send(404, { error: "not found" });
      if (!authorized(req, token)) return send(401, { error: "unauthorized" });

      const parsed = req.method === "GET" || req.method === "DELETE" ? { ok: true as const, body: undefined } : await readBody(req);
      if (!parsed.ok) return send(400, { error: "bad body" });

      const out = await handleApi(
        { method: req.method ?? "GET", path: url.pathname, query: Object.fromEntries(url.searchParams), body: parsed.body },
        deps
      );
      send(out.status, out.body);
    } catch (err) {
      console.error("[app] server error:", err instanceof Error ? err.message : err);
      if (!res.headersSent) send(500, { error: "something went wrong" });
    }
  });
}

export function startAppServer(): void {
  const token = process.env.SHIRO_APP_TOKEN;
  if (!token || token.length < 16) {
    console.log("[app] SHIRO_APP_TOKEN is not set (16+ characters): the app server stays off");
    return;
  }
  const host = process.env.SHIRO_APP_HOST ?? "127.0.0.1";
  const port = Number(process.env.SHIRO_APP_PORT ?? 18800);
  const server = createAppServer(token, realDeps());
  server.on("error", (err) => console.error("[app] could not listen:", err.message));
  server.listen(port, host, () => console.log(`[app] listening on ${host}:${port}`));
}
