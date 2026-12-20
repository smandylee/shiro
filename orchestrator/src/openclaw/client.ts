import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { describeVerdict, verifyExec, type Verdict } from "./verify-core.js";
import { note } from "../mind.js";

const GATEWAY_URL = process.env.OPENCLAW_GATEWAY_URL ?? "http://127.0.0.1:18789";
// Where OpenClaw keeps the default agent's session transcripts (it runs as the same user on the server).
const SESSIONS_DIR = process.env.OPENCLAW_SESSIONS_DIR ?? join(homedir(), ".openclaw", "agents", "main", "sessions");
const GATEWAY_TOKEN = process.env.OPENCLAW_GATEWAY_TOKEN;

if (!GATEWAY_TOKEN) {
  console.warn("[openclaw] OPENCLAW_GATEWAY_TOKEN not set — command execution disabled.");
}

const EXEC_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_CHARS = 3000;

/**
 * What the transcript of the session OpenClaw used for `user` says was run. The chat endpoint keys a
 * session as "…openai-user:<user>" (sessions.json maps that to the transcript file). Read only, and
 * only a file inside the sessions folder.
 */
async function checkTranscript(user: string, approved: string): Promise<Verdict> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const index = JSON.parse(await readFile(join(SESSIONS_DIR, "sessions.json"), "utf8")) as Record<string, { sessionFile?: string }>;
      const entry = Object.entries(index).find(([key]) => key.endsWith(`openai-user:${user}`))?.[1];
      const file = entry?.sessionFile ? resolve(entry.sessionFile) : null;
      if (file && file.startsWith(resolve(SESSIONS_DIR) + sep)) {
        return verifyExec((await readFile(file, "utf8")).split("\n"), approved);
      }
    } catch {
      /* not written yet, or not readable: try again shortly */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return { kind: "unknown", why: "session transcript not found" };
}

async function askGateway(prompt: string, sessionKey: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), EXEC_TIMEOUT_MS);

  try {
    const response = await fetch(`${GATEWAY_URL}/v1/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${GATEWAY_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "openclaw/default",
        user: sessionKey,
        messages: [{ role: "user", content: prompt }],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`openclaw request failed (${response.status}): ${body}`);
    }

    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const result = data.choices?.[0]?.message?.content;
    if (!result) {
      throw new Error(`openclaw returned empty content: ${JSON.stringify(data)}`);
    }
    return result;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Runs one already-approved shell command. The command text is fixed by the
 * time this is called — the prompt only asks for it to be run verbatim, so the
 * agent has no room to reinterpret what the owner approved.
 */
export async function runApprovedCommand(command: string): Promise<string> {
  if (!GATEWAY_TOKEN) {
    return "(오픈클로 연결이 안 되어 있어서 명령을 실행할 수 없어)";
  }

  const prompt = `아래 명령을 **그대로** 한 번만 실행하고 결과를 보고해줘.

명령:
\`\`\`
${command}
\`\`\`

규칙:
- 명령을 수정하거나 다른 명령으로 바꾸지 않는다. 적힌 그대로 실행한다.
- 추가로 다른 작업을 하지 않는다. 이 명령 하나만 실행한다.
- 표준 출력과 표준 에러를 그대로 보여준다. 실패하면 실패했다고 분명히 말한다.
- 결과를 꾸미거나 지어내지 않는다. 실제 출력만 전달한다.
- 실행이 안 되면(연결 안 됨, 승인 대기, 거부, 오류) 다른 방법이나 다른 실행 위치로 다시 시도하지 않는다. 안 된 이유만 그대로 보고한다.`;

  const user = `shiro:exec:${Date.now()}`;
  const out = await askGateway(prompt, user);
  const clipped = out.length > MAX_OUTPUT_CHARS ? `${out.slice(0, MAX_OUTPUT_CHARS)}\n...(출력이 길어서 여기까지)` : out;

  // The agent's own report is not the proof: its transcript is. (verify-core.ts)
  const verdict = await checkTranscript(user, command);
  const said = describeVerdict(verdict);
  console.log(`[openclaw] verify ${user}: ${said.log}`);
  note("command", verdict.kind === "match" ? "did" : "failed", command, said.log);
  return `${clipped}\n\n${said.owner}`;
}
