// Making things: a crafting table when one is needed, then the recipe.
const { goals } = require("mineflayer-pathfinder");
const { GROUPS, SKILL_TIMEOUT_MS } = require("./base.js");
const { MOVE_TIMEOUT_MS } = require("./move.js");

// Opening a crafting table needs her within a few blocks of it, and one that is
// merely "somewhere within 16" is usually too far for the server to let her use it.
const TABLE_USE_RANGE = 4;

/**
 * Whether a recipe is safe to make in the 2x2 grid in her own inventory.
 *
 * On 26.1 mineflayer misplaces items for shaped recipes that leave a slot in
 * that grid empty: asking for sticks (two planks, one above the other) put a
 * single plank in and the server happily turned it into a button. Recipes that
 * fill the grid completely — a crafting table — come out right, and shapeless
 * ones (logs into planks) never had the problem. Anything else goes to a table,
 * where the 3x3 window places correctly.
 */
function fitsInventoryGrid(recipe) {
  if (!recipe.inShape) return true;
  // Exactly 2x2, every cell used. A 2x1 recipe (sticks) leaves two cells empty, which is
  // the case that went wrong: it passed a check for "no holes" and came out as a button.
  const rows = recipe.inShape.length;
  const cols = Math.max(...recipe.inShape.map((row) => row.length));
  if (rows !== 2 || cols !== 2) return false;
  return recipe.inShape.every((row) => row.length === cols && row.every((cell) => cell !== null));
}

/** The four crafting cells of her own inventory window (slot 0 is the result). */
const CRAFT_GRID_SLOTS = [1, 2, 3, 4];

const methods = {
  /**
   * Empties the crafting cells of her own inventory. A craft that fails halfway leaves
   * an item sitting in them, and every craft after it then waits twenty seconds for a
   * result that never comes.
   */
  async clearCraftGrid() {
    for (const slot of CRAFT_GRID_SLOTS) {
      if (!this.bot.inventory.slots[slot]) continue;
      try {
        await this.bot.putAway(slot);
        this.log(`[기술] 제작칸 ${slot} 에 남은 걸 치웠어`);
      } catch (err) {
        this.log(`[기술] 제작칸 ${slot} 을 못 치웠어: ${err.message}`);
      }
    }
  },

  /** Waits until she holds at least `atLeast` of an item, up to a few seconds. */
  async waitForItem(name, atLeast, ms = 3000) {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      if (this.countItem(name) >= atLeast) return true;
      await new Promise((r) => setTimeout(r, 150));
    }
    return this.countItem(name) >= atLeast;
  },

  /** The nearest table, or one she puts down herself. Most recipes need one. */
  async craftingTable() {
    const id = this.mcData.blocksByName.crafting_table?.id;
    const existing = id ? this.bot.findBlock({ matching: [id], maxDistance: 16 }) : null;
    if (existing) {
      if (existing.position.distanceTo(this.bot.entity.position) <= TABLE_USE_RANGE) return existing;

      // A table in sight is not a table she can get to: it can be across a drop or a
      // wall. Check the route before spending a 45-second walk on it, and if there is
      // no way, put down her own beside her instead of giving up on crafting.
      const { x, y, z } = existing.position;
      const goal = new goals.GoalNear(x, y, z, 3);
      const route = this.checkPath(goal);
      // "partial" is a path that ends short of the goal. Fine for wandering toward a
      // tree; for a table it means walking the full timeout and arriving nowhere.
      if (route.ok && route.status === "success") {
        try {
          await this.withTimeout(this.bot.pathfinder.goto(goal), MOVE_TIMEOUT_MS, "작업대로 이동");
        } catch (err) {
          this.bot.pathfinder.setGoal(null);
          this.log(`[기술] 작업대까지 못 갔어: ${err.message}`);
        }
        if (existing.position.distanceTo(this.bot.entity.position) <= TABLE_USE_RANGE) return existing;
      } else {
        this.log(`[기술] 저 작업대까지 가는 길이 없어 (${route.status})`);
      }
      this.log("[기술] 그 작업대는 포기하고 여기에 새로 놓는다");
    }

    if (this.countItem("crafting_table") === 0) {
      // Crafted here directly, never through craft(). craft() looks for a table
      // when it can't make something, which would come straight back into this
      // function — and with an empty inventory that recurses until the stack
      // gives out. A table is a 2x2 recipe, so it never needed one anyway.
      const item = this.mcData.itemsByName.crafting_table;
      const recipes = item ? this.bot.recipesFor(item.id, null, 1, null).filter(fitsInventoryGrid) : [];
      if (!recipes.length) {
        this.log("[기술] 작업대를 만들 재료(판자 4개)가 없어");
        return null;
      }
      try {
        await this.withTimeout(this.bot.craft(recipes[0], 1, null), SKILL_TIMEOUT_MS, "작업대 제작");
      } catch (err) {
        this.log(`[기술] 작업대 제작 실패: ${err.message}`);
        return null;
      }
    }

    // Beside her, not under her: the cell at her feet is hers, and the server refuses it.
    const placed = await this.placeNearby("crafting_table");
    if (!placed.ok) {
      this.log(`[기술] 작업대 설치 실패: ${placed.detail}`);
      return null;
    }
    return id ? this.bot.findBlock({ matching: [id], maxDistance: 6 }) : null;
  },

  /**
   * Makes something. Recipes that need a table get one; recipes that are short
   * on materials say which ones rather than failing blankly.
   */
  async craft(name, count = 1) {
    const blocked = this.busy();
    if (blocked) return { ok: false, detail: blocked };

    // "planks" is a dozen different items depending on which tree she happened
    // to find. Asking for the group and letting her pick the one she has wood
    // for is the difference between a planner that works and one that has to
    // know she is standing in a birch forest.
    const candidates = (GROUPS[name] ?? [name]).filter((n) => this.mcData.itemsByName[n]);
    if (!candidates.length) return { ok: false, detail: `"${name}" 이라는 아이템이 없어` };

    await this.clearCraftGrid();

    // A table only gets fetched once, and never for the table itself.
    let table = null;
    let fetchedTable = false;
    const withTable = async () => {
      if (!fetchedTable) {
        fetchedTable = true;
        table = name === "crafting_table" ? null : await this.craftingTable();
      }
      return table;
    };

    for (const candidate of candidates) {
      const item = this.mcData.itemsByName[candidate];
      // Her own 2x2 first — no walking, no table — but only for shapes it can
      // actually hold (see fitsInventoryGrid).
      let recipes = this.bot.recipesFor(item.id, null, count, null).filter(fitsInventoryGrid);
      let using = null;
      if (!recipes.length) {
        using = await withTable();
        if (using) recipes = this.bot.recipesFor(item.id, null, count, using);
      }
      if (!recipes.length) continue;

      const before = this.countItem(candidate);
      this.log(`[기술] 제작 ${candidate}: ${using ? "작업대에서" : "가방 제작칸에서"}, 레시피 ${recipes.length}개 중 첫째 ${JSON.stringify(recipes[0].inShape ?? "모양 없음")}`);
      try {
        await this.withTimeout(this.bot.craft(recipes[0], count, using), SKILL_TIMEOUT_MS, "제작");
        // A craft that returns is not a craft that happened: the server can ignore the
        // clicks and the call still comes back without an error. What counts is the item
        // showing up in the bag, which can also take a moment after the window closes.
        if (!(await this.waitForItem(candidate, before + 1))) {
          return { ok: false, detail: `${candidate} 을 만들었다는데 가방에 안 생겼어 (${using ? "작업대에서" : "가방 제작칸에서"} 시도)` };
        }
        return { ok: true, detail: `${candidate} ${count}개 만들었어 (가진 것 ${this.countItem(candidate)}개)` };
      } catch (err) {
        return { ok: false, detail: `${candidate} 만들다 실패했어: ${err.message}` };
      }
    }

    return { ok: false, detail: this.whyNot(name, candidates, table) };
  },

  /**
   * Why a recipe didn't happen, in terms of what to go get. Reports the variant
   * she is closest to making, not an arbitrary one — "cherry planks" is useless
   * advice to someone holding birch logs.
   */
  whyNot(name, candidates, table) {
    let best = null;
    for (const candidate of candidates) {
      const item = this.mcData.itemsByName[candidate];
      for (const recipe of this.bot.recipesAll(item.id, null, table)) {
        const missing = recipe.delta
          .filter((d) => d.count < 0)
          .map((d) => {
            const need = -d.count;
            const itemName = this.mcData.items[d.id]?.name ?? String(d.id);
            return { itemName, short: need - this.countItem(itemName) };
          })
          .filter((m) => m.short > 0);
        if (!missing.length) continue;
        const shortfall = missing.reduce((n, m) => n + m.short, 0);
        if (!best || shortfall < best.shortfall) best = { candidate, missing, shortfall };
      }
    }
    if (!best) {
      const needsTable = !table && name !== "crafting_table";
      return needsTable
        ? `${name} 은 작업대가 있어야 하는데 작업대를 못 구했어`
        : `${name} 만드는 법을 모르겠어`;
    }
    const need = best.missing.map((m) => `${m.itemName} ${m.short}개`).join(", ");
    return `${best.candidate} 만들려면 ${need} 가 더 있어야 해`;
  },
};

module.exports = { methods, fitsInventoryGrid, TABLE_USE_RANGE };
