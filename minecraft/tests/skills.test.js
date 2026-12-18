// The skill library's shape, without a game: every skill is still on the class, the table
// dispatches and cleans up what the planner sends, and a reflex makes skills stand down.
// A bot is not needed for any of this — the class is built bare, with stand-ins for the
// few fields these checks read.
//
//   cd minecraft && node tests/skills.test.js
const assert = require("node:assert/strict");
const { Skills, GROUPS } = require("../skills/index.js");
const { TABLE } = require("../skills/table.js");
const { fitsInventoryGrid } = require("../skills/craft.js");

/** A Skills with no bot behind it. `over` replaces whatever a check needs. */
function bare(over = {}) {
  const s = Object.create(Skills.prototype);
  s.log = () => {};
  s.state = { reflex: null };
  s.mcData = { blocksByName: { oak_log: { id: 1 }, stone: { id: 2 } }, itemsByName: {} };
  s.bot = { inventory: { items: () => [] } };
  return Object.assign(s, over);
}

// 1 everything that used to be on the class still is
{
  const expected = [
    "busy", "ids", "resolve", "withTimeout", "countItem", "totalItemCount", "inventorySummary", "status",
    "goTo", "descendIfStranded",
    "mine", "trunkBase", "inReach", "digOne", "pickUpNear", "equipBestTool",
    "craftingTable", "craft", "whyNot",
    "catalog", "run",
  ];
  const missing = expected.filter((name) => typeof Skills.prototype[name] !== "function");
  assert.deepEqual(missing, [], "methods that went missing in the split");
  assert.equal(GROUPS.wood.length, 9);
}
console.log("1 every skill method is on the class after the split");

// 2 the table
{
  const names = TABLE.map((e) => e.name);
  assert.deepEqual(names, ["mine", "craft", "equip", "goto", "wait"]);
  assert.equal(new Set(names).size, names.length, "no two rows share a name");
  for (const row of TABLE) {
    assert.ok(row.describe.length > 5, `${row.name} tells the planner what it does`);
    assert.equal(typeof row.run, "function");
  }
  const catalog = bare().catalog();
  assert.deepEqual(catalog.map((c) => c.name), names);
  assert.ok(catalog.every((c) => Object.keys(c).sort().join() === "describe,name"), "the planner is given names and descriptions only");
}
console.log("2 the table: five rows, each described, catalog hands out names and descriptions");

(async () => {
  // 3 dispatch passes arguments on, and tidies them
  const seen = [];
  const s = bare({
    mine: async (what, count) => (seen.push(["mine", what, count]), { ok: true, detail: "" }),
    craft: async (what, count) => (seen.push(["craft", what, count]), { ok: true, detail: "" }),
    equipBestTool: async (what) => (seen.push(["equip", what]), { ok: true, detail: "" }),
    goTo: async (x, y, z, range) => (seen.push(["goto", x, y, z, range]), { ok: true, detail: "" }),
  });

  await s.run({ skill: "mine", what: "wood", count: 3 });
  await s.run({ skill: "mine", what: "wood", count: 100 });
  await s.run({ skill: "mine", what: "wood", count: 0 });
  await s.run({ skill: "mine", what: "wood", count: 2.6 });
  await s.run({ skill: "mine", what: "wood" });
  await s.run({ skill: "mine", what: "wood", count: "many" });
  await s.run({ skill: "craft", what: 42, count: 1 });
  await s.run({ skill: "equip", what: "stone" });
  await s.run({ skill: "goto", x: "10", y: 64, z: -3 });
  assert.deepEqual(seen, [
    ["mine", "wood", 3],
    ["mine", "wood", 32],
    ["mine", "wood", 1],
    ["mine", "wood", 3],
    ["mine", "wood", 1],
    ["mine", "wood", 1],
    ["craft", "", 1],
    ["equip", "stone"],
    ["goto", 10, 64, -3, 2],
  ]);
  console.log("3 run: count is kept between 1 and 32, a missing or wrong what becomes empty, goto reads numbers");

  // 4 what the planner might send that she cannot do
  for (const step of [{ skill: "fly" }, {}, null, undefined, { skill: 7 }]) {
    const r = await s.run(step);
    assert.equal(r.ok, false);
    assert.match(r.detail, /할 줄 모르는/);
  }
  console.log("4 an unknown or malformed step is an answer, not a crash");

  // 5 wait is the one that does not touch the bot
  const t0 = Date.now();
  const w = await bare().run({ skill: "wait", seconds: 1 });
  assert.equal(w.ok, true);
  assert.match(w.detail, /1초/);
  assert.ok(Date.now() - t0 >= 900);
  console.log("5 wait waits");

  // 6 a reflex makes the skills that move or dig stand down, and says why
  const busy = bare({ state: { reflex: "도망" } });
  for (const step of [{ skill: "mine", what: "wood" }, { skill: "craft", what: "planks" }, { skill: "goto", x: 0, y: 64, z: 0 }]) {
    const r = await busy.run(step);
    assert.equal(r.ok, false, step.skill);
    assert.match(r.detail, /도망 중이라 못 해/, step.skill);
  }
  assert.equal(bare().busy(), null, "no reflex, not busy");
  console.log("6 with a reflex running, mine / craft / goto refuse and name the reflex");

  // 7 small helpers
  const items = [{ name: "oak_log", count: 3 }, { name: "oak_log", count: 2 }, { name: "stick", count: 4 }];
  const withBag = bare({ bot: { inventory: { items: () => items } } });
  assert.equal(withBag.countItem("oak_log"), 5);
  assert.equal(withBag.countItem("diamond"), 0);
  assert.equal(withBag.totalItemCount(), 9);
  assert.equal(withBag.inventorySummary(), "oak_log 5, stick 4");
  assert.equal(bare().inventorySummary(), "가방이 비었어");
  assert.deepEqual(withBag.resolve("wood"), GROUPS.wood);
  assert.deepEqual(withBag.resolve("stone_bricks"), ["stone_bricks"]);
  assert.deepEqual(withBag.ids(["oak_log", "nonsense", "stone"]), [1, 2]);
  await assert.rejects(withBag.withTimeout(new Promise(() => {}), 20, "시험"), /시험 이 0초 안에 안 끝났어/);
  console.log("7 item counts, group names and the timeout wrapper");

  // 8 the 2x2 rule for crafting
  assert.equal(fitsInventoryGrid({}), true, "shapeless");
  assert.equal(fitsInventoryGrid({ inShape: [[1, 1], [1, 1]] }), true, "a full 2x2");
  assert.equal(fitsInventoryGrid({ inShape: [[1, 1], [1, null]] }), false, "a 2x2 with a hole");
  assert.equal(fitsInventoryGrid({ inShape: [[1, 1, 1], [1, 1, 1]] }), false, "wider than 2");
  assert.equal(fitsInventoryGrid({ inShape: [[1], [1], [1]] }), false, "taller than 2");
  console.log("8 fitsInventoryGrid keeps its rule");

  // 9 the opening: wood first, in a new life
  const bagOf = (...names) => ({ inventory: { items: () => names.map((name) => ({ name, count: 1 })) } });
  assert.equal(bare({ bot: bagOf() }).needsOpening(), true, "an empty bag is a new life");
  assert.equal(bare({ bot: bagOf("bread", "cooked_beef") }).needsOpening(), true, "food alone is still starting from nothing");
  for (const starter of ["oak_log", "birch_planks", "stick", "crafting_table", "wooden_pickaxe", "stone_pickaxe"]) {
    assert.equal(bare({ bot: bagOf(starter) }).needsOpening(), false, starter);
  }
  assert.equal(bare({ bot: bagOf("oak_sapling") }).needsOpening(), true, "a sapling is not wood");

  // a bag that mine() fills: `gives` is how many logs each call manages to bring back
  const opened = (gives, over = {}) => {
    const bag = { oak_log: 0 };
    const calls = [];
    const s = bare({
      bot: { inventory: { items: () => (bag.oak_log ? [{ name: "oak_log", count: bag.oak_log }] : []) } },
      mine: async (what, count) => {
        calls.push([what, count]);
        bag.oak_log += Math.min(gives.shift() ?? 0, count);
        return { ok: bag.oak_log > 0, detail: "stub" };
      },
      ...over,
    });
    return { s, calls, bag };
  };

  let t = opened([10]);
  let r = await t.s.opening();
  assert.equal(r.ok, true);
  assert.match(r.detail, /10개/);
  assert.deepEqual(t.calls, [["wood", 10]], "one call is enough when it brings all ten");

  t = opened([4, 3, 3]);
  r = await t.s.opening();
  assert.equal(r.ok, true);
  assert.deepEqual(t.calls, [["wood", 10], ["wood", 6], ["wood", 3]], "each round asks for only what is still missing");

  t = opened([4, 0, 0, 5]);
  r = await t.s.opening();
  assert.equal(r.ok, false, "two rounds that add nothing end it");
  assert.match(r.detail, /4개만 모았어/);
  assert.equal(t.calls.length, 3);

  t = opened([0, 0, 0]);
  r = await t.s.opening();
  assert.equal(r.ok, false);
  assert.match(r.detail, /0개만 모았어/);
  assert.equal(t.calls.length, 2, "no trees at all: gives up after two tries rather than four");

  t = opened([1, 1, 1, 1, 1, 1]);
  r = await t.s.opening();
  assert.equal(t.calls.length, 4, "never more than four rounds");
  assert.equal(r.ok, false);

  const hunted = bare({ bot: bagOf(), state: { reflex: "도망" } });
  r = await hunted.opening();
  assert.equal(r.ok, false);
  assert.match(r.detail, /도망 중이라 못 해/, "a reflex outranks the opening");
  console.log("9 opening: starts from an empty bag, asks for what is missing, gives up on trees it cannot reach");

  console.log("ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
