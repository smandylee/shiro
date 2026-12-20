// What OpenClaw lets Shiro do, decided here before anything happens. Pure: a request, what was done
// lately and whether the stop switch is on, in; allow or block (with the reason), out.

const HOUR_MS = 60 * 60 * 1000;

/** The actions Shiro routes through OpenClaw, with how many of each an hour is believable. */
export const ACTIONS = {
  shiro_calendar_create: { perHour: 10 },
  shiro_calendar_delete: { perHour: 5 },
  shiro_send_dm: { perHour: 5 },
};

const isText = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
const isIso = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v.length <= 19 ? `${v}Z` : v));

function shape(tool, p) {
  if (!isText(p.ticket, 80)) return "no ticket from Shiro";
  switch (tool) {
    case "shiro_calendar_create":
      if (!isText(p.summary, 200)) return "an event needs a title (up to 200 characters)";
      if (!isIso(p.startIso) || !isIso(p.endIso)) return "start and end must be ISO times";
      if (p.repeatCount !== undefined && !(Number.isInteger(p.repeatCount) && p.repeatCount >= 1 && p.repeatCount <= 60)) return "a repeat is 1 to 60 times";
      return null;
    case "shiro_calendar_delete":
      return isText(p.eventId, 200) ? null : "which event: an id is needed";
    case "shiro_send_dm":
      if (!(typeof p.to === "string" && /^\d{15,21}$/.test(p.to))) return "the recipient must be a Discord user id";
      return isText(p.message, 2000) ? null : "a message is 1 to 2000 characters";
    default:
      return "not one of Shiro's actions";
  }
}

/**
 * @param {string} tool
 * @param {Record<string, unknown>} params
 * @param {{ at: number, tool: string }[]} done  actions allowed lately
 * @param {{ now: number, stopped: boolean }} state
 * @returns {{ allow: true } | { allow: false, reason: string }}
 */
export function decide(tool, params, done, { now, stopped }) {
  if (!(tool in ACTIONS)) return { allow: false, reason: "not one of Shiro's actions" };
  if (stopped) return { allow: false, reason: "Shiro's actions are stopped (the STOP file is there)" };
  const bad = shape(tool, params ?? {});
  if (bad) return { allow: false, reason: bad };
  const lastHour = done.filter((d) => d.tool === tool && d.at > now - HOUR_MS).length;
  if (lastHour >= ACTIONS[tool].perHour) return { allow: false, reason: `already ${lastHour} in the last hour (limit ${ACTIONS[tool].perHour})` };
  return { allow: true };
}
