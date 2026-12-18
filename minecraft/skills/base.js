// The things she knows how to do.
//
// Each skill is one plain-language verb — go there, mine that, make this — and
// each one answers the same way: `{ ok, detail }`. Nothing here throws at the
// caller. The planner is a language model reading the result and deciding what
// to try next, so "there is no oak within 64 blocks" has to come back as an
// answer it can reason about, not as a stack trace.
//
// Every skill yields to the reflexes. If she is running from a creeper, this
// layer stops asking her to walk somewhere.
//
// The skills live in several files (move, mine, craft, ...) that each add their
// methods to this class; index.js puts them together. This file holds what they
// all share: the class itself, the helpers, and the item groups.
const { Movements } = require("mineflayer-pathfinder");

const SKILL_TIMEOUT_MS = 90_000;

/** Wood by any other name. The planner says "나무", not "birch_log". */
const GROUPS = {
  wood: ["oak_log", "birch_log", "spruce_log", "jungle_log", "acacia_log", "dark_oak_log", "mangrove_log", "cherry_log", "pale_oak_log"],
  planks: ["oak_planks", "birch_planks", "spruce_planks", "jungle_planks", "acacia_planks", "dark_oak_planks", "mangrove_planks", "cherry_planks", "pale_oak_planks"],
  stone: ["stone", "cobblestone", "deepslate", "cobbled_deepslate", "andesite", "diorite", "granite"],
  // Only the block that drops cobblestone. "stone" above also takes andesite and granite, which
  // are no use for tools or a furnace, so the start sequence asks for this one.
  plain_stone: ["stone"],
  coal: ["coal_ore", "deepslate_coal_ore"],
  iron: ["iron_ore", "deepslate_iron_ore"],
  dirt: ["dirt", "grass_block", "coarse_dirt", "rooted_dirt"],
  sand: ["sand", "red_sand"],
};

class Skills {
  constructor(bot, { log, state }) {
    this.bot = bot;
    this.log = log;
    // The reflex layer's state. Read, never written.
    this.state = state;
    this.mcData = require("minecraft-data")(bot.version);
    this.movements = new Movements(bot, this.mcData);
    // Pillaring up. Without it she cannot reach anything on a ledge above her,
    // and standing in a dip with the trees five blocks up is not a rare
    // accident — it is most of this terrain.
    this.movements.allow1by1towers = true;
    bot.pathfinder.setMovements(this.movements);
    // Dying starts a new life: what she had made this life (startorder.js) is gone with it.
    bot.on("death", () => {
      this._life = null;
    });
  }

  /** Reflexes outrank skills; this is how a skill notices and stops. */
  busy() {
    return this.state.reflex ? `지금 ${this.state.reflex} 중이라 못 해` : null;
  }

  ids(names) {
    return names.map((n) => this.mcData.blocksByName[n]).filter(Boolean).map((b) => b.id);
  }

  /** "wood" → every log; "oak_log" → just that. */
  resolve(name) {
    return GROUPS[name] ?? [name];
  }

  async withTimeout(promise, ms, what) {
    let timer;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`${what} 이 ${Math.round(ms / 1000)}초 안에 안 끝났어`)), ms);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  countItem(name) {
    return this.bot.inventory.items().filter((i) => i.name === name).reduce((n, i) => n + i.count, 0);
  }

  totalItemCount() {
    return this.bot.inventory.items().reduce((n, i) => n + i.count, 0);
  }

  inventorySummary() {
    const items = this.bot.inventory.items();
    if (!items.length) return "가방이 비었어";
    const counts = new Map();
    for (const i of items) counts.set(i.name, (counts.get(i.name) ?? 0) + i.count);
    return [...counts].map(([n, c]) => `${n} ${c}`).join(", ");
  }

  status() {
    const p = this.bot.entity.position;
    return [
      `위치 ${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)}`,
      `체력 ${this.bot.health ?? "?"} · 배고픔 ${this.bot.food ?? "?"}`,
      this.bot.time.isDay ? "낮" : "밤",
      this.state.reflex ? `지금 ${this.state.reflex} 중` : "가만히 있음",
      `가방: ${this.inventorySummary()}`,
    ].join(" · ");
  }
}

module.exports = { Skills, GROUPS, SKILL_TIMEOUT_MS };
