// 캘린더: Google Calendar's primary calendar as it is (events Shiro added are not marked apart), with the
// Canvas deadlines in gold. A month grid, the chosen day beside it (below it on a phone), and adding,
// changing and deleting events.

import { h, icon, show, toast, sheet, field, deleteButton } from "/ui.js";
import { api } from "/api.js";
import { addDays, addMonths, at, byStart, daysIn, dayKey, endMs, firstWeekday, hhmm, iso, longDate, monthTitle, onDay, shortDate, startMs } from "/time.js";

export async function render(main, { arg, go }) {
  const today = dayKey(Date.now());
  const day0 = /^\d{4}-\d{2}-\d{2}$/.test(arg ?? "") ? arg : null;
  const ym = day0 ? day0.slice(0, 7) : /^\d{4}-\d{2}$/.test(arg ?? "") ? arg : today.slice(0, 7);
  let selected = day0 ?? (today.startsWith(ym) ? today : `${ym}-01`);

  const { events, canvas } = await api(`calendar?month=${ym}`);
  const reload = () => render(main, { arg: selected, go });

  const head = h(
    "div",
    { class: "page-head" },
    h(
      "div",
      { class: "month-nav" },
      h("a", { class: "btn ghost icon", href: `#/calendar/${addMonths(ym, -1)}`, "aria-label": "이전 달" }, icon("left", 18)),
      h("h1", null, monthTitle(ym)),
      h("a", { class: "btn ghost icon", href: `#/calendar/${addMonths(ym, 1)}`, "aria-label": "다음 달" }, icon("right", 18)),
      h("a", { class: "btn small", href: `#/calendar/${today}` }, "오늘")
    ),
    h("button", { type: "button", class: "btn primary", onClick: () => openEventSheet(null, selected, reload) }, icon("plus", 18), "일정 추가")
  );

  // ---- the month ----
  const lead = firstWeekday(ym);
  const cellsCount = Math.ceil((lead + daysIn(ym)) / 7) * 7;
  const first = `${ym}-01`;
  const grid = h("div", { class: "month" });
  const cells = [];
  for (let i = 0; i < cellsCount; i++) {
    const day = addDays(first, i - lead);
    const inMonth = day.startsWith(ym);
    const evs = inMonth ? events.filter((e) => onDay(e, day)).sort(byStart) : [];
    const due = inMonth ? canvas.filter((c) => dayKey(c.dueMs) === day) : [];
    const items = [
      ...due.map((c) => h("span", { class: "chipe c" }, `${c.title} 마감`)),
      ...evs.map((e) => h("span", { class: "chipe" }, e.allDay ? e.summary : `${hhmm(startMs(e))} ${e.summary}`)),
    ];
    const label = `${longDate(at(day))}${evs.length + due.length ? `, 일정 ${evs.length + due.length}개` : ""}`;
    const cell = h(
      "button",
      {
        type: "button",
        class: ["cell", inMonth ? null : "out", day === today ? "today" : null].filter(Boolean).join(" "),
        "aria-pressed": String(day === selected),
        "aria-label": label,
        onClick: () => {
          if (!inMonth) return go(`#/calendar/${day}`);
          selected = day;
          go(`#/calendar/${day}`, { replace: true });
          for (const c of cells) c.el.setAttribute("aria-pressed", String(c.day === day));
          drawDay();
        },
      },
      h("span", { class: "n" }, h("span", null, String(Number(day.slice(8))))),
      items.slice(0, 2),
      items.length > 2 ? h("span", { class: "more" }, `+${items.length - 2}개`) : null,
      h("span", { class: "dots mini" }, [...due.map(() => h("i", { class: "c" })), ...evs.map(() => h("i"))].slice(0, 3))
    );
    cells.push({ day, el: cell });
    grid.append(cell);
  }
  const monthCard = h(
    "section",
    { class: "card grow", "aria-label": `${monthTitle(ym)} 달력` },
    h("div", { class: "weekhead", "aria-hidden": "true" }, ["일", "월", "화", "수", "목", "금", "토"].map((d) => h("span", null, d))),
    grid
  );

  // ---- the chosen day ----
  const dayCard = h("section", { class: "card side", "aria-live": "polite" });
  const drawDay = () => {
    const evs = events.filter((e) => onDay(e, selected)).sort(byStart);
    const due = canvas.filter((c) => dayKey(c.dueMs) === selected);
    show(
      dayCard,
      h("div", null, h("p", { class: "label" }, selected === today ? "오늘" : ""), h("h2", null, longDate(at(selected)))),
      evs.length + due.length === 0
        ? h("p", { class: "empty" }, "일정이 없어요")
        : h(
            "ul",
            { class: "agenda" },
            due.map((c) =>
              h(
                "li",
                { class: "c" },
                c.url && /^https:\/\//.test(c.url)
                  ? h("a", { class: "item", href: c.url, target: "_blank", rel: "noopener noreferrer" }, h("span", { class: "rail" }), canvasWhat(c))
                  : h("div", { class: "item" }, h("span", { class: "rail" }), canvasWhat(c))
              )
            ),
            evs.map((e) => h("li", null, h("button", { type: "button", onClick: () => openEventSheet(e, selected, reload) }, h("span", { class: "rail" }), h("span", { class: "what" }, h("b", null, e.summary), h("span", { class: "sub" }, eventTime(e))))))
          ),
      h("button", { type: "button", class: "btn primary", onClick: () => openEventSheet(null, selected, reload) }, icon("plus", 18), "이날 일정 추가"),
      h("p", { class: "sub" }, "Google 캘린더와 같은 일정이에요.")
    );
  };
  drawDay();

  show(main, head, h("div", { class: "row" }, monthCard, dayCard));
}

function canvasWhat(c) {
  return h("span", { class: "what" }, h("b", null, c.title), h("span", { class: "sub" }, `Canvas 마감 · ${hhmm(c.dueMs)}${c.course ? ` · ${c.course}` : ""}`));
}

function eventTime(e) {
  if (e.allDay) return "종일";
  const s = startMs(e);
  const en = endMs(e);
  return dayKey(s) === dayKey(en) ? `${hhmm(s)} – ${hhmm(en)}` : `${hhmm(s)} – ${shortDate(en)} ${hhmm(en)}`;
}

/** Adding (`event` null, on `day`) or changing one event. */
export function openEventSheet(event, day, onSaved) {
  // Only what the API can change: the title, and for a timed event within one day its times too.
  const s = event && !event.allDay ? startMs(event) : null;
  const en = event && !event.allDay ? endMs(event) : null;
  const timesEditable = !event || (!event.allDay && dayKey(s) === dayKey(en));
  const startDefault = (() => {
    if (s) return hhmm(s);
    const now = Date.now();
    if (day !== dayKey(now)) return "10:00";
    const next = new Date(Math.ceil(now / 3600000) * 3600000);
    return hhmm(next.getTime());
  })();
  const endDefault = en ? hhmm(en) : addHour(startDefault);

  const fields = [
    field("제목", h("input", { name: "summary", required: true, maxlength: 200, autocomplete: "off", value: event?.summary ?? "" })),
    timesEditable
      ? [
          field("날짜", h("input", { type: "date", name: "date", required: true, value: s ? dayKey(s) : day })),
          h("div", { class: "fields" }, field("시작", h("input", { type: "time", name: "start", required: true, value: startDefault })), field("끝", h("input", { type: "time", name: "end", required: true, value: endDefault }))),
        ]
      : null,
  ];
  const notes = [];
  if (event && !timesEditable) notes.push(event.allDay ? "종일 일정은 여기서 제목만 바꿀 수 있어요." : "여러 날에 걸친 일정은 여기서 제목만 바꿀 수 있어요.");
  if (event?.seriesId) notes.push("반복 일정이라 이 날짜의 회차만 바뀌어요.");

  const extra = event
    ? [
        deleteButton(event.seriesId ? "이 회차 삭제" : "삭제", async () => {
          try {
            await api(`calendar/events/${encodeURIComponent(event.id)}`, { method: "DELETE" });
            toast("삭제했어요");
            document.querySelector("dialog.sheet")?.close();
            onSaved();
          } catch (err) {
            toast(err.message, { error: true });
          }
        }),
      ]
    : [];

  return sheet({
    title: event ? "일정 고치기" : "일정 추가",
    note: notes.join(" ") || null,
    fields,
    extra,
    onSubmit: async (form) => {
      const f = new FormData(form);
      const body = { summary: String(f.get("summary")).trim() };
      if (timesEditable) {
        const d = String(f.get("date"));
        const a = String(f.get("start"));
        const b = String(f.get("end"));
        if (!(at(d, b) > at(d, a))) {
          toast("끝나는 시각이 시작보다 뒤여야 해요", { error: true });
          return false;
        }
        body.startIso = iso(d, a);
        body.endIso = iso(d, b);
      }
      try {
        if (event) await api(`calendar/events/${encodeURIComponent(event.id)}`, { method: "PATCH", body });
        else await api("calendar/events", { method: "POST", body });
        toast(event ? "고쳤어요" : "캘린더에 넣었어요");
        onSaved();
        return true;
      } catch (err) {
        toast(err.message, { error: true });
        return false;
      }
    },
  });
}

function addHour(hm) {
  const [hh, mm] = hm.split(":").map(Number);
  return `${String(Math.min(23, hh + 1)).padStart(2, "0")}:${String(hh >= 23 ? 59 : mm).padStart(2, "0")}`;
}
