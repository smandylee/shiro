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
  const rows = recipe.inShape.length;
  const cols = Math.max(...recipe.inShape.map((row) => row.length));
  if (rows > 2 || cols > 2) return false;
  return recipe.inShape.every((row) => row.length === cols && row.every((cell) => cell !== null));
}

const methods = {
  /** The nearest table, or one she puts down herself. Most recipes need one. */
  async craftingTable() {
    const id = this.mcData.blocksByName.crafting_table?.id;
    const existing = id ? this.bot.findBlock({ matching: [id], maxDistance: 16 }) : null;
    if (existing) {
      if (existing.position.distanceTo(this.bot.entity.position) > TABLE_USE_RANGE) {
        const { x, y, z } = existing.position;
        try {
          await this.withTimeout(this.bot.pathfinder.goto(new goals.GoalNear(x, y, z, 3)), MOVE_TIMEOUT_MS, "작업대로 이동");
        } catch (err) {
          this.bot.pathfinder.setGoal(null);
          this.log(`[기술] 작업대까지 못 갔어: ${err.message}`);
        }
      }
      return existing;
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

    const item = this.bot.inventory.items().find((i) => i.name === "crafting_table");
    if (!item) return null;

    // Place it, then look for where it actually landed — placing can succeed
    // against a face other than the one we aimed at.
    const ground = this.bot.blockAt(this.bot.entity.position.offset(0, -1, 0));
    if (!ground) return null;
    try {
      await this.bot.equip(item, "hand");
      await this.bot.placeBlock(ground, { x: 0, y: 1, z: 0 });
    } catch (err) {
      this.log(`[기술] 작업대 설치 실패: ${err.message}`);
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

      try {
        await this.withTimeout(this.bot.craft(recipes[0], count, using), SKILL_TIMEOUT_MS, "제작");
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

module.exports = { methods, fitsInventoryGrid };
