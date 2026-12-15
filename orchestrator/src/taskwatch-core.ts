// When to tell the owner that a long job (a development request, a deploy) is still running.
// The pure rule, so it can be tested without a clock or a channel; taskwatch.ts does the sending.
//
// The job's start and its end are already announced elsewhere (the tool's answer, dev.ts). What was
// missing is the long middle: nothing was said for as long as it took, and nothing at all when the
// PC went away and the result was never going to come.

export const FIRST_NOTICE_MIN = 10;
export const NOTICE_EVERY_MIN = 15;
/** After this she says it is taking too long and stops reporting. */
export const GIVE_UP_MIN = 180;

export type TrackedTask = {
  startedMs: number;
  lastNoticeMs: number | null;
  finalSent: boolean;
};

export type Notice = { minutes: number; final: boolean };

/** The notice due now for a job, or null. */
export function dueNotice(task: TrackedTask, nowMs: number): Notice | null {
  if (task.finalSent) return null;
  const minutes = Math.floor((nowMs - task.startedMs) / 60_000);
  if (minutes >= GIVE_UP_MIN) return { minutes, final: true };
  if (minutes < FIRST_NOTICE_MIN) return null;
  if (task.lastNoticeMs !== null && nowMs - task.lastNoticeMs < NOTICE_EVERY_MIN * 60_000) return null;
  return { minutes, final: false };
}

/** "방금", "12분째", "1시간 5분째" */
export function elapsedText(minutes: number): string {
  if (minutes < 1) return "방금 시작";
  if (minutes < 60) return `${minutes}분째`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}시간째` : `${h}시간 ${m}분째`;
}
