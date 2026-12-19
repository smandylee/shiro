// Digging things up, and holding the right tool to do it.
const { goals } = require("mineflayer-pathfinder");
const { MOVE_TIMEOUT_MS } = require("./move.js");

const DEFAULT_SEARCH = 64;
// One awkward block shouldn't eat the whole job, and the whole job shouldn't
// leave the planner waiting minutes for one verb.
const MINE_BUDGET_MS = 120_000;
// A little under the server's block-interaction limit, measured from her eyes.
const REACH = 4.0;
const DIG_TIMEOUT_MS = 20_000;
// Long enough for the drop to fall and be walked over, short enough that she
// isn't standing in a clearing admiring it.
const PICKUP_MS = 6000;
// How many logs up a trunk are cut from one spot: about as high as she can reach.
const TRUNK_CUT = 4;
const PICKUP_WALK_MS = 8000;

const methods = {
  /**
   * Digs up `count` of something. Looks first and says when there are none,
   * because "I mined 0 oak" and "there is no oak here" mean different things
   * to whatever is planning the next step.
   *
   * `enough` is an optional "is the bag already full of what we came for?" check,
   * asked before each block. Counting blocks broken is not counting items held: a
   * drop she failed to reach is not counted, but she may well pick it up on the way
   * to the next one, and without this she kept digging with 18 of the 14 she needed.
   */
  async mine(name, count = 1, maxDistance = DEFAULT_SEARCH, enough = null) {
    const blocked = this.busy();
    if (blocked) return { ok: false, detail: blocked };

    const names = this.resolve(name);
    const ids = this.ids(names);
    if (!ids.length) return { ok: false, detail: `"${name}" 이 뭔지 모르겠어` };

    // For logs, ask for more places than blocks wanted: several of the nearest logs are
    // usually the same trunk, and each trunk only gives a few from one spot.
    const wantsLogs = names.some((n) => /_log$|_stem$/.test(n));
    const positions = this.bot.findBlocks({ matching: ids, maxDistance, count: wantsLogs ? Math.max(count * 4, 16) : count });
    if (!positions.length) {
      return { ok: false, detail: `${maxDistance}칸 안에 ${name} 이 없어` };
    }

    const targets = this.planTargets(positions);
    if (!targets.length) return { ok: false, detail: `${name} 을 찾았는데 블록 정보가 없어` };
    let got = 0;
    let lastProblem = null;
    // A whole-job budget as well as a per-block one: three blocks that each
    // take their full timeout is four minutes of the planner waiting on one verb.
    const deadline = Date.now() + MINE_BUDGET_MS;
    for (const target of targets) {
      if (got >= count) break;
      if (enough && enough()) {
        this.log("[기술] 가방에 이미 충분해서 그만 캔다");
        break;
      }
      const stop = this.busy();
      if (stop) {
        this.log(`[기술] 캐기 중단 — ${stop}`);
        break;
      }
      if (Date.now() > deadline) {
        this.log("[기술] 캐기 전체 시간 초과");
        break;
      }
      const dist = target.position.distanceTo(this.bot.entity.position).toFixed(1);
      this.log(`[기술] ${target.name} 캐는 중 (${dist}칸)`);
      try {
        if (await this.digOne(target)) got += 1;
      } catch (err) {
        // Kept, because it is the answer the planner needs: "couldn't mine it"
        // and "it is six blocks above me and I have nothing to climb with" call
        // for completely different next moves.
        const rise = Math.round(target.position.y - this.bot.entity.position.y);
        lastProblem =
          rise >= 2
            ? `${target.name} 이 ${rise}칸 위에 있는데 올라갈 수가 없어 (쌓을 블록이 없거나 길이 막혔어)`
            : `${target.name} 까지 못 갔어: ${err.message}`;
        this.log(`[기술] ${lastProblem}`);
        this.bot.pathfinder.setGoal(null);
      }
    }

    // Whatever happened, do not leave her standing in a treetop.
    await this.descendIfStranded();

    if (got === 0) {
      const sample = this.mcData.blocksByName[targets[0].name];
      const needsTool =
        sample?.harvestTools && !this.bot.inventory.items().some((i) => sample.harvestTools[i.type]);
      return {
        ok: false,
        detail: needsTool
          ? `${name} 은 맞는 도구가 없어서 못 캐. 도구부터 만들어야 해`
          : lastProblem ?? `${name} 을 ${targets.length}개 찾았는데 하나도 못 캤어`,
      };
    }
    return { ok: true, detail: `${name} ${got}개 캤어${got < count ? ` (${count}개 하려다 ${got}개)` : ""}` };
  },

  /**
   * What to dig, from the places a search found, nearest first.
   *
   * A log is swapped for the bottom of its own trunk and the few logs above it, because
   * the whole column can be cut from one spot (the nearest log is usually partway up a
   * tree where there is nowhere to stand). Logs do not fall when the one under them is
   * cut, so the base alone is one log per tree. Every block appears once, however many
   * of the found places belong to the same trunk. Anything that is not a log is kept as it is.
   */
  planTargets(positions) {
    const seen = new Set();
    const targets = [];
    const add = (block) => {
      const key = `${block.position.x},${block.position.y},${block.position.z}`;
      if (seen.has(key)) return;
      seen.add(key);
      targets.push(block);
    };
    for (const position of positions) {
      const block = this.bot.blockAt(position);
      if (!block) continue;
      if (!/_log$|_stem$/.test(block.name)) {
        add(block);
        continue;
      }
      const base = this.trunkBase(block);
      add(base);
      for (let up = 1; up < TRUNK_CUT; up += 1) {
        const above = this.bot.blockAt(base.position.offset(0, up, 0));
        if (!above || above.name !== base.name) break;
        add(above);
      }
    }
    return targets;
  },

  /**
   * The bottom of a trunk, given any block of it.
   *
   * The nearest log is usually partway up a tree, and there is nowhere to stand
   * next to it — the whole column is wrapped in leaves, so pathfinding spends
   * its timeout looking for a foothold that does not exist. The base of the
   * trunk has ground beside it, and felling from the bottom drops the rest.
   */
  trunkBase(block) {
    if (!/_log$|_stem$/.test(block.name)) return block;
    let base = block;
    for (let drop = 1; drop < 16; drop += 1) {
      const below = this.bot.blockAt(block.position.offset(0, -drop, 0));
      if (!below || below.name !== block.name) break;
      base = below;
    }
    return base;
  },

  /** Roughly how far she can reach; further than this and she has to walk. */
  inReach(position) {
    return position.distanceTo(this.bot.entity.position.offset(0, 1.6, 0)) <= REACH;
  },

  /**
   * Walk to a block, break it, and pick up what falls.
   *
   * This is mineflayer-collectblock's job, and on 26.1 it does not do it: a log
   * two blocks away times out, and when it does return "collected" the item is
   * still lying on the ground. The three steps underneath it — path, dig, walk
   * over the drop — each work fine, so they are used directly.
   */
  async digOne(target) {
    const { x, y, z } = target.position;

    // Walking is for blocks she cannot already touch. A tree trunk three steps
    // away is in reach, and asking pathfinder to stand next to it fails — the
    // spots around it are full of leaves, so there is nowhere to stand and it
    // spends its whole timeout looking.
    if (!this.inReach(target.position)) {
      const route = this.checkPath(new goals.GoalGetToBlock(x, y, z));
      this.log(`[기술] 길 확인: ${route.status} (${route.steps}걸음)`);
      if (!route.ok) throw new Error("거기까지 가는 길이 없어");
      try {
        // GoalGetToBlock, not GoalNear: "stand somewhere you can touch this"
        // rather than "stand within N of this point". A block inside a tree or
        // a hillside has no standing room at its own coordinates, and GoalNear
        // spends its whole timeout looking for some.
        await this.withTimeout(
          this.bot.pathfinder.goto(new goals.GoalGetToBlock(x, y, z)),
          MOVE_TIMEOUT_MS,
          "접근"
        );
      } catch (err) {
        // Not fatal on its own: she may have got close enough on the way.
        this.bot.pathfinder.setGoal(null);
        if (!this.inReach(target.position)) throw err;
        this.log(`[기술] 끝까지 못 갔지만 손은 닿아 (${err.message})`);
      }
    }

    // It may be gone by now — gravity, another mob, a previous swing that took
    // the whole tree.
    const block = this.bot.blockAt(target.position);
    if (!block || block.name === "air") return false;
    if (!this.bot.canDigBlock(block)) {
      this.log(`[기술] ${block.name} 을 못 캐 (손이 안 닿거나 도구가 없음)`);
      return false;
    }

    // Stone barehanded takes half a minute and then drops nothing at all.
    // Saying so immediately is more use to the planner than a timeout.
    const data = this.mcData.blocksByName[block.name];
    if (data?.harvestTools && !this.bot.inventory.items().some((i) => data.harvestTools[i.type])) {
      this.log(`[기술] ${block.name} 은 맞는 도구가 없으면 캐도 안 나와`);
      return false;
    }

    await this.equipBestTool(block.name);
    const before = this.totalItemCount();
    await this.withTimeout(this.bot.dig(block), DIG_TIMEOUT_MS, "캐기");
    await this.pickUpNear(target.position);
    const gained = this.totalItemCount() - before;
    if (gained <= 0) {
      // Broke the block but nothing ended up in the bag. Worth knowing exactly
      // what was actually sitting there instead of guessing blind.
      const nearby = Object.values(this.bot.entities)
        .filter((e) => e && e.position && e.position.distanceTo(target.position) < 8 && e !== this.bot.entity)
        .map((e) => `${e.name ?? e.displayName ?? e.kind ?? "?"}@${e.position.distanceTo(target.position).toFixed(1)}`);
      this.log(`[기술] ${block.name} 부쉈는데 못 주웠어. 주변: ${nearby.join(", ") || "아무것도 없음"}`);
      return false;
    }
    return true;
  },

  /** Walks over whatever is lying around; mineflayer picks items up on contact. */
  async pickUpNear(position) {
    const deadline = Date.now() + PICKUP_MS;
    const seen = new Set();
    while (Date.now() < deadline) {
      const drop = Object.values(this.bot.entities).find(
        (e) =>
          e &&
          !seen.has(e.id) &&
          // Not `objectType`: reading it prints a deprecation trace for every entity checked.
          (e.name === "item" || e.displayName === "Item") &&
          e.position.distanceTo(position) < 6
      );
      if (!drop) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      seen.add(drop.id);
      const route = this.checkPath(new goals.GoalNear(drop.position.x, drop.position.y, drop.position.z, 1));
      this.log(`[기술] 떨어진 걸 주우러 간다 (${drop.position.distanceTo(this.bot.entity.position).toFixed(1)}칸, 길 ${route.status} ${route.steps}걸음)`);
      if (!route.ok) continue;
      // Range 1, not 0: mineflayer picks an item up on contact, and demanding
      // she stand exactly on its block is a goal that often cannot be met.
      try {
        await this.withTimeout(
          this.bot.pathfinder.goto(new goals.GoalNear(drop.position.x, drop.position.y, drop.position.z, 1)),
          PICKUP_WALK_MS,
          "줍기"
        );
        await new Promise((r) => setTimeout(r, 400));
      } catch (err) {
        // One unreachable drop is not worth failing the dig over, but the reason is
        // worth keeping: this is where "broke it, got nothing" comes from.
        this.bot.pathfinder.setGoal(null);
        this.log(`[기술] 못 주웠어: ${err.message}`);
      }
    }
  },

  /** Holds the best tool she owns for a block, so mining isn't done bare-handed. */
  async equipBestTool(blockName) {
    const block = this.mcData.blocksByName[blockName];
    if (!block) return { ok: false, detail: `"${blockName}" 이 뭔지 모르겠어` };

    const usable = this.bot.inventory
      .items()
      .filter((i) => (block.harvestTools ? block.harvestTools[i.type] : /pickaxe|axe|shovel|hoe|sword/.test(i.name)));
    if (!usable.length) return { ok: false, detail: `${blockName} 에 쓸 도구가 없어` };

    const rank = ["netherite", "diamond", "iron", "stone", "golden", "wooden"];
    usable.sort((a, b) => rank.findIndex((m) => a.name.startsWith(m)) - rank.findIndex((m) => b.name.startsWith(m)));
    await this.bot.equip(usable[0], "hand");
    return { ok: true, detail: `${usable[0].name} 들었어` };
  },
};

module.exports = { methods };
