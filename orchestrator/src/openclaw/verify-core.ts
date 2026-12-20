// Checking what OpenClaw actually did with an approved command. No network, no files: the transcript
// lines come in, a verdict goes out.
//
// The command is handed to OpenClaw's agent in words ("run this, exactly, once"), so between the
// owner's approval and the shell there is a model that could change it. Its session transcript
// (one JSON object per line) records every tool call it made: an assistant message whose content has
// { type: "toolCall", name: "exec", arguments: { command } }, and a toolResult message with
// toolName "exec" whose details hold the status. Reading those is how Shiro knows whether what ran is
// what was approved — not the agent's own account of it.
//
// When the owner's PC was not connected, the agent has tried running the command on the gateway or in
// a sandbox instead (refused by OpenClaw's config): exactly the kind of deviation this catches.

export type ExecAttempt = { command: string; host?: string };
export type ExecOutcome = { status: string; error?: string };

export type Verdict =
  | { kind: "match"; status: string }
  | { kind: "mismatch"; attempts: ExecAttempt[] }
  | { kind: "none" }
  | { kind: "pending" }
  | { kind: "error"; error: string }
  | { kind: "unknown"; why: string };

/** The exec calls and their results in a transcript, oldest first. */
export function execTrail(lines: string[]): { attempts: ExecAttempt[]; outcomes: ExecOutcome[] } {
  const attempts: ExecAttempt[] = [];
  const outcomes: ExecOutcome[] = [];
  for (const line of lines) {
    let o: { message?: Record<string, unknown> };
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }
    const m = o?.message;
    if (!m || typeof m !== "object") continue;
    if (Array.isArray(m.content)) {
      for (const c of m.content as Record<string, unknown>[]) {
        if (c?.type !== "toolCall" || c.name !== "exec") continue;
        const args = (c.arguments ?? {}) as Record<string, unknown>;
        attempts.push({ command: typeof args.command === "string" ? args.command : "", ...(typeof args.host === "string" ? { host: args.host } : {}) });
      }
    }
    if (m.role === "toolResult" && m.toolName === "exec") {
      const d = (m.details ?? {}) as Record<string, unknown>;
      const text = Array.isArray(m.content) ? String((m.content[0] as Record<string, unknown>)?.text ?? "") : "";
      let error: string | undefined;
      try {
        const parsed = JSON.parse(text) as { error?: unknown };
        if (typeof parsed.error === "string") error = parsed.error;
      } catch {
        /* the result is plain output, not a JSON error */
      }
      outcomes.push({ status: typeof d.status === "string" ? d.status : m.isError === true ? "error" : "unknown", ...(error ? { error } : {}) });
    }
  }
  return { attempts, outcomes };
}

// Only the line endings and the outer whitespace may differ; anything else is a different command.
const same = (a: string, b: string) => a.replace(/\r\n?/g, "\n").trim() === b.replace(/\r\n?/g, "\n").trim();

/** Whether the transcript shows the approved command run as approved: once, word for word. */
export function verifyExec(lines: string[], approved: string): Verdict {
  const { attempts, outcomes } = execTrail(lines);
  if (attempts.length === 0) return { kind: "none" };
  if (attempts.length > 1 || !same(attempts[0].command, approved)) return { kind: "mismatch", attempts };
  const result = outcomes[outcomes.length - 1];
  if (!result) return { kind: "unknown", why: "no result recorded" };
  if (result.status === "approval-pending") return { kind: "pending" };
  if (result.status === "error") return { kind: "error", error: result.error ?? "unknown error" };
  return { kind: "match", status: result.status };
}

/** One line for the owner (Korean, appended to the output) and one for the log. */
export function describeVerdict(v: Verdict): { owner: string; log: string } {
  switch (v.kind) {
    case "match":
      return { owner: "(확인: 승인한 명령 그대로 한 번 실행됐어)", log: `match status=${v.status}` };
    case "mismatch":
      return {
        owner: `(주의: 승인한 명령과 다른 실행 시도가 있었어 — ${v.attempts.map((a) => `\`${a.command.slice(0, 120)}\`${a.host ? ` @${a.host}` : ""}`).join(", ")})`,
        log: `MISMATCH attempts=${v.attempts.length}`,
      };
    case "none":
      return { owner: "(확인: 명령이 실행되지 않았어)", log: "none" };
    case "pending":
      return { owner: "(확인: PC 쪽에서 실행 승인을 기다리는 중이라 실행되지 않았어)", log: "approval-pending" };
    case "error":
      return { owner: `(확인: 실행하지 못했어 — ${v.error.slice(0, 200)})`, log: `error ${v.error.slice(0, 120)}` };
    case "unknown":
      return { owner: "(확인: 실행 기록을 읽지 못해서 실제로 실행됐는지 모르겠어)", log: `unknown ${v.why}` };
  }
}
