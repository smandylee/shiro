// 오늘: today's events, what is still open (to-dos and Canvas deadlines), the month's spending, and this
// week at a glance. No chat here: Shiro is talked to in her own room.

import { h, show, toast, bar } from "/ui.js";
import { api } from "/api.js";
import { addDays, at, byStart, daysIn, dayKey, endMs, hhmm, hkd, inText, monthKey, onDay, parts, shortDate, startMs, WEEKDAYS } from "/time.js";
import { openExpenseSheet, CATEGORY_COLOR } from "/budget.js";

export async function render(main, { go }) {
  const now = Date.now();
  const today = dayKey(now);
  const data = await api("today");

  // This week, Sunday to Saturday, which can reach into next month or last month.
  const sunday = addDays(today, -parts(now).wd);
  const week = Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
  const months = [...new Set(week.map((d) => d.slice(0, 7)))];
  const weekData = await Promise.all(months.map((m) => api(`calendar?month=${m}`).catch(() => null)));
  const weekEvents = weekData.flatMap((w) => w?.events ?? []);
  const weekCanvas = weekData.flatMap((w) => w?.canvas ?? []);

  const reload = () => render(main, { go });
  show(
    main,
    h("div", { class: "cards" }, eventsCard(data.events, now), openCard(data.todos, data.canvas, now), moneyCard(data.spending, now, reload)),
    weekCard(week, today, weekEvents, weekCanvas, data.canvas, weekData.some((w) => w === null))
  );
}

function eventsCard(events, now) {
  const list = [...events].sort(byStart);
  const next = list.find((e) => !e.allDay && startMs(e) > now);
  return h(
    "section",
    { class: "card", "aria-labelledby": "t-events" },
    h("div", { class: "card-head" }, h("h2", { id: "t-events" }, "오늘 일정"), h("a", { class: "aside", href: "#/calendar" }, "캘린더 열기")),
    list.length === 0
      ? h("p", { class: "empty" }, "오늘은 일정이 없어요")
      : h(
          "ol",
          { class: "timeline" },
          list.map((e) => {
            const s = startMs(e);
            const en = endMs(e);
            let state = "";
            let cls = null;
            if (e.allDay) {
              state = "종일";
            } else if (en <= now) {
              state = `${hhmm(en)}까지 · 지남`;
              cls = "past";
            } else if (s <= now) {
              state = `${hhmm(en)}까지 · 진행 중`;
            } else if (e === next) {
              state = `${hhmm(en)}까지 · ${inText(s - now)}`;
              cls = "next";
            } else {
              state = `${hhmm(en)}까지`;
            }
            return h(
              "li",
              { class: cls },
              h("span", { class: "t" }, e.allDay ? "종일" : hhmm(s)),
              h("span", { class: "rail" }),
              h("span", { class: "what" }, h("b", null, e.summary), e.allDay ? null : h("span", { class: "sub" }, state))
            );
          })
        )
  );
}

function dueText(ms, now) {
  if (ms < now) return { text: `기한 지남 · ${shortDate(ms)} ${hhmm(ms)}`, warn: true };
  if (dayKey(ms) === dayKey(now)) return { text: `오늘 ${hhmm(ms)}까지`, warn: true };
  return { text: `${shortDate(ms)} ${hhmm(ms)}`, warn: ms - now < 24 * 3600000 };
}

function openCard(todos, canvas, now) {
  const box = h("div", { class: "checks" });
  const count = h("span", { class: "aside" });
  let left = todos.length + canvas.length;
  const setCount = () => (count.textContent = left === 0 ? "다 했어요" : `${left}개 남음`);
  setCount();

  for (const t of todos) {
    const due = t.due_at === null ? { text: "기한 없음", warn: false } : dueText(t.due_at, now);
    const input = h("input", { type: "checkbox", "aria-label": `${t.text} 완료` });
    const row = h("label", { class: "check" }, input, h("span", { class: "what" }, h("b", null, t.text), h("span", { class: due.warn ? "sub warn" : "sub" }, due.text)));
    input.addEventListener("change", async () => {
      if (!input.checked) return;
      input.disabled = true;
      try {
        await api(`todos/${t.id}/complete`, { method: "POST" });
        row.classList.add("done");
        left -= 1;
        setCount();
        toast("완료 처리했어요");
      } catch (err) {
        input.checked = false;
        input.disabled = false;
        toast(err.message, { error: true });
      }
    });
    box.append(row);
  }
  for (const c of [...canvas].sort((a, b) => a.dueMs - b.dueMs)) {
    const due = dueText(c.dueMs, now);
    box.append(
      h(
        "div",
        { class: "check canvas" },
        h("span", { class: "dot", "aria-hidden": "true" }, h("span")),
        h("span", { class: "what" }, h("b", null, c.title), h("span", { class: due.warn ? "sub warn" : "sub" }, `Canvas${c.course ? ` · ${c.course}` : ""} · ${due.text}`))
      )
    );
  }
  return h(
    "section",
    { class: "card", "aria-labelledby": "t-open" },
    h("div", { class: "card-head" }, h("h2", { id: "t-open" }, "할 일 · 과제"), count),
    left === 0 ? h("p", { class: "empty" }, "남은 할 일이 없어요") : box
  );
}

function moneyCard(spending, now, reload) {
  const { budgetCents, summary } = spending;
  const p = parts(now);
  const month = monthKey(now);
  const daysLeft = daysIn(month) - p.d + 1;
  const remain = budgetCents ? budgetCents - summary.totalCents : null;
  return h(
    "section",
    { class: "card", "aria-labelledby": "t-money" },
    h("div", { class: "card-head" }, h("h2", { id: "t-money" }, `${p.m}월 가계부`), h("a", { class: "aside", href: "#/budget" }, "자세히")),
    h(
      "div",
      null,
      h("span", { class: "big" }, hkd(summary.totalCents)),
      budgetCents ? h("span", { class: "sub" }, ` / 예산 ${hkd(budgetCents)}`) : null
    ),
    budgetCents
      ? [
          bar(summary.totalCents / budgetCents),
          h(
            "p",
            { class: remain < 0 ? "sub warn" : "sub" },
            remain < 0 ? `예산을 ${hkd(-remain)} 넘었어요` : `${Math.round((summary.totalCents / budgetCents) * 100)}% 사용 · 남은 ${daysLeft}일 하루 ${hkd(Math.floor(remain / daysLeft))}`
          ),
        ]
      : h("p", { class: "sub" }, h("a", { href: "#/budget" }, "예산을 정하면"), " 남은 돈을 계산해 드려요"),
    summary.byCategory.length
      ? h(
          "ul",
          { class: "legend" },
          summary.byCategory.slice(0, 4).map((c) => {
            const key = h("i");
            key.style.background = CATEGORY_COLOR[c.category] ?? "#C9D0DA";
            return h("li", null, h("span", { class: "key" }, key, c.category), h("b", { class: "num" }, hkd(c.cents)));
          })
        )
      : h("p", { class: "empty" }, "이번 달 기록이 아직 없어요"),
    h("button", { type: "button", class: "btn", onClick: () => openExpenseSheet(null, reload) }, "+ 지출 추가")
  );
}

function weekCard(week, today, events, canvas, upcoming, partial) {
  const next = [...upcoming].sort((a, b) => a.dueMs - b.dueMs)[0];
  return h(
    "section",
    { class: "card", "aria-labelledby": "t-week" },
    h("div", { class: "card-head" }, h("h2", { id: "t-week" }, "이번 주")),
    h(
      "div",
      { class: "week" },
      week.map((d) => {
        const evs = events.filter((e) => onDay(e, d)).length;
        const due = canvas.filter((c) => dayKey(c.dueMs) === d).length;
        const p = parts(at(d));
        return h(
          "a",
          { href: `#/calendar/${d}`, class: d === today ? "today" : null, "aria-label": `${p.m}월 ${p.d}일 ${WEEKDAYS[p.wd]}요일, 일정 ${evs + due}개` },
          h("span", { class: "wd" }, WEEKDAYS[p.wd]),
          h("span", { class: "dn" }, String(p.d)),
          h("span", { class: "dots" }, [...Array(Math.min(due, 3)).fill(0).map(() => h("i", { class: "c" })), ...Array(Math.min(evs, 3 - Math.min(due, 3))).fill(0).map(() => h("i"))])
        );
      })
    ),
    h("p", { class: "sub" }, next ? `다음 Canvas 마감: ${next.title} · ${shortDate(next.dueMs)} ${hhmm(next.dueMs)}` : "일주일 안에 Canvas 마감은 없어요"),
    partial ? h("p", { class: "sub warn" }, "이번 주 일정 일부를 불러오지 못했어요") : null
  );
}
