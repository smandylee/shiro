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
const { Vec3 } = require("vec3");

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
  const waited = await bare().run({ skill: "wait", seconds: 1 });
  assert.equal(waited.ok, true);
  assert.match(waited.detail, /1초/);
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
  assert.equal(fitsInventoryGrid({ inShape: [[1], [1]] }), false, "sticks: 2 by 1 leaves the grid half empty and came out as a button");
  assert.equal(fitsInventoryGrid({ inShape: [[1, 1]] }), false, "1 by 2 is no better");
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

  // 10 the start sequence, against a small stand-in for the game's recipes
  const RECIPES = {
    oak_planks: { needs: { oak_log: 1 }, gives: 4 },
    stick: { needs: { oak_planks: 2 }, gives: 4 },
    wooden_pickaxe: { needs: { oak_planks: 3, stick: 2 }, table: true },
    stone_pickaxe: { needs: { cobblestone: 3, stick: 2 }, table: true },
    stone_axe: { needs: { cobblestone: 3, stick: 2 }, table: true },
    furnace: { needs: { cobblestone: 8 }, table: true },
  };
  const world = (start = {}, options = {}) => {
    const opts = { trees: true, stone: true, ...options };
    const inv = { ...start };
    const log = [];
    let table = false;
    const add = (name, n) => {
      inv[name] = (inv[name] ?? 0) + n;
      if (inv[name] <= 0) delete inv[name];
    };
    const s = bare({
      mcData: { blocksByName: { crafting_table: { id: 3 }, stone: { id: 2 } }, itemsByName: {} },
      bot: {
        inventory: { items: () => Object.entries(inv).map(([name, count]) => ({ name, count })) },
        entity: { position: new Vec3(0, 64, 0) },
        // A table right beside her: ensureTable only trusts one it can use from where she stands.
        findBlock: () => (table ? { position: new Vec3(1, 64, 0) } : null),
      },
      mine: async (what, count) => {
        log.push(`mine ${what} ${count}`);
        if (what === "wood" && opts.trees) add("oak_log", count);
        if (what === "plain_stone" && opts.stone) add("cobblestone", count);
        if (what === "plain_stone" && opts.reflexDuringStone) s.state.reflex = "도망";
        return { ok: true, detail: "stub" };
      },
      craft: async (name) => {
        const key = name === "planks" ? "oak_planks" : name;
        const recipe = RECIPES[key];
        log.push(`craft ${key}`);
        if (!recipe) return { ok: false, detail: `${name} 은 몰라` };
        if (recipe.table && !table) return { ok: false, detail: "작업대가 없어" };
        for (const [item, n] of Object.entries(recipe.needs)) {
          if ((inv[item] ?? 0) < n) return { ok: false, detail: `${item} 이 모자라` };
        }
        for (const [item, n] of Object.entries(recipe.needs)) add(item, -n);
        add(key, recipe.gives ?? 1);
        return { ok: true, detail: "" };
      },
      craftingTable: async () => {
        if (table) return { position: {} };
        if ((inv.oak_planks ?? 0) < 4) return null;
        add("oak_planks", -4);
        table = true;
        log.push("table");
        return { position: {} };
      },
    });
    return { s, inv, log, opts };
  };

  // the whole run from an empty bag
  let w = world();
  assert.equal(w.s.needsStartOrder(), true);
  r = await w.s.startOrder();
  assert.equal(r.ok, true, r.detail);
  for (const tool of ["wooden_pickaxe", "stone_pickaxe", "stone_axe", "furnace"]) assert.equal(w.inv[tool], 1, tool);
  assert.equal(w.inv.cobblestone, undefined, "all 14 stone used up: 3 + 3 + 8");
  assert.equal(w.inv.oak_log, 7, "three logs were enough for table, sticks and pickaxe; the rest is left");
  assert.deepEqual(w.log.filter((l) => l.startsWith("mine")), ["mine wood 10", "mine plain_stone 14"]);
  assert.equal(w.log.filter((l) => l === "table").length, 1, "one table, not one per tool");
  assert.ok(w.log.indexOf("table") < w.log.indexOf("craft stick") && w.log.indexOf("craft stick") < w.log.indexOf("craft wooden_pickaxe"));
  assert.ok(w.log.indexOf("craft wooden_pickaxe") < w.log.indexOf("mine plain_stone 14"), "the pickaxe comes before the stone");
  assert.equal(w.s.needsStartOrder(), false, "finished");

  // no stone in reach: stops there, keeps what it made, and the second run does not remake the pickaxe
  w = world({}, { stone: false });
  r = await w.s.startOrder();
  assert.equal(r.ok, false);
  assert.equal(r.interrupted, false);
  assert.match(r.detail, /돌 캐기: 돌을 14개 모으려다 0개만 모았어/);
  assert.equal(w.inv.wooden_pickaxe, 1);
  assert.equal(w.s.needsStartOrder(), true, "still to be done");
  w.opts.stone = true;
  r = await w.s.startOrder();
  assert.equal(r.ok, true, r.detail);
  assert.equal(w.log.filter((l) => l === "craft wooden_pickaxe").length, 1, "the pickaxe is made once");
  assert.equal(w.inv.furnace, 1);

  // no trees: stops at the first step
  w = world({}, { trees: false });
  r = await w.s.startOrder();
  assert.equal(r.ok, false);
  assert.match(r.detail, /^나무 모으기:/);
  assert.equal(w.log.some((l) => l.startsWith("craft")), false, "nothing is crafted from nothing");

  // a reflex taking over is an interruption, not a failure
  w = world();
  w.s.state.reflex = "도망";
  r = await w.s.startOrder();
  assert.equal(r.ok, false);
  assert.equal(r.interrupted, true);
  w = world({}, { reflexDuringStone: true, stone: false });
  r = await w.s.startOrder();
  assert.equal(r.ok, false);
  assert.equal(r.interrupted, true, "a reflex that fires while mining stone");

  // when it should and should not start
  assert.equal(world({ bread: 2 }).s.needsStartOrder(), true, "food alone is an empty start");
  assert.equal(world({ oak_planks: 3, bread: 1 }).s.needsStartOrder(), false, "a bot restarted with things in the bag does not start over");
  w = world({ oak_planks: 3 });
  w.s.life().sequence = "active";
  assert.equal(w.s.needsStartOrder(), true, "once started it carries on even though the bag is no longer empty");

  // what is already in the bag is not made again
  w = world({ wooden_pickaxe: 1, stone_pickaxe: 1, oak_log: 5, cobblestone: 8, stick: 2 });
  w.s.life().sequence = "active";
  r = await w.s.startOrder();
  assert.equal(r.ok, true, r.detail);
  assert.deepEqual(w.log.filter((l) => l.startsWith("mine")), ["mine plain_stone 3"], "only the 3 stone the axe still needs beyond the 8 held (furnace) — 11 total");
  assert.equal(w.inv.furnace, 1);
  assert.equal(w.inv.stone_axe, 1);
  console.log("10 start sequence: right order and counts, resumes without remaking, stops with a reason, reflexes are not failures");

  // 11 what to dig: a trunk is cut from the bottom up, once, however many of its logs were found
  {

    const world = new Map();
    const put = (x, y, z, name) => world.set(`${x},${y},${z}`, { name, position: new Vec3(x, y, z) });
    for (let y = 64; y <= 70; y += 1) put(0, y, 0, "birch_log"); // a tall trunk
    for (let y = 70; y <= 71; y += 1) put(5, y, 5, "birch_log"); // a trunk with only two logs
    put(8, 60, 8, "stone");
    const s = bare({ bot: { blockAt: (p) => world.get(`${p.x},${p.y},${p.z}`) ?? null } });
    const names = (targets) => targets.map((t) => `${t.position.x},${t.position.y},${t.position.z}`);

    // three of the found logs are on the same trunk, and none of them is its bottom
    const found = [new Vec3(0, 66, 0), new Vec3(0, 67, 0), new Vec3(0, 69, 0)];
    assert.deepEqual(names(s.planTargets(found)), ["0,64,0", "0,65,0", "0,66,0", "0,67,0"], "bottom first, four up, no repeats");

    // a short trunk gives what it has; a second trunk follows the first
    const two = names(s.planTargets([...found, new Vec3(5, 71, 5)]));
    assert.deepEqual(two.slice(4), ["5,70,5", "5,71,5"]);

    // something that is not a log is kept as found, and a place with no block is skipped
    assert.deepEqual(names(s.planTargets([new Vec3(8, 60, 8), new Vec3(9, 9, 9)])), ["8,60,8"]);
    assert.deepEqual(s.planTargets([]), []);
    console.log("11 planTargets: one trunk is cut bottom-up from one spot, each block once");
  }

  // 12 where a block can go: beside her, never in her own cell
  {

    const cells = new Map();
    const set = (x, y, z, name, boundingBox = "block") => cells.set(`${x},${y},${z}`, { name, boundingBox, position: new Vec3(x, y, z) });
    // flat floor at y=63, air above it; she stands at (0,64,0)
    for (let x = -3; x <= 3; x += 1) {
      for (let z = -3; z <= 3; z += 1) {
        set(x, 63, z, "grass_block");
        set(x, 64, z, "air", "empty");
      }
    }
    const s = bare({ bot: { blockAt: (p) => cells.get(`${p.x},${p.y},${p.z}`) ?? null } });
    const feet = new Vec3(0, 64, 0);

    let spots = s.placeSpots(feet);
    assert.equal(spots.length, 12);
    assert.ok(spots.every((sp) => !(sp.cell.x === 0 && sp.cell.z === 0)), "never her own cell");
    assert.deepEqual([spots[0].cell.x, spots[0].cell.z], [1, 0], "nearest side first");
    assert.equal(spots[0].under.name, "grass_block");

    set(1, 63, 0, "water", "empty"); // water under the first side is no footing
    set(-1, 64, 0, "oak_log", "block"); // something already in the second side
    spots = s.placeSpots(feet);
    assert.equal(spots.length, 10);
    assert.ok(!spots.some((sp) => sp.cell.x === 1 && sp.cell.z === 0));
    assert.ok(!spots.some((sp) => sp.cell.x === -1 && sp.cell.z === 0));

    // a cliff edge: nothing under any neighbour
    const edge = bare({ bot: { blockAt: (p) => (p.y === 64 ? { name: "air", boundingBox: "empty", position: p } : { name: "air", boundingBox: "empty", position: p }) } });
    assert.deepEqual(edge.placeSpots(feet), []);

    // with nothing to place, or nowhere to place it, the answer says so
    const empty = bare({ bot: { inventory: { items: () => [] }, entity: { position: new Vec3(0.4, 64, 0.4) }, blockAt: () => null } });
    assert.match((await empty.placeNearby("crafting_table")).detail, /가방에 없어/);
    const stuck = bare({ bot: { inventory: { items: () => [{ name: "crafting_table", count: 1 }] }, entity: { position: new Vec3(0.4, 64, 0.4) }, blockAt: () => null } });
    const r2 = await stuck.placeNearby("crafting_table");
    assert.equal(r2.ok, false);
    assert.match(r2.detail, /빈 자리가 주변에 없어/);
    console.log("12 placeSpots: beside her, on solid ground, never her own cell");
  }

  console.log("ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
