// Shiro Home: the shell. Sign-in with the app token, the menu (a side bar on a computer, tabs at the
// bottom of a phone), the clock, and which screen is shown (#/today, #/calendar/2026-12-20, ...).

import { h, icon, show, toast } from "/ui.js";
import { api, token, AuthError } from "/api.js";
import { clockText, parts, WEEKDAYS } from "/time.js";

const SCREENS = {
  today: () => import("/today.js"),
  calendar: () => import("/calendar.js"),
  budget: () => import("/budget.js"),
  chat: () => import("/chat.js"),
};

// [route, long label (side bar), short label (tabs), icon]. The phone tabs put Shiro in the middle.
const NAV = [
  ["today", "오늘", "오늘", "home"],
  ["calendar", "캘린더", "캘린더", "calendar"],
  ["chat", "시로와 대화", "시로", "face"],
  ["budget", "가계부", "가계부", "wallet"],
];

const root = document.getElementById("app");
let main = null;
let nav = null;
let clock = null;
let loadedAt = 0;
let renderSeq = 0;

function route() {
  const [name, arg] = location.hash.replace(/^#\/?/, "").split("/");
  return SCREENS[name] ? { name, arg } : { name: "today", arg: undefined };
}

/** Moves to a screen; `replace` changes the address without loading the screen again. */
export function go(hash, { replace = false } = {}) {
  if (replace) history.replaceState(null, "", hash);
  else location.hash = hash;
}

function nowText() {
  const now = Date.now();
  const p = parts(now);
  return `${p.m}월 ${p.d}일 (${WEEKDAYS[p.wd]}) · ${clockText(now)}`;
}

function buildShell() {
  clock = h("span", { class: "clock" }, nowText());
  nav = h(
    "nav",
    { class: "nav", "aria-label": "메뉴" },
    NAV.map(([name, long, short, ic]) =>
      h(
        "a",
        { href: `#/${name}`, "data-route": name, class: name === "chat" ? "chat" : null },
        ic === "face" ? h("img", { class: "face", src: "/shiro-face.png", alt: "" }) : icon(ic, 22),
        h("span", { class: "label-long" }, long),
        h("span", { class: "label-short" }, short)
      )
    )
  );
  main = h("main", { class: "main", id: "main" });
  show(
    root,
    h("header", { class: "topbar" }, h("a", { class: "brand", href: "#/today" }, h("img", { src: "/shiro-face.png", alt: "" }), "시로 홈"), clock),
    h("div", { class: "layout" }, nav, main)
  );
  setInterval(() => (clock.textContent = nowText()), 30_000);
}

async function render() {
  if (!token.get()) return showLogin();
  if (!main) buildShell();
  const { name, arg } = route();
  for (const a of nav.querySelectorAll("a")) {
    if (a.dataset.route === name) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  // Each screen draws into its own box, which is shown only if it is still the screen asked for:
  // otherwise a slow screen finishing late would paint over the one switched to meanwhile.
  const mine = ++renderSeq;
  const view = h("div", { class: "view" });
  show(main, h("p", { class: "loading" }, "불러오는 중…"));
  try {
    const screen = await SCREENS[name]();
    await screen.render(view, { arg, go, reload: render });
    if (mine !== renderSeq) return;
    show(main, view);
    loadedAt = Date.now();
    window.scrollTo(0, 0);
  } catch (err) {
    if (mine !== renderSeq) return;
    if (err instanceof AuthError) {
      token.clear();
      return showLogin("토큰이 바뀌었거나 맞지 않아요. 다시 넣어 주세요.");
    }
    console.error(err);
    show(
      main,
      h("div", { class: "card" }, h("p", { class: "notice" }, err instanceof Error ? err.message : "불러오지 못했어요"), h("button", { class: "btn", type: "button", onClick: render }, icon("refresh"), "다시 시도"))
    );
  }
}

function showLogin(message) {
  main = null;
  const input = h("input", { type: "password", name: "token", autocomplete: "off", autocapitalize: "off", spellcheck: "false", required: true, minlength: 16 });
  const status = h("p", { class: "sub", role: "status" }, message ?? "");
  const form = h(
    "form",
    { class: "card" },
    h("div", { class: "who" }, h("img", { src: "/shiro-face.png", alt: "" }), h("div", null, h("h1", null, "시로 홈"), h("p", { class: "sub" }, "주인님 전용"))),
    h("p", null, "서버에 정해 둔 앱 토큰을 넣어 주세요. 이 기기에만 저장돼요."),
    h("label", { class: "field" }, h("span", null, "앱 토큰"), input),
    status,
    h("button", { type: "submit", class: "btn primary" }, "들어가기")
  );
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    token.set(input.value.trim());
    try {
      await api("health");
      render();
    } catch (err) {
      token.clear();
      status.textContent = err instanceof AuthError ? "토큰이 맞지 않아요." : err.message;
      status.classList.add("warn");
    }
  });
  show(root, h("div", { class: "login" }, form));
  input.focus();
}

window.addEventListener("hashchange", render);
// Back on the phone after a while: show what is current, not what was there an hour ago.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && main && Date.now() - loadedAt > 60_000) render();
});
window.addEventListener("unhandledrejection", (ev) => {
  if (ev.reason instanceof AuthError) return;
  toast(ev.reason instanceof Error ? ev.reason.message : "문제가 생겼어요", { error: true });
});

render();
