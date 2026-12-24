import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { cachedUpcomingCanvas, canvasEnabled } from "../canvas/feed.js";
import { createEvent, deleteEvent, listEventsBetween, updateEvent } from "../google/calendar.js";
import { addExpense, getMonthlyBudget, listExpenses, removeExpense, setMonthlyBudget, updateExpense } from "../memory/budget.js";
import { completeTodo, listOpenTodos } from "../memory/todos.js";
import { handleApi, type AppDeps, type ChatEvent } from "./api.js";
import { attachedNote, MAX_FILES_BYTES, messageOf, type ChatMessage } from "./chat-core.js";
import { getSetting } from "../memory/settings.js";
import { getLatestTurns, getTurnsAfter, narratedAmong } from "../memory/shortterm.js";
import { loadWebFiles, WEB_HEADERS, type WebFile } from "./web-files.js";

// The listener for Shiro Home. Everything it answers is in api.ts; this file only does what a web
// server must: check who is asking, read the request, write the answer. It also hands out the app's
// own pages (web-files.ts), which hold no data and need no token; every /api/ route does.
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
    chatTurns: ({ afterId, limit }) => {
      const key = getSetting("ownerChannelId");
      if (!key) return { turns: [], narrated: new Set<number>() };
      const turns = afterId === undefined ? getLatestTurns(key, limit) : getTurnsAfter(key, afterId, limit);
      return { turns, narrated: narratedAmong(turns.map((t) => t.id)) };
    },
    sendChat,
  };
}

/**
 * One message from the app, as a turn of the owner's one conversation: the same runTurn a Discord message
 * goes through (memory, tools, mood, her rules), with a channel that hands each line to `emit` at once.
 * Queued behind anything else in that conversation. turn.ts is loaded only here, so the routes can be
 * tested without the model's client.
 */
function sendChat({ text, narration, files }: ChatMessage, emit: (event: ChatEvent) => void): Promise<void> {
  const key = getSetting("ownerChannelId");
  const owner = process.env.DISCORD_OWNER_USER_ID;
  if (!key || !owner) return Promise.reject(new Error("the owner's conversation is not set up yet"));
  return import("../turn.js").then(
    ({ runExclusive, runTurn }) =>
      new Promise<void>((resolve, reject) => {
        runExclusive(key, async () => {
          try {
            await runTurn({
              channel: { send: async (line) => emit({ type: "line", text: line }), sendTyping: async () => emit({ type: "typing" }), paced: false },
              channelId: key,
              isOwner: true,
              authorId: owner,
              authorName: "주인님 (앱)",
              // What was attached stays in the conversation as a line (the files themselves are not kept).
              content: [text, attachedNote(files)].filter(Boolean).join("\n"),
              attachments: files.map((f) => ({ name: f.name, contentType: f.type, size: f.data.length, data: f.data })),
              via: "app",
              narration,
            });
            resolve();
          } catch (err) {
            reject(err);
          }
        });
      })
  );
}

const digest = (s: string) => createHash("sha256").update(s).digest();

function authorized(req: IncomingMessage, token: string): boolean {
  const header = req.headers.authorization ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  return timingSafeEqual(digest(given), digest(token));
}

function readBody(req: IncomingMessage, limit = MAX_BODY): Promise<{ ok: true; body: unknown } | { ok: false }> {
  return new Promise((resolve) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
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
export function createAppServer(token: string, deps: AppDeps, web: Map<string, WebFile> = loadWebFiles()): Server {
  return createServer(async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };
    try {
      // A path is taken as it is: "//app.js" would otherwise be read as the host "app.js" with path "/".
      const raw = req.url ?? "/";
      if (!raw.startsWith("/") || raw.startsWith("//")) return send(404, { error: "not found" });
      const url = new URL(raw, "http://app.local");
      if (!url.pathname.startsWith("/api/")) {
        const file = req.method === "GET" || req.method === "HEAD" ? web.get(url.pathname) : undefined;
        if (!file) return send(404, { error: "not found" });
        res.writeHead(200, { "Content-Type": file.type, "Content-Length": file.body.length, ...WEB_HEADERS });
        res.end(req.method === "HEAD" ? undefined : file.body);
        return;
      }
      if (!authorized(req, token)) return send(401, { error: "unauthorized" });

      // A message to Shiro: her answer is streamed, one JSON object per line, as she writes it.
      if (url.pathname === "/api/chat" && req.method === "POST") {
        // Files come along as base64: a third more than their size, plus the words.
        const parsed = await readBody(req, Math.ceil((MAX_FILES_BYTES * 4) / 3) + 64 * 1024);
        const msg = parsed.ok ? messageOf(parsed.body) : null;
        if (!msg) return send(400, { error: "words or files are needed (up to 4000 characters, 4 files, 10 MB each, 20 MB in all)" });
        res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
        const emit = (event: ChatEvent) => {
          if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`);
        };
        try {
          await deps.sendChat(msg, emit);
          emit({ type: "done" });
        } catch (err) {
          console.error("[app] chat failed:", err instanceof Error ? err.message : err);
          emit({ type: "error", message: "something went wrong" });
        }
        res.end();
        return;
      }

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
