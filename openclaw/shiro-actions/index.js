// Shiro's actions in the world, as OpenClaw tools. Shiro asks for one through the gateway's
// /tools/invoke; the policy hook below decides; only then does the tool hand the action back to Shiro's
// executor (127.0.0.1, a shared secret, and a one-time ticket Shiro issued for exactly this request),
// which does it. Every decision and outcome goes into a ledger: times, tools and reasons, never content.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ACTIONS, decide } from "./policy.js";

const DIR = process.env.SHIRO_ACTIONS_DIR ?? join(homedir(), ".openclaw", "shiro-actions");
const LEDGER = join(DIR, "ledger.jsonl");
const STOP = join(DIR, "STOP");
const EXECUTOR = `http://127.0.0.1:${process.env.SHIRO_ACTION_PORT ?? 18792}/act`;
const SECRET = process.env.SHIRO_ACTION_SECRET ?? "";
const HOUR_MS = 60 * 60 * 1000;

mkdirSync(DIR, { recursive: true });

/** Allowed lately, for the hourly limits; read back from the ledger so a restart does not reset them. */
const allowed = (() => {
  try {
    const since = Date.now() - HOUR_MS;
    return readFileSync(LEDGER, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
      .filter((e) => e.decision === "allowed" && e.at > since).map((e) => ({ at: e.at, tool: e.tool }));
  } catch {
    return [];
  }
})();

function ledger(entry) {
  try {
    appendFileSync(LEDGER, JSON.stringify({ at: Date.now(), ...entry }) + "\n");
  } catch {
    /* the ledger is a record, not a gate */
  }
}

const str = (description) => ({ type: "string", description });
const PARAMS = {
  shiro_calendar_create: {
    description: "Add an event to the owner's Google Calendar (done by Shiro after this policy allows it).",
    properties: {
      summary: str("title"), startIso: str("start, ISO 8601"), endIso: str("end, ISO 8601"),
      repeatFreq: { type: "string", enum: ["DAILY", "WEEKLY", "MONTHLY"] }, repeatCount: { type: "integer" }, repeatUntil: str("repeat until, ISO date"),
    },
    required: ["summary", "startIso", "endIso"],
  },
  shiro_calendar_delete: {
    description: "Delete one event from the owner's Google Calendar.",
    properties: { eventId: str("the event id") },
    required: ["eventId"],
  },
  shiro_send_dm: {
    description: "Send a Discord direct message to someone other than the owner, on the owner's instruction.",
    properties: { to: str("Discord user id"), message: str("the message") },
    required: ["to", "message"],
  },
};

async function handBack(tool, params) {
  if (SECRET.length < 16) throw new Error("SHIRO_ACTION_SECRET is not set for the gateway");
  const res = await fetch(EXECUTOR, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-shiro-action-secret": SECRET },
    body: JSON.stringify({ tool, params }),
    signal: AbortSignal.timeout(60_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `executor answered ${res.status}`);
  return String(body.result ?? "");
}

export default {
  id: "shiro-actions",
  name: "Shiro actions",
  description: "Shiro's actions in the world pass through OpenClaw's tool policy.",
  register(api) {
    for (const [name, p] of Object.entries(PARAMS)) {
      api.registerTool({
        name,
        description: p.description,
        parameters: {
          type: "object",
          properties: { ...p.properties, ticket: str("Shiro's one-time ticket for this request") },
          required: [...p.required, "ticket"],
          additionalProperties: false,
        },
        async execute(_id, params) {
          try {
            const result = await handBack(name, params);
            ledger({ tool: name, decision: "done", ticket: params.ticket });
            return { content: [{ type: "text", text: result }], details: { done: true } };
          } catch (err) {
            const reason = err instanceof Error ? err.message : String(err);
            ledger({ tool: name, decision: "failed", ticket: params.ticket, reason });
            throw err;
          }
        },
      });
    }

    api.on("before_tool_call", async (event) => {
      if (!(event.toolName in ACTIONS)) return;
      const verdict = decide(event.toolName, event.params, allowed, { now: Date.now(), stopped: existsSync(STOP) });
      const ticket = typeof event.params?.ticket === "string" ? event.params.ticket.slice(0, 80) : undefined;
      if (!verdict.allow) {
        ledger({ tool: event.toolName, decision: "blocked", ticket, reason: verdict.reason });
        return { block: true, blockReason: verdict.reason };
      }
      allowed.push({ at: Date.now(), tool: event.toolName });
      while (allowed.length && allowed[0].at < Date.now() - HOUR_MS) allowed.shift();
      ledger({ tool: event.toolName, decision: "allowed", ticket });
    });
  },
};
