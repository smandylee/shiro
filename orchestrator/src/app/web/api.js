// Talking to Shiro's server (app/api.ts). Every request carries the app token; the pages themselves hold
// no data. The token is kept on this device only (localStorage) and is asked for once.

const KEY = "shiro-home-token";

export const token = {
  get() {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set(value) {
    try {
      localStorage.setItem(KEY, value);
    } catch {
      /* private mode: it works until the page closes */
    }
    memory = value;
  },
  clear() {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* nothing kept */
    }
    memory = null;
  },
};
let memory = null;

export class AuthError extends Error {}

/** api("today"), api("expenses", { method: "POST", body: {...} }) */
export async function api(path, { method = "GET", body } = {}) {
  const t = token.get() ?? memory;
  const headers = {};
  if (t) headers.Authorization = `Bearer ${t}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(`/api/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error("서버에 연결하지 못했어요. Tailscale이 켜져 있는지 확인해 주세요.");
  }
  if (res.status === 401) throw new AuthError("토큰이 맞지 않아요");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(MESSAGES[data.error] ?? data.error ?? `오류 (${res.status})`);
  return data;
}

// The server's error words, in the owner's.
const MESSAGES = {
  "the end must be after the start": "끝나는 시각이 시작보다 뒤여야 해요",
  "amount is not valid": "금액을 확인해 주세요",
  "summary, startIso and endIso are needed": "제목과 시간을 넣어 주세요",
  "something went wrong": "서버에서 문제가 생겼어요. 잠시 뒤 다시 해 주세요",
  "not found": "찾을 수 없어요 (이미 지워졌을 수 있어요)",
};
