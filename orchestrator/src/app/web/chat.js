// 시로와 대화: the owner's one conversation with her, the same one as in Discord (DM and the narration
// room write to the same history), so what was said there shows here and she remembers both. Two tabs:
// 대화 (her usual replies) and 나레이션 (written like a story; narration lines are shown small and grey).
// Her answer streams in line by line; new messages (her own questions, Discord) appear by checking every
// few seconds while the room is open.

import { h, show, toast } from "/ui.js";
import { api, token, AuthError } from "/api.js";
import { dayKey, hhmm, longDate } from "/time.js";

const ROOM_KEY = "shiro-home-room";
const POLL_MS = 5000;

function savedRoom() {
  try {
    return localStorage.getItem(ROOM_KEY) === "narration" ? "narration" : "chat";
  } catch {
    return "chat";
  }
}

export async function render(main, { reload }) {
  let room = savedRoom();
  let lastId = 0;
  let lastDay = null;
  let lastFrom = null;
  let sending = false;
  // A touch screen: Enter makes a new line there, and the box is not focused for the keyboard to pop up.
  const coarse = window.matchMedia("(pointer: coarse)").matches;

  const log = h("div", { class: "chatlog", role: "log", "aria-live": "polite", "aria-label": "대화" });
  const input = h("textarea", { class: "composer-input", rows: 1, maxlength: 4000, placeholder: "시로에게 말하기…", "aria-label": "메시지" });
  const sendBtn = h("button", { type: "submit", class: "btn primary composer-send" }, "보내기");
  const composer = h("form", { class: "composer" }, input, sendBtn);
  const tabs = h(
    "div",
    { class: "tabs", role: "tablist", "aria-label": "대화방" },
    [
      ["chat", "대화"],
      ["narration", "나레이션"],
    ].map(([key, label]) =>
      h(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": String(room === key),
          onClick: (ev) => {
            room = key;
            try {
              localStorage.setItem(ROOM_KEY, key);
            } catch {
              /* remembered until the page closes */
            }
            for (const t of tabs.children) t.setAttribute("aria-selected", String(t === ev.currentTarget));
            input.placeholder = key === "narration" ? "장면이나 대사를 써 주세요…" : "시로에게 말하기…";
          },
        },
        label
      )
    )
  );
  const logout = h(
    "button",
    {
      type: "button",
      class: "btn ghost small",
      onClick: () => {
        token.clear();
        reload();
      },
    },
    "로그아웃"
  );
  const box = h("section", { class: "card chat", "aria-label": "시로와 대화" }, h("div", { class: "chat-head" }, h("img", { class: "chat-face", src: "/shiro-face.png", alt: "" }), h("b", null, "시로"), tabs, h("span", { class: "spacer" }), logout), log, composer);
  show(main, box);

  const nearBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 120;
  const toBottom = () => (log.scrollTop = log.scrollHeight);

  function dayMark(at) {
    const d = dayKey(at);
    if (d === lastDay) return null;
    lastDay = d;
    lastFrom = null;
    return h("p", { class: "daymark", "data-day": d }, longDate(at));
  }

  function lineEl(line) {
    return h("p", { class: line.narration ? "narr" : null }, line.text);
  }

  function bubble(item) {
    const mine = item.from === "owner";
    const groupStart = lastFrom !== item.from || item.first;
    lastFrom = item.from;
    const body = h("div", { class: mine ? "bubble owner" : item.narrated ? "bubble shiro narrated" : "bubble shiro" }, item.lines.map(lineEl));
    return h(
      "div",
      { class: mine ? "msg owner" : "msg shiro", "data-id": item.id },
      !mine ? (groupStart ? h("img", { class: "msg-face", src: "/shiro-face.png", alt: "" }) : h("span", { class: "msg-face" })) : null,
      h("div", { class: "msg-body" }, item.first ? h("p", { class: "msg-note" }, `시로가 먼저 말 걸었어 · ${hhmm(item.at)}`) : null, body, h("p", { class: "msg-time" }, hhmm(item.at)))
    );
  }

  function append(items) {
    const stick = nearBottom();
    for (const item of items) {
      const mark = dayMark(item.at);
      if (mark) log.append(mark);
      log.append(bubble(item));
    }
    if (stick) toBottom();
  }

  // ---- first load ----
  const page = await api("chat/history");
  lastId = page.lastId;
  if (page.items.length === 0) log.append(h("p", { class: "empty chat-empty" }, "아직 대화가 없어요. 먼저 말을 걸어 보세요."));
  append(page.items);
  // The room is put on the page once this returns (app.js): scroll and focus just after that.
  requestAnimationFrame(() => {
    toBottom();
    if (!coarse) input.focus();
  });

  async function fetchNew() {
    const next = await api(`chat/history?after=${lastId}`);
    log.querySelector(".chat-empty")?.remove();
    lastId = next.lastId;
    return next.items;
  }

  // Enter sends on a computer; on a phone it is a new line and the button sends. Never while a
  // Korean syllable is still being composed (that would cut it off or send it twice).
  input.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter" || ev.isComposing || ev.keyCode === 229) return;
    if (!coarse && !ev.shiftKey) {
      ev.preventDefault();
      composer.requestSubmit();
    }
  });
  const grow = () => {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  };
  input.addEventListener("input", grow);

  // ---- sending ----
  composer.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const text = input.value.trim();
    if (!text || sending) return;
    sending = true;
    sendBtn.disabled = true;
    input.value = "";
    grow();
    log.querySelector(".chat-empty")?.remove();

    const now = Date.now();
    const pending = h("div", { class: "pending" });
    const mark = dayMark(now);
    if (mark) pending.append(mark);
    pending.append(bubble({ id: 0, from: "owner", at: now, lines: text.split("\n").filter(Boolean).map((t) => ({ text: t, narration: false })) }));
    const reply = h("div", { class: room === "narration" ? "bubble shiro narrated" : "bubble shiro" });
    const typing = h("p", { class: "typing", "aria-label": "시로가 쓰는 중" }, h("i"), h("i"), h("i"));
    reply.append(typing);
    pending.append(h("div", { class: "msg shiro" }, h("img", { class: "msg-face", src: "/shiro-face.png", alt: "" }), h("div", { class: "msg-body" }, reply)));
    log.append(pending);
    toBottom();

    let failed = false;
    let got = 0;
    try {
      await stream(text, room === "narration", (event) => {
        if (event.type === "line") {
          const narration = event.text.startsWith("-# ");
          const stick = nearBottom();
          reply.insertBefore(h("p", { class: narration ? "narr" : null }, narration ? event.text.slice(3) : event.text), typing);
          got += 1;
          if (stick) toBottom();
        } else if (event.type === "error") {
          failed = true;
        }
      });
    } catch (err) {
      failed = true;
      if (err instanceof AuthError) return reload();
      toast(err.message, { error: true });
    } finally {
      typing.remove();
      sending = false;
      sendBtn.disabled = false;
    }
    if (failed && got === 0) reply.append(h("p", { class: "narr" }, "답을 받지 못했어요. 잠시 뒤 다시 보내 주세요."));

    // What was kept now has ids: show those instead. Nothing kept (a refusal, an error) leaves the lines as they are.
    try {
      const items = await fetchNew();
      if (items.some((i) => i.from === "shiro")) {
        pending.remove();
        resumeFromLog();
        append(items);
      }
    } catch {
      /* the next check picks it up */
    }
    if (!coarse) input.focus();
  });

  /** Picks up the day and the speaker of what is shown last, after something was taken out. */
  function resumeFromLog() {
    const marks = log.querySelectorAll(".daymark");
    lastDay = marks.length ? marks[marks.length - 1].dataset.day : null;
    const msgs = log.querySelectorAll(".msg[data-id]");
    const last = msgs[msgs.length - 1];
    lastFrom = last ? (last.classList.contains("owner") ? "owner" : "shiro") : null;
  }

  // ---- what arrives meanwhile (her questions, Discord) ----
  const timer = setInterval(async () => {
    if (!box.isConnected) return clearInterval(timer);
    if (document.visibilityState !== "visible" || sending) return;
    try {
      const items = await fetchNew();
      if (items.length) append(items);
    } catch {
      /* try again next time */
    }
  }, POLL_MS);
}

/** Sends one message; `onEvent` gets each event of her streamed answer. */
async function stream(text, narration, onEvent) {
  const t = token.get();
  let res;
  try {
    res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) },
      body: JSON.stringify({ text, narration }),
    });
  } catch {
    throw new Error("서버에 연결하지 못했어요. Tailscale이 켜져 있는지 확인해 주세요.");
  }
  if (res.status === 401) throw new AuthError("토큰이 맞지 않아요");
  if (!res.ok || !res.body) throw new Error(`보내지 못했어요 (${res.status})`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onEvent(JSON.parse(line));
    }
  }
  if (buf.trim()) onEvent(JSON.parse(buf.trim()));
}
