import { db } from "./db.js";
import { getSetting, setSetting } from "./settings.js";
import {
  MAX_CENTS,
  normalizeCategory,
  normalizeMethod,
  type Expense,
  type ExpenseSource,
} from "../budget-core.js";

// The budget's rows. One table in Shiro's own database, so the app and Shiro read and write the very
// same ones. Amounts are Hong Kong cents (budget-core.ts).

db.exec(`
  CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cents INTEGER NOT NULL,
    category TEXT NOT NULL,
    method TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    spent_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    source TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_expenses_spent_at ON expenses (spent_at);
`);

type Row = { id: number; cents: number; category: string; method: string; note: string; spent_at: number; source: string };

const toExpense = (r: Row): Expense => ({
  id: r.id,
  cents: r.cents,
  category: r.category,
  method: r.method,
  note: r.note,
  spentAt: r.spent_at,
  source: r.source as ExpenseSource,
});

const insertStmt = db.prepare(
  "INSERT INTO expenses (cents, category, method, note, spent_at, created_at, source) VALUES (?, ?, ?, ?, ?, ?, ?)"
);
const getStmt = db.prepare("SELECT * FROM expenses WHERE id = ?");
const rangeStmt = db.prepare("SELECT * FROM expenses WHERE spent_at >= ? AND spent_at < ? ORDER BY spent_at DESC, id DESC");
const deleteStmt = db.prepare("DELETE FROM expenses WHERE id = ?");
const updateStmt = db.prepare("UPDATE expenses SET cents = ?, category = ?, method = ?, note = ?, spent_at = ? WHERE id = ?");

export type NewExpense = {
  cents: number;
  category?: unknown;
  method?: unknown;
  note?: string;
  spentAt?: number;
  source: ExpenseSource;
};

/** Adds one. Throws when the amount is not a sensible number of cents. */
export function addExpense(e: NewExpense): Expense {
  if (!Number.isInteger(e.cents) || e.cents < 1 || e.cents > MAX_CENTS) throw new Error("amount out of range");
  const now = Date.now();
  const spentAt = e.spentAt !== undefined && Number.isFinite(e.spentAt) ? e.spentAt : now;
  const info = insertStmt.run(e.cents, normalizeCategory(e.category), normalizeMethod(e.method), (e.note ?? "").trim().slice(0, 200), spentAt, now, e.source);
  return toExpense(getStmt.get(Number(info.lastInsertRowid)) as Row);
}

export function getExpense(id: number): Expense | undefined {
  const r = getStmt.get(id) as Row | undefined;
  return r ? toExpense(r) : undefined;
}

/** Newest first, from `fromMs` up to (not including) `toMs`. */
export function listExpenses(fromMs: number, toMs: number): Expense[] {
  return (rangeStmt.all(fromMs, toMs) as Row[]).map(toExpense);
}

export function updateExpense(id: number, patch: Partial<Pick<NewExpense, "cents" | "category" | "method" | "note" | "spentAt">>): Expense | undefined {
  const cur = getExpense(id);
  if (!cur) return undefined;
  const cents = patch.cents ?? cur.cents;
  if (!Number.isInteger(cents) || cents < 1 || cents > MAX_CENTS) throw new Error("amount out of range");
  updateStmt.run(
    cents,
    patch.category !== undefined ? normalizeCategory(patch.category) : cur.category,
    patch.method !== undefined ? normalizeMethod(patch.method) : cur.method,
    patch.note !== undefined ? patch.note.trim().slice(0, 200) : cur.note,
    patch.spentAt ?? cur.spentAt,
    id
  );
  return getExpense(id);
}

export function removeExpense(id: number): boolean {
  return deleteStmt.run(id).changes > 0;
}

/** The month's budget in cents, or null when none is set. */
export function getMonthlyBudget(): number | null {
  const v = Number(getSetting("budget:monthlyCents"));
  return Number.isFinite(v) && v > 0 ? v : null;
}

export function setMonthlyBudget(cents: number): void {
  if (!Number.isInteger(cents) || cents < 1 || cents > MAX_CENTS) throw new Error("amount out of range");
  setSetting("budget:monthlyCents", String(cents));
}
