// Dates in the owner's time (Hong Kong, UTC+8, no summer time), whatever the device's own clock says:
// the server reckons months and days the same way (budget-core.ts).

const OFFSET = 8 * 60 * 60 * 1000;
export const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const WEEKDAYS_LONG = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"];

const shifted = (ms) => new Date(ms + OFFSET);

/** "2026-12-20" */
export const dayKey = (ms) => shifted(ms).toISOString().slice(0, 10);
/** "2026-12" */
export const monthKey = (ms) => dayKey(ms).slice(0, 7);
/** The moment a Hong Kong date and time begins. */
export const at = (day, time = "00:00") => Date.parse(`${day}T${time}:00+08:00`);
/** What the API wants for a time: "2026-12-20T15:00:00+08:00". */
export const iso = (day, time) => `${day}T${time}:00+08:00`;

export function parts(ms) {
  const d = shifted(ms);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay(), hh: d.getUTCHours(), mi: d.getUTCMinutes() };
}

const two = (n) => String(n).padStart(2, "0");
/** "15:00" */
export const hhmm = (ms) => {
  const p = parts(ms);
  return `${two(p.hh)}:${two(p.mi)}`;
};
/** "12월 20일 (일)" */
export const shortDate = (ms) => {
  const p = parts(ms);
  return `${p.m}월 ${p.d}일 (${WEEKDAYS[p.wd]})`;
};
/** "12월 20일 일요일" */
export const longDate = (ms) => {
  const p = parts(ms);
  return `${p.m}월 ${p.d}일 ${WEEKDAYS_LONG[p.wd]}`;
};
/** "오후 3:05" */
export const clockText = (ms) => {
  const p = parts(ms);
  return `${p.hh < 12 ? "오전" : "오후"} ${p.hh % 12 || 12}:${two(p.mi)}`;
};

/** "2026-12" → "2027-01" for n = 1. */
export function addMonths(ym, n) {
  const [y, m] = ym.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${t.getUTCFullYear()}-${two(t.getUTCMonth() + 1)}`;
}
export const monthTitle = (ym) => `${Number(ym.slice(0, 4))}년 ${Number(ym.slice(5))}월`;
export const daysIn = (ym) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5)), 0)).getUTCDate();
/** 0 = Sunday, for the first day of the month. */
export const firstWeekday = (ym) => new Date(`${ym}-01T00:00:00Z`).getUTCDay();
/** "2026-12-20" plus n days. */
export const addDays = (day, n) => dayKey(at(day) + n * 86400000);

/** "2시간 30분 뒤", "12분 뒤" */
export function inText(ms) {
  const min = Math.max(1, Math.round(ms / 60000));
  const hh = Math.floor(min / 60);
  const mm = min % 60;
  return `${hh > 0 ? `${hh}시간 ` : ""}${mm > 0 || hh === 0 ? `${mm}분 ` : ""}뒤`;
}

// ---- calendar events as the API gives them (google/calendar.ts AppEvent) ----

export const startMs = (e) => (e.allDay ? at(e.startDate) : Date.parse(e.startIso));
export const endMs = (e) => (e.allDay ? at(e.endDate) : Date.parse(e.endIso));

/** Whether an event falls on a day: a timed one by where it starts, an all-day one on every day it spans. */
export function onDay(e, day) {
  if (e.allDay) return e.startDate <= day && day < e.endDate;
  return dayKey(Date.parse(e.startIso)) === day;
}

/** All-day first, then by start. */
export const byStart = (a, b) => (a.allDay === b.allDay ? startMs(a) - startMs(b) : a.allDay ? -1 : 1);

// ---- money: Hong Kong cents, as the server keeps them (budget-core.ts formatHkd) ----

/** 4800 → "HK$48", 4850 → "HK$48.50" */
export function hkd(cents) {
  const whole = Math.trunc(cents / 100);
  const rest = Math.abs(cents % 100);
  return `HK$${whole.toLocaleString("en-US")}${rest === 0 ? "" : `.${two(rest)}`}`;
}
