import { hasAvatarClient } from "./avatar/bridge.js";
import { getDeployingDevTask, getRunningDevTask } from "./memory/devtasks.js";
import { getSetting } from "./memory/settings.js";
import { notifyOn } from "./notify-prefs.js";
import { inQuietHours } from "./notify-core.js";
import { dueNotice, elapsedText, type TrackedTask } from "./taskwatch-core.js";

// Keeps the owner told while a long job runs (a development request or a deploy on the PC).
// Her tool's answer says it started and dev.ts says how it ended; this is the middle: a line every
// quarter of an hour, one when the PC has gone away mid-job, and one when it is taking far too long.
// Nothing here changes a job. It only talks, and the owner can switch it off (/알림 → 작업 진행).

type SendableChannel = { send: (content: string) => Promise<unknown> };
type GetChannel = (channelId: string) => Promise<SendableChannel | null>;

type Tracked = TrackedTask & { kind: "dev" | "deploy"; id: number; label: string; warnedAway: boolean };

const tracked = new Map<string, Tracked>();
const TICK_MS = 60_000;
const TZ = process.env.SHIRO_TZ ?? "Asia/Hong_Kong";
const QUIET_START = Number(process.env.SHIRO_QUIET_START ?? 23);
const QUIET_END = Number(process.env.SHIRO_QUIET_END ?? 8);

const keyOf = (kind: "dev" | "deploy", id: number) => `${kind}:${id}`;
const nameOf = (t: { kind: "dev" | "deploy"; id: number }) => (t.kind === "dev" ? `개발 요청 #${t.id}` : `배포 #${t.id}`);

export function trackTask(kind: "dev" | "deploy", id: number, label: string, startedMs = Date.now()): void {
  tracked.set(keyOf(kind, id), { kind, id, label: label.slice(0, 80), startedMs, lastNoticeMs: null, finalSent: false, warnedAway: false });
}

export function untrackTask(kind: "dev" | "deploy", id: number): void {
  tracked.delete(keyOf(kind, id));
}

/** The jobs running now, one line each; "" when there are none. */
export function runningTasksText(nowMs = Date.now()): string {
  return [...tracked.values()]
    .map((t) => `- ${nameOf(t)} (${elapsedText(Math.floor((nowMs - t.startedMs) / 60_000))}): ${t.label}`)
    .join("\n");
}

function localHour(d: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(d));
}

export function startTaskWatch(getChannel: GetChannel): void {
  // A restart must not forget what was already running.
  const running = getRunningDevTask();
  if (running) trackTask("dev", running.id, running.task);
  const deploying = getDeployingDevTask();
  if (deploying) trackTask("deploy", deploying.id, deploying.branch ?? deploying.task);

  setInterval(() => {
    tick(getChannel).catch((err) => console.error("[taskwatch] tick failed:", err));
  }, TICK_MS);
}

async function tick(getChannel: GetChannel): Promise<void> {
  if (tracked.size === 0 || !notifyOn("task")) return;
  const now = Date.now();
  // A progress line is not worth waking the owner for. The end of a job is still announced (dev.ts).
  if (inQuietHours(localHour(new Date(now)), QUIET_START, QUIET_END)) return;
  const channelId = getSetting("ownerChannelId");
  const channel = channelId ? await getChannel(channelId) : null;
  if (!channel) return;

  for (const t of tracked.values()) {
    if (!hasAvatarClient() && !t.warnedAway && now - t.startedMs > TICK_MS) {
      t.warnedAway = true;
      await channel.send(`${nameOf(t)} 하는 중인데 PC 쪽 연결이 끊긴 것 같아. 결과가 안 올 수도 있으니 PC가 켜져 있는지 봐줘.`);
      continue;
    }
    const notice = dueNotice(t, now);
    if (!notice) continue;
    t.lastNoticeMs = now;
    if (notice.final) {
      t.finalSent = true;
      await channel.send(`${nameOf(t)} 벌써 ${elapsedText(notice.minutes)}야. 너무 오래 걸려서 더는 알리지 않을게. 한번 직접 확인해줘.`);
    } else {
      await channel.send(`${nameOf(t)} 아직 하는 중이야 (${elapsedText(notice.minutes)}). 끝나면 바로 말해줄게.`);
    }
  }
}
