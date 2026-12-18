// The first thing she does in a new life: get wood.
//
// Nothing asks the planner. With an empty bag the only sensible first move is to
// walk to the nearest trees and chop, and doing it in code means it costs no model
// call and goes the same way every time. Once she holds wood, the planner takes over.
//
// "A new life" is simply an inventory with no wood, planks or pickaxe in it, so
// the same rule covers the first spawn and every respawn after a death.
const { GROUPS } = require("./base.js");

// How many logs the opening gathers.
const WOOD_TARGET = 10;
// One mine() call can come back short (trees too far apart, a log she could not
// reach), so it is called again for what is still missing — a few times, not forever.
const MAX_ROUNDS = 4;
// Two rounds in a row that add nothing means the trees are not reachable from here.
const MAX_STALLS = 2;
const OPENING_BUDGET_MS = 6 * 60_000;

/** Anything in the bag that says she is not starting from nothing. */
const STARTER_ITEM = /_log$|_planks$|_pickaxe$|^crafting_table$|^stick$/;

const methods = {
  woodCount() {
    return GROUPS.wood.reduce((n, name) => n + this.countItem(name), 0);
  },

  /** True when the bag has no wood, planks, sticks, table or pickaxe. */
  needsOpening() {
    return !this.bot.inventory.items().some((i) => STARTER_ITEM.test(i.name));
  },

  /**
   * Chops the nearest trees until she holds WOOD_TARGET logs, or cannot get more.
   * `ok` means she got them all; fewer than that comes back not-ok with the number,
   * and the planner carries on from whatever she has.
   */
  async opening() {
    const blocked = this.busy();
    if (blocked) return { ok: false, detail: blocked };

    const deadline = Date.now() + OPENING_BUDGET_MS;
    let stalls = 0;
    let lastProblem = null;
    for (let round = 0; round < MAX_ROUNDS && this.woodCount() < WOOD_TARGET && Date.now() < deadline; round += 1) {
      const before = this.woodCount();
      const result = await this.mine("wood", WOOD_TARGET - before);
      if (!result.ok) lastProblem = result.detail;
      if (this.busy()) break;
      if (this.woodCount() > before) {
        stalls = 0;
      } else {
        stalls += 1;
        if (stalls >= MAX_STALLS) break;
      }
    }

    const have = this.woodCount();
    if (have >= WOOD_TARGET) return { ok: true, detail: `나무를 ${have}개 모았어` };
    const why = lastProblem ? ` (${lastProblem})` : "";
    return { ok: false, detail: `나무를 ${WOOD_TARGET}개 모으려다 ${have}개만 모았어${why}` };
  },
};

module.exports = { methods, WOOD_TARGET };
