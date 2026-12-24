// Building the page. Everything that comes from data (event titles from Google, notes on expenses) is
// put in as text, never as HTML: a calendar title is somebody else's writing and must not run.

/** h("div", { class: "card", onClick }, "text", child, [more]) */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  setProps(el, props);
  append(el, children);
  return el;
}

function setProps(el, props) {
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") Object.assign(el.style, v); // CSSOM, which the content policy allows
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "value" && "value" in el) el.value = v;
    else if (k === "checked" && "checked" in el) el.checked = Boolean(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
}

const SVG = "http://www.w3.org/2000/svg";

// Stroke icons, drawn from these paths only (no outside markup).
const ICONS = {
  home: ["M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"],
  calendar: ["rect:3,5,18,16,2", "M3 10h18M8 3v4M16 3v4"],
  wallet: ["rect:3,6,18,14,2", "M3 10h18M16 15h2"],
  chat: ["M4 5h16v11H9l-5 4z"],
  check: ["M5 12.5l4.5 4.5L19 7"],
  left: ["M15 5l-7 7 7 7"],
  right: ["M9 5l7 7-7 7"],
  plus: ["M12 5v14M5 12h14"],
  clip: ["M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"],
  close: ["M6 6l12 12M18 6L6 18"],
  refresh: ["M20 11a8 8 0 0 0-14.9-4M4 13a8 8 0 0 0 14.9 4", "M20 4v7h-7M4 20v-7h7"],
};

export function icon(name, size = 20) {
  const svg = document.createElementNS(SVG, "svg");
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) {
    svg.setAttribute(k, String(v));
  }
  for (const d of ICONS[name] ?? []) {
    if (d.startsWith("rect:")) {
      const [x, y, w, hh, r] = d.slice(5).split(",");
      const rect = document.createElementNS(SVG, "rect");
      for (const [k, v] of Object.entries({ x, y, width: w, height: hh, rx: r })) rect.setAttribute(k, v);
      svg.append(rect);
    } else {
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", d);
      svg.append(path);
    }
  }
  return svg;
}

/** Replaces what `el` shows. */
export function show(el, ...children) {
  el.replaceChildren();
  append(el, children);
}

let toastTimer = 0;
export function toast(message, { error = false } = {}) {
  document.querySelector(".toast")?.remove();
  const el = h("div", { class: error ? "toast err" : "toast", role: error ? "alert" : "status" }, message);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), error ? 5000 : 2600);
}

/**
 * A sheet (dialog) with a form. `build(form)` returns its fields; `onSubmit(form)` returns true to close.
 * `extra` are buttons put on the left (delete, say). Resolves when it closes.
 */
export function sheet({ title, note, fields, submitLabel = "저장", onSubmit, extra = [] }) {
  return new Promise((resolve) => {
    const submit = h("button", { type: "submit", class: "btn primary" }, submitLabel);
    const form = h(
      "form",
      { method: "dialog" },
      h("h2", null, title),
      note ? h("p", { class: "note" }, note) : null,
      fields,
      h("div", { class: "sheet-actions" }, extra, h("span", { class: "spacer" }), h("button", { type: "button", class: "btn", onClick: () => dlg.close() }, "취소"), submit)
    );
    const dlg = h("dialog", { class: "sheet", "aria-label": title }, form);
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      submit.disabled = true;
      try {
        if (await onSubmit(form)) dlg.close();
      } finally {
        submit.disabled = false;
      }
    });
    dlg.addEventListener("close", () => {
      dlg.remove();
      resolve();
    });
    document.body.append(dlg);
    dlg.showModal();
    form.querySelector("input:not([type=hidden]), select")?.focus();
  });
}

/** A delete button that asks twice instead of a pop-up: the first press arms it. */
export function deleteButton(label, onConfirm) {
  let armed = false;
  const btn = h("button", { type: "button", class: "btn danger" }, label);
  btn.addEventListener("click", async () => {
    if (!armed) {
      armed = true;
      btn.classList.add("armed");
      btn.textContent = "한 번 더 누르면 삭제";
      setTimeout(() => {
        armed = false;
        btn.classList.remove("armed");
        btn.textContent = label;
      }, 4000);
      return;
    }
    btn.disabled = true;
    await onConfirm();
  });
  return btn;
}

export function field(label, input) {
  return h("label", { class: "field" }, h("span", null, label), input);
}

export function select(name, options, value) {
  return h("select", { name }, options.map((o) => h("option", { value: o, selected: o === value }, o)));
}

/** A bar showing `fraction` (0..1, more is shown as full and marked). */
export function bar(fraction) {
  const f = Math.max(0, fraction);
  const fill = h("span");
  fill.style.width = `${Math.min(1, f) * 100}%`;
  return h("div", { class: f > 1 ? "bar over" : "bar", role: "presentation" }, fill);
}
