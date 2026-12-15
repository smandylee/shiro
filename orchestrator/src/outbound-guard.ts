// A last look at what she sends to people who are not the owner, before it goes out: card numbers,
// national ID numbers and what looks like a key or token are taken out. The owner's own chat is not
// screened (it is theirs), and nothing here reads what comes in.
//
// This is a net, not a promise: it finds numbers and key shapes, not meaning. A health detail or a
// sum of money in plain words passes, which is why the tools that send things for the owner still
// ask first.

export type Kind = "card" | "idnum" | "secret";
export type Screened = { text: string; redacted: Kind[] };

function luhnOk(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

// 13-19 digits, as one run or in groups with spaces or dashes between.
const CARD = /(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])/g;
// 주민등록번호: YYMMDD-GXXXXXX, with a month and a day that exist.
const ID_NUMBER = /(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[- ]?[1-4]\d{6}(?!\d)/g;
const SECRETS: RegExp[] = [
  /AIza[0-9A-Za-z_-]{35}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\b[MNO][A-Za-z0-9_-]{23,25}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
];

/** The text with those taken out (replaced by a short note), and which kinds were found. */
export function screenOutgoing(text: string): Screened {
  const found = new Set<Kind>();
  let out = text;

  out = out.replace(ID_NUMBER, () => {
    found.add("idnum");
    return "[주민번호 가림]";
  });
  out = out.replace(CARD, (m) => {
    const digits = m.replace(/[ -]/g, "");
    if (digits.length < 13 || digits.length > 19 || !luhnOk(digits)) return m;
    found.add("card");
    return "[카드번호 가림]";
  });
  for (const re of SECRETS) {
    out = out.replace(re, () => {
      found.add("secret");
      return "[키·토큰 가림]";
    });
  }
  return { text: out, redacted: [...found] };
}

const KIND_NAMES: Record<Kind, string> = { card: "카드번호", idnum: "주민번호", secret: "키·토큰" };

/** "카드번호·주민번호", for a note to the model or the log. */
export function describeRedacted(kinds: Kind[]): string {
  return kinds.map((k) => KIND_NAMES[k]).join("·");
}
