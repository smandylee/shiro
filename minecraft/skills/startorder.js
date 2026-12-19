// What she does with a new life, in order, until she has stone tools and a furnace:
//
//   10 logs -> planks -> crafting table -> sticks -> wooden pickaxe
//           -> 14 stone -> stone pickaxe, stone axe, furnace
//
// Like the opening, none of this asks the planner. Each step looks at what she is
// already holding first, so a run that stopped halfway picks up where it left off
// instead of crafting a second pickaxe. The planner only gets her back if a step
// cannot be done (no trees, no stone in reach) or a reflex takes over.
//
// The 14 stone are not a round number: a stone pickaxe takes 3, a stone axe 3 and a
// furnace 8.
const { GROUPS } = require("./base.js");
const { WOOD_TARGET } = require("./opening.js");
const { TABLE_USE_RANGE } = require("./craft.js");

// Fewer logs than this cannot cover a table, sticks, a pickaxe and a second table
// further on, so the sequence stops and says so instead of limping on.
const MIN_WOOD_UNITS = 4;
// Planks and sticks come four at a time, so a handful of crafts is plenty for any item.
const MAX_CRAFTS = 6;
const STONE_ROUNDS = 4;
const STONE_STALLS = 2;
const STONE_BUDGET_MS = 6 * 60_000;

/**
 * What each thing is made of, in the order to make it. Sticks come before the planks
 * the pickaxe needs, because making them uses planks up. Planks have no entry: they
 * come straight from logs.
 */
const MADE_FROM = {
  stick: { planks: 2 },
  crafting_table: { planks: 4 },
  wooden_pickaxe: { stick: 2, planks: 3 },
  stone_pickaxe: { stick: 2, cobblestone: 3 },
  stone_axe: { stick: 2, cobblestone: 3 },
  furnace: { cobblestone: 8 },
};
const STONE_ITEMS = ["stone_pickaxe", "stone_axe", "furnace"];

const methods = {
  /**
   * What belongs to this life only. Dying starts a new one (see base.js), and the
   * list of things she has already made starts again with it.
   */
  life() {
    if (!this._life) this._life = { sequence: null, made: new Set() };
    return this._life;
  },

  /** How many of something she holds; "planks" counts every kind of plank. */
  have(name) {
    return (GROUPS[name] ?? [name]).reduce((n, item) => n + this.countItem(item), 0);
  },

  /** Holding it, or made it earlier in this life (a furnace that was put down is not in the bag). */
  holds(item) {
    return this.countItem(item) > 0 || this.life().made.has(item);
  },

  /** Logs, with every four planks counted as one more log. */
  woodUnits() {
    return this.woodCount() + Math.floor(this.have("planks") / 4);
  },

  tableBlock() {
    const id = this.mcData.blocksByName.crafting_table?.id;
    return id ? this.bot.findBlock({ matching: [id], maxDistance: 16 }) : null;
  },

  /**
   * Whether the sequence should run now: it starts from an empty bag, and once
   * started it keeps going until it finishes. A bot restarted with a full bag
   * never begins it.
   */
  needsStartOrder() {
    const { sequence } = this.life();
    if (sequence === "done") return false;
    return sequence === "active" || this.needsOpening();
  },

  /**
   * Makes `qty` of an item, making what it is made of first. Returns `{ ok, detail }`
   * and never throws; the detail says what was missing.
   */
  async ensure(item, qty) {
    for (let i = 0; i < MAX_CRAFTS && this.have(item) < qty; i += 1) {
      const stop = this.busy();
      if (stop) return { ok: false, detail: stop };

      for (const [need, count] of Object.entries(MADE_FROM[item] ?? {})) {
        if (need === "cobblestone") {
          if (this.have(need) < count) {
            return { ok: false, detail: `${item} 에 돌(cobblestone)이 ${count}개 필요한데 ${this.have(need)}개뿐이야` };
          }
          continue;
        }
        const made = await this.ensure(need, count);
        if (!made.ok) return made;
      }
      const result = await this.craft(item, 1);
      if (!result.ok) return result;
    }
    return this.have(item) >= qty
      ? { ok: true, detail: "" }
      : { ok: false, detail: `${item} 을 ${qty}개 못 만들었어 (${this.have(item)}개)` };
  },

  /** A table within reach of where she is, putting one down if there is none. */
  async ensureTable() {
    const near = this.tableBlock();
    if (near && near.position.distanceTo(this.bot.entity.position) <= TABLE_USE_RANGE) return { ok: true, detail: "" };
    // A table further off may not be reachable, and then craftingTable() puts down a
    // new one, which takes four planks. So have them before asking, not after.
    if (this.countItem("crafting_table") === 0) {
      const planks = await this.ensure("planks", 4);
      if (!planks.ok) return planks;
    }
    const table = await this.craftingTable();
    return table ? { ok: true, detail: "" } : { ok: false, detail: "작업대를 못 놓았어" };
  },

  /** Makes a tool (or the furnace) at a table and remembers it was made. */
  async makeAtTable(item) {
    const table = await this.ensureTable();
    if (!table.ok) return table;
    const made = await this.ensure(item, 1);
    if (made.ok) this.life().made.add(item);
    return made;
  },

  /** Mines plain stone (which drops cobblestone) until she holds `need`. */
  async gatherStone(need) {
    const deadline = Date.now() + STONE_BUDGET_MS;
    let stalls = 0;
    let lastProblem = null;
    for (let round = 0; round < STONE_ROUNDS && this.have("cobblestone") < need && Date.now() < deadline; round += 1) {
      const before = this.have("cobblestone");
      const result = await this.mine("plain_stone", need - before, undefined, () => this.have("cobblestone") >= need);
      if (!result.ok) lastProblem = result.detail;
      if (this.busy()) break;
      if (this.have("cobblestone") > before) {
        stalls = 0;
      } else {
        stalls += 1;
        if (stalls >= STONE_STALLS) break;
      }
    }
    const have = this.have("cobblestone");
    if (have >= need) return { ok: true, detail: "" };
    return { ok: false, detail: `돌을 ${need}개 모으려다 ${have}개만 모았어${lastProblem ? ` (${lastProblem})` : ""}` };
  },

  /**
   * Runs the whole sequence from wherever she is. `interrupted` is set when what
   * stopped it was a reflex, which is not a failure and is worth retrying at once.
   */
  async startOrder() {
    const blocked = this.busy();
    if (blocked) return { ok: false, interrupted: true, detail: blocked };

    this.life().sequence = "active";
    const stopped = (step, result) => ({
      ok: false,
      interrupted: Boolean(this.busy()),
      detail: `${step}: ${result.detail}`,
    });

    // 1. wood
    if (!this.holds("wooden_pickaxe") && !this.holds("stone_pickaxe") && this.woodUnits() < WOOD_TARGET) {
      const wood = await this.opening();
      if (this.woodUnits() < MIN_WOOD_UNITS) return stopped("나무 모으기", wood);
    }

    // 2. planks, table, sticks, wooden pickaxe
    if (!this.holds("wooden_pickaxe") && !this.holds("stone_pickaxe")) {
      const table = await this.ensureTable();
      if (!table.ok) return stopped("작업대", table);
      const pickaxe = await this.makeAtTable("wooden_pickaxe");
      if (!pickaxe.ok) return stopped("나무 곡괭이", pickaxe);
    }

    // 3. stone: only as much as the things not yet made will use
    const need = STONE_ITEMS.filter((item) => !this.holds(item)).reduce((n, item) => n + MADE_FROM[item].cobblestone, 0);
    if (need > this.have("cobblestone")) {
      const stone = await this.gatherStone(need);
      if (!stone.ok) return stopped("돌 캐기", stone);
    }

    // 4. stone pickaxe, stone axe, furnace
    for (const item of STONE_ITEMS) {
      if (this.holds(item)) continue;
      const made = await this.makeAtTable(item);
      if (!made.ok) return stopped(item, made);
    }

    this.life().sequence = "done";
    return { ok: true, detail: "나무 곡괭이, 돌 곡괭이, 돌 도끼, 화로까지 다 만들었어" };
  },
};

module.exports = { methods, MADE_FROM, STONE_ITEMS };
