import { randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { note } from "../mind.js";
import { Tickets } from "./actions-core.js";

// Shiro's actions in the world go through OpenClaw (the `shiro-actions` plugin in openclaw/ at the repo
// root). Shiro asks the gateway to run the action's tool; the plugin's policy decides; if allowed, the
// tool hands the action back to the executor here, which runs what Shiro asked for under a one-time
// ticket (actions-core.ts). If OpenClaw is not there or says no, the action does not happen.
//
// Off (everything runs directly, as before) until SHIRO_ACTION_SECRET is set: the gateway reads the
// same /etc/shiro.env, so the plugin and the executor share it.

const SECRET = process.env.SHIRO_ACTION_SECRET ?? "";
const PORT = Number(process.env.SHIRO_ACTION_PORT ?? 18792);
const GATEWAY_URL = process.env.OPENCLAW_GATEWAY_URL ?? "http://127.0.0.1:18789";
const GATEWAY_TOKEN = process.env.OPENCLAW_GATEWAY_TOKEN ?? "";
export const boundaryOn = SECRET.length >= 16 && GATEWAY_TOKEN.length > 0;

const tickets = new Tickets<string>();
/** Tickets whose work ran: if the gateway's answer is then lost, Shiro must not say it did not happen. */
const ran = new Map<string, string>();

function secretOk(given: string | undefined): boolean {
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}

if (boundaryOn) {
  createServer((req, res) => {
    const reply = (status: number, body: object) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method !== "POST" || req.url !== "/act") return reply(404, { error: "not found" });
    if (!secretOk(req.headers["x-shiro-action-secret"] as string | undefined)) return reply(401, { error: "unauthorized" });
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 64_000) req.destroy();
    });
    req.on("end", async () => {
      try {
        const { tool, params } = JSON.parse(raw) as { tool: string; params: Record<string, unknown> };
        const r = tickets.redeem(String(tool), params ?? {}, Date.now());
        if ("refused" in r) {
          console.warn(`[actions] refused a handed-back ${tool}: ${r.refused}`);
          return reply(403, { error: r.refused });
        }
        const result = await r.work();
        ran.set(String(params.ticket), result);
        reply(200, { result });
      } catch (err) {
        reply(500, { error: err instanceof Error ? err.message : "failed" });
      }
    });
  })
    .on("error", (err) => console.error("[actions] executor could not start:", err.message))
    .listen(PORT, "127.0.0.1", () => console.log(`[actions] through OpenClaw (executor on 127.0.0.1:${PORT})`));
} else {
  console.log("[actions] SHIRO_ACTION_SECRET not set: actions run directly, not through OpenClaw");
}

type Invoke = { ok?: boolean; result?: { content?: { text?: string }[] }; error?: { type?: string; message?: string } };

/**
 * Do an action in the world through OpenClaw: `tool` is the plugin's tool, `args` what its policy sees,
 * `work` the doing itself (run only if allowed), `what` how it reads in her mind record.
 */
export async function act(tool: string, args: Record<string, unknown>, work: () => Promise<string>, what: string): Promise<string> {
  if (!boundaryOn) return work();
  const ticket = randomUUID();
  tickets.issue(ticket, tool, args, work, Date.now());
  let status = 0;
  let body: Invoke = {};
  try {
    const res = await fetch(`${GATEWAY_URL}/tools/invoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${GATEWAY_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ tool, args: { ...args, ticket } }),
      signal: AbortSignal.timeout(90_000),
    });
    status = res.status;
    body = (await res.json().catch(() => ({}))) as Invoke;
  } catch (err) {
    body = { error: { message: err instanceof Error ? err.message : String(err) } };
  }
  tickets.cancel(ticket);
  const done = ran.get(ticket);
  ran.delete(ticket);

  if (status === 200 && body.ok) {
    note("act", "did", what, "OpenClaw 가 허락해서 함");
    return body.result?.content?.map((c) => c.text ?? "").join("\n") || done || "(했어)";
  }
  if (done !== undefined) {
    // It ran, but OpenClaw's answer did not come back: say what happened, not that it failed.
    note("act", "did", what, "OpenClaw 를 통해 했지만 답이 안 돌아옴");
    return done;
  }
  const reason = body.error?.message ?? `HTTP ${status}`;
  if (status === 403) {
    note("act", "held", what, `OpenClaw 규칙이 막음: ${reason}`);
    console.log(`[actions] ${tool} blocked by OpenClaw: ${reason}`);
    return `(OpenClaw 규칙이 막아서 안 했어: ${reason})`;
  }
  note("act", "failed", what, `OpenClaw 를 통과하지 못함: ${reason}`);
  console.error(`[actions] ${tool} did not get through OpenClaw (${status}): ${reason}`);
  return `(OpenClaw 를 통과하지 못해서 안 했어: ${reason})`;
}
