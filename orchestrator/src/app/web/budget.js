// 가계부: the month's spending in Hong Kong dollars, against the budget, by day and by category, and the
// list. Rows entered here and the ones Shiro writes down are the same rows (memory/budget.ts).

import { h, icon, show, toast, sheet, field, select, deleteButton, bar } from "/ui.js";
import { api } from "/api.js";
import { addMonths, at, daysIn, dayKey, hhmm, hkd, iso, monthKey, monthTitle, parts } from "/time.js";

// The same lists as budget-core.ts (EXPENSE_CATEGORIES, PAY_METHODS): keep them in step.
export const CATEGORIES = ["식비", "교통", "생활", "쇼핑", "문화", "의료", "기타"];
export const METHODS = ["옥토퍼스", "카드", "현금"];
export const CATEGORY_COLOR = { 식비: "#1F7FB8", 교통: "#C98A2A", 생활: "#17181C", 쇼핑: "#7CC4EC", 문화: "#E0B565", 의료: "#8E949E", 기타: "#C9D0DA" };
const SOURCE_LABEL = { shiro: "시로가 기록", shortcut: "Apple Pay 자동" };
const PAGE = 20; // rows of the list shown at a time

let filter = "전체";

export async function render(main, { arg, go }) {
  const now = Date.now();
  const thisMonth = monthKey(now);
  const ym = /^\d{4}-\d{2}$/.test(arg ?? "") ? arg : thisMonth;
  const current = ym === thisMonth;
  const [data, last] = await Promise.all([api(`expenses?month=${ym}`), current ? api(`expenses?month=${addMonths(ym, -1)}`).catch(() => null) : null]);
  const reload = () => render(main, { arg: ym, go });

  const { summary, budgetCents, expenses } = data;
  const today = parts(now).d;

  // ---- head ----
  const head = h(
    "div",
    { class: "page-head" },
    h(
      "div",
      { class: "month-nav" },
      h("a", { class: "btn ghost icon", href: `#/budget/${addMonths(ym, -1)}`, "aria-label": "이전 달" }, icon("left", 18)),
      h("h1", null, `${monthTitle(ym)} 가계부`),
      h("a", { class: "btn ghost icon", href: `#/budget/${addMonths(ym, 1)}`, "aria-label": "다음 달" }, icon("right", 18))
    ),
    h(
      "div",
      { class: "actions" },
      h("button", { type: "button", class: "btn", onClick: () => openBudgetSheet(budgetCents, reload) }, "예산 설정"),
      h("button", { type: "button", class: "btn primary", onClick: () => openExpenseSheet(null, reload) }, icon("plus", 18), "기록 추가")
    )
  );

  // ---- three numbers ----
  const spent = h(
    "section",
    { class: "card dark", "aria-label": "이번 달 지출" },
    h("p", { class: "label" }, current ? "이번 달 지출" : "지출"),
    h("p", { class: "big" }, hkd(summary.totalCents)),
    budgetCents ? [bar(summary.totalCents / budgetCents), h("p", { class: "sub" }, `예산 ${hkd(budgetCents)}의 ${Math.round((summary.totalCents / budgetCents) * 100)}%`)] : h("p", { class: "sub" }, `기록 ${summary.count}건`)
  );

  let left;
  if (budgetCents) {
    const remain = budgetCents - summary.totalCents;
    const daysLeft = current ? daysIn(ym) - today + 1 : 0;
    left = h(
      "section",
      { class: "card", "aria-label": "남은 예산" },
      h("p", { class: "label" }, remain >= 0 ? "남은 예산" : "예산 초과"),
      h("p", { class: "big" }, hkd(Math.abs(remain))),
      remain >= 0 && daysLeft > 0 ? h("p", { class: "sub" }, `남은 ${daysLeft}일 동안 하루 ${hkd(Math.floor(remain / daysLeft))}`) : remain < 0 ? h("p", { class: "sub warn" }, "이번 달 예산을 넘었어요") : null
    );
  } else {
    left = h(
      "section",
      { class: "card", "aria-label": "예산" },
      h("p", { class: "label" }, "예산"),
      h("p", null, "한 달 예산을 정하면 남은 돈과 하루에 쓸 수 있는 돈을 계산해 드려요."),
      h("button", { type: "button", class: "btn", onClick: () => openBudgetSheet(null, reload) }, "예산 정하기")
    );
  }

  let compare;
  if (current && last) {
    const sameDay = last.expenses.filter((e) => parts(e.spentAt).d <= today).reduce((s, e) => s + e.cents, 0);
    const diff = summary.totalCents - sameDay;
    compare = h(
      "section",
      { class: "card", "aria-label": "지난달과 비교" },
      h("p", { class: "label" }, "지난달 같은 날까지"),
      h("p", { class: "big" }, hkd(sameDay)),
      h("p", { class: diff > 0 ? "sub warn" : "sub" }, diff === 0 ? "지난달과 같아요" : diff > 0 ? `이번 달이 ${hkd(diff)} 더 씀` : `이번 달이 ${hkd(-diff)} 덜 씀`)
    );
  } else {
    compare = h("section", { class: "card", "aria-label": "기록" }, h("p", { class: "label" }, "기록"), h("p", { class: "big" }, `${summary.count}건`));
  }

  // ---- by day ----
  const byDay = new Map(summary.byDay.map((d) => [d.date, d.cents]));
  const n = daysIn(ym);
  let max = 0;
  let maxDay = null;
  for (const [date, cents] of byDay) {
    if (cents > max) {
      max = cents;
      maxDay = date;
    }
  }
  const bars = h("div", { class: "bars" });
  for (let d = 1; d <= n; d++) {
    const date = `${ym}-${String(d).padStart(2, "0")}`;
    const cents = byDay.get(date) ?? 0;
    const future = current && d > today;
    const el = h("span", { class: future ? "future" : current && d === today ? "today" : null, title: `${d}일 ${hkd(cents)}` });
    el.style.height = future ? "6px" : `${max ? Math.max(cents ? 4 : 2, Math.round((cents / max) * 170)) : 2}px`;
    bars.append(el);
  }
  const daily = h(
    "section",
    { class: "card grow", "aria-labelledby": "b-daily" },
    h("div", { class: "card-head" }, h("h2", { id: "b-daily" }, "날마다 쓴 돈"), maxDay ? h("span", { class: "aside" }, `가장 많이 쓴 날 · ${Number(maxDay.slice(8))}일 ${hkd(max)}`) : null),
    h("div", { role: "img", "aria-label": maxDay ? `날짜별 지출. 가장 많이 쓴 날은 ${Number(maxDay.slice(8))}일 ${hkd(max)}` : "아직 기록이 없어요" }, bars),
    h("div", { class: "axis" }, [1, 8, 15, 22, n].map((d) => h("span", null, `${d}일`)))
  );

  // ---- by category ----
  const total = summary.totalCents || 1;
  const cats = h(
    "section",
    { class: "card side", "aria-labelledby": "b-cat" },
    h("div", { class: "card-head" }, h("h2", { id: "b-cat" }, "분류별")),
    summary.byCategory.length === 0
      ? h("p", { class: "empty" }, "아직 기록이 없어요")
      : summary.byCategory.map((c) => {
          const line = bar(c.cents / total);
          line.firstChild.style.background = CATEGORY_COLOR[c.category] ?? "#C9D0DA";
          return h(
            "div",
            { class: "catline" },
            h("div", { class: "top" }, h("b", null, c.category), h("span", { class: "num" }, h("b", null, hkd(c.cents)), " ", h("span", { class: "sub" }, `${Math.round((c.cents / total) * 100)}%`))),
            line
          );
        })
  );

  // ---- the list ----
  const present = CATEGORIES.filter((c) => expenses.some((e) => e.category === c));
  if (filter !== "전체" && !present.includes(filter)) filter = "전체";
  const listBox = h("div");
  const chips = h(
    "div",
    { class: "chips", role: "group", "aria-label": "분류" },
    ["전체", ...present].map((c) =>
      h(
        "button",
        {
          type: "button",
          class: "chip",
          "aria-pressed": String(c === filter),
          onClick: (ev) => {
            filter = c;
            shown = PAGE;
            for (const b of chips.children) b.setAttribute("aria-pressed", String(b === ev.currentTarget));
            drawList();
          },
        },
        c
      )
    )
  );
  let shown = PAGE;
  const drawList = () => {
    const all = expenses.filter((e) => filter === "전체" || e.category === filter).sort((a, b) => b.spentAt - a.spentAt);
    const rows = all.slice(0, shown);
    if (rows.length === 0) {
      show(listBox, h("p", { class: "empty" }, expenses.length === 0 ? "이 달의 기록이 아직 없어요. ‘기록 추가’로 시작해 보세요." : "이 분류의 기록이 없어요."));
      return;
    }
    show(
      listBox,
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          null,
          h("thead", null, h("tr", null, ["날짜", "내용", "분류", "결제", "금액"].map((t) => h("th", { scope: "col" }, t)))),
          h(
            "tbody",
            null,
            rows.map((e) => {
              const open = () => openExpenseSheet(e, reload);
              const p = parts(e.spentAt);
              return h(
                "tr",
                { onClick: open },
                h("td", { class: "when" }, `${p.m}월 ${p.d}일 ${hhmm(e.spentAt)}`),
                h(
                  "td",
                  null,
                  h(
                    "button",
                    { type: "button", onClick: (ev) => (ev.stopPropagation(), open()) },
                    h("b", null, e.note || e.category),
                    SOURCE_LABEL[e.source] ? [" ", h("span", { class: "tag blue" }, SOURCE_LABEL[e.source])] : null
                  )
                ),
                h("td", { class: "sub" }, e.category),
                h("td", { class: "sub" }, e.method),
                h("td", { class: "amt" }, hkd(e.cents))
              );
            })
          )
        )
      ),
      all.length > rows.length
        ? h(
            "button",
            {
              type: "button",
              class: "btn",
              onClick: () => {
                shown += PAGE;
                drawList();
              },
            },
            `더 보기 (${all.length - rows.length}건 남음)`
          )
        : null
    );
  };
  drawList();
  const list = h(
    "section",
    { class: "card", "aria-labelledby": "b-list" },
    h("div", { class: "card-head" }, h("h2", { id: "b-list" }, "내역"), present.length > 1 ? chips : null),
    listBox
  );

  show(main, head, h("div", { class: "cards stats" }, spent, left, compare), h("div", { class: "row" }, daily, cats), list);
}

/** The sheet for adding (`expense` null) or changing one expense. Also used from the home screen. */
export function openExpenseSheet(expense, onSaved) {
  const now = Date.now();
  const when = expense ? expense.spentAt : now;
  const amount = h("input", { name: "amount", inputmode: "decimal", autocomplete: "off", required: true, placeholder: "예: 68", value: expense ? String(expense.cents / 100) : "" });
  const fields = h(
    "div",
    { class: "fields" },
    h("div", { style: { gridColumn: "1 / -1" } }, field("금액 (HK$)", amount)),
    field("분류", select("category", CATEGORIES, expense?.category ?? "식비")),
    field("결제", select("method", METHODS, expense?.method ?? "옥토퍼스")),
    h("div", { style: { gridColumn: "1 / -1" } }, field("내용", h("input", { name: "note", maxlength: 100, autocomplete: "off", placeholder: "예: 쌀국수", value: expense?.note ?? "" }))),
    field("날짜", h("input", { type: "date", name: "date", required: true, value: dayKey(when) })),
    field("시간", h("input", { type: "time", name: "time", required: true, value: hhmm(when) }))
  );
  const extra = expense
    ? [
        deleteButton("삭제", async () => {
          try {
            await api(`expenses/${expense.id}`, { method: "DELETE" });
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
    title: expense ? "지출 고치기" : "지출 기록",
    note: expense && expense.source !== "app" ? `${SOURCE_LABEL[expense.source] ?? "다른 곳에서"} 기록한 항목이에요.` : null,
    fields,
    extra,
    onSubmit: async (form) => {
      const f = new FormData(form);
      const body = {
        amount: String(f.get("amount")).trim(),
        category: f.get("category"),
        method: f.get("method"),
        note: String(f.get("note") ?? "").trim(),
        date: iso(String(f.get("date")), String(f.get("time"))),
      };
      if (!Number.isFinite(at(String(f.get("date")), String(f.get("time"))))) {
        toast("날짜와 시간을 확인해 주세요", { error: true });
        return false;
      }
      try {
        await api(expense ? `expenses/${expense.id}` : "expenses", { method: expense ? "PATCH" : "POST", body });
        toast(expense ? "고쳤어요" : `${hkd(Math.round(Number(body.amount.replace(/[^0-9.]/g, "")) * 100))} 기록했어요`);
        onSaved();
        return true;
      } catch (err) {
        toast(err.message, { error: true });
        return false;
      }
    },
  });
}

function openBudgetSheet(budgetCents, onSaved) {
  return sheet({
    title: "한 달 예산",
    note: "매달 같은 금액이 적용돼요.",
    fields: field("예산 (HK$)", h("input", { name: "amount", inputmode: "decimal", required: true, autocomplete: "off", placeholder: "예: 6000", value: budgetCents ? String(budgetCents / 100) : "" })),
    onSubmit: async (form) => {
      try {
        await api("budget", { method: "PUT", body: { amount: String(new FormData(form).get("amount")).trim() } });
        toast("예산을 정했어요");
        onSaved();
        return true;
      } catch (err) {
        toast(err.message, { error: true });
        return false;
      }
    },
  });
}
