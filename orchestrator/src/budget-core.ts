// The budget (가계부) in Hong Kong dollars: amounts, categories, the month's sums. Pure, so it can be
// tested without a database. memory/budget.ts keeps the rows; the app (app/server.ts) and Shiro herself
// use the same functions, so what is entered in one place shows up in the other.

export const EXPENSE_CATEGORIES = ["식비", "교통", "생활", "쇼핑", "문화", "의료", "기타"] as const;
export const PAY_METHODS = ["옥토퍼스", "카드", "현금"] as const;
export const EXPENSE_SOURCES = ["app", "shiro", "shortcut"] as const;
export type ExpenseSource = (typeof EXPENSE_SOURCES)[number];

export type Expense = {
  id: number;
  /** Hong Kong cents, so HK$48.50 is 4850 and sums never drift. */
  cents: number;
  category: string;
  method: string;
  note: string;
  spentAt: number;
  source: ExpenseSource;
};

export const MAX_CENTS = 100_000_000; // HK$1,000,000 — more than that in one go is a typo

/** "48", "48.5", "HK$ 1,200", 48.5 → cents; null when it is not a sensible amount. */
export function parseAmount(input: string | number): number | null {
  const n = typeof input === "number" ? input : Number(input.replace(/hk\$|\$|hkd|달러|,|\s/gi, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  const cents = Math.round(n * 100);
  return cents >= 1 && cents <= MAX_CENTS ? cents : null;
}

/** 4800 → "HK$48", 4850 → "HK$48.50", 120000 → "HK$1,200" */
export function formatHkd(cents: number): string {
  const whole = Math.trunc(cents / 100);
  const rest = Math.abs(cents % 100);
  return `HK$${whole.toLocaleString("en-US")}${rest === 0 ? "" : `.${String(rest).padStart(2, "0")}`}`;
}

/** A category from the list; anything else is 기타 rather than an error. */
export function normalizeCategory(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  return (EXPENSE_CATEGORIES as readonly string[]).includes(s) ? s : "기타";
}

const METHOD_ALIASES: Record<string, string> = { octopus: "옥토퍼스", card: "카드", cash: "현금", 현금: "현금", 카드: "카드", 옥토퍼스: "옥토퍼스", 팔달통: "옥토퍼스" };

/** A payment method from the list (the English names too); anything else is 카드. */
export function normalizeMethod(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return METHOD_ALIASES[s] ?? "카드";
}

const OFFSET_MS = Number(process.env.SHIRO_TZ_OFFSET_MIN ?? 480) * 60_000; // Hong Kong: UTC+8, no summer time

/** "2026-12-16" for a moment, as the owner's calendar day. */
export function dayKey(ms: number): string {
  return new Date(ms + OFFSET_MS).toISOString().slice(0, 10);
}

/** "2026-12" for a moment. */
export function monthKey(ms: number): string {
  return dayKey(ms).slice(0, 7);
}

/** [from, to) of a month "YYYY-MM" in the owner's time, or null when it is not one. */
export function monthBounds(ym: string): { fromMs: number; toMs: number } | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(ym);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  return { fromMs: Date.UTC(y, mo - 1, 1) - OFFSET_MS, toMs: Date.UTC(y, mo, 1) - OFFSET_MS };
}

export type Summary = {
  totalCents: number;
  count: number;
  byCategory: { category: string; cents: number }[];
  byDay: { date: string; cents: number }[];
};

/** Totals for a list of expenses: per category (largest first) and per day (oldest first). */
export function summarize(expenses: Expense[]): Summary {
  const cat = new Map<string, number>();
  const day = new Map<string, number>();
  let total = 0;
  for (const e of expenses) {
    total += e.cents;
    cat.set(e.category, (cat.get(e.category) ?? 0) + e.cents);
    const d = dayKey(e.spentAt);
    day.set(d, (day.get(d) ?? 0) + e.cents);
  }
  return {
    totalCents: total,
    count: expenses.length,
    byCategory: [...cat].map(([category, cents]) => ({ category, cents })).sort((a, b) => b.cents - a.cents),
    byDay: [...day].map(([date, cents]) => ({ date, cents })).sort((a, b) => a.date.localeCompare(b.date)),
  };
}
