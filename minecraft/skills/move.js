// Getting from one place to another.
const { goals } = require("mineflayer-pathfinder");
const { SKILL_TIMEOUT_MS } = require("./base.js");

const MOVE_TIMEOUT_MS = 45_000;

// How long to spend working out whether a place can be reached at all.
const PATH_CHECK_MS = 2500;

const methods = {
  /**
   * Whether there is a way to `goal`, worked out without moving. Walking toward
   * something with no route spends the whole movement timeout going nowhere — a tree
   * on top of a cliff cost 45 seconds each — so this is asked first.
   * `{ ok, status, steps }`; when it cannot tell, it says ok and lets the walk decide.
   */
  checkPath(goal, ms = PATH_CHECK_MS) {
    try {
      const search = this.bot.pathfinder.getPathFromTo(this.movements, this.bot.entity.position, goal, {
        timeout: ms,
        tickTimeout: ms,
      });
      const { result } = search.next().value;
      const gone = result.status === "noPath" || result.status === "timeout";
      return { ok: !gone, status: result.status, steps: result.path?.length ?? 0 };
    } catch (err) {
      return { ok: true, status: `확인 못 함 (${err.message})`, steps: 0 };
    }
  },

  async goTo(x, y, z, range = 1) {
    const blocked = this.busy();
    if (blocked) return { ok: false, detail: blocked };
    try {
      await this.withTimeout(
        this.bot.pathfinder.goto(new goals.GoalNear(x, y, z, range)),
        SKILL_TIMEOUT_MS,
        "이동"
      );
      const p = this.bot.entity.position;
      return { ok: true, detail: `${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)} 에 도착했어` };
    } catch (err) {
      this.bot.pathfinder.setGoal(null);
      return { ok: false, detail: `거기까지 못 갔어: ${err.message}` };
    }
  },

  /**
   * Gets down out of a tree.
   *
   * Felling a tree means pathing up its trunk, and when the job ends she is
   * left standing on the canopy. Leaves decay once their log is gone, so she
   * would eventually drop the whole way to the ground and take the fall.
   */
  async descendIfStranded() {
    const under = this.bot.blockAt(this.bot.entity.position.offset(0, -1, 0));
    if (!under || !/leaves/.test(under.name)) return;

    let groundY = null;
    for (let drop = 2; drop < 32; drop += 1) {
      const block = this.bot.blockAt(this.bot.entity.position.offset(0, -drop, 0));
      if (!block) break;
      if (block.name !== "air" && block.name !== "cave_air" && !/leaves/.test(block.name)) {
        groundY = block.position.y + 1;
        break;
      }
    }
    if (groundY === null) return;

    const height = Math.round(this.bot.entity.position.y - groundY);
    this.log(`[기술] 나뭇잎 위라 ${height}칸 내려간다`);

    // The pathfinder will not plan a fall of more than a few blocks, and a treetop is
    // higher than that — so without this she stays up there for good (it is where the
    // world's spawn point can land her). A drop of six or seven blocks costs a couple
    // of hearts, which is fine at full health and not otherwise.
    const normalDrop = this.movements.maxDropDown;
    const canDrop = height <= 10 && this.bot.health > 12;
    if (canDrop) this.movements.maxDropDown = Math.max(normalDrop, height + 1);
    try {
      await this.withTimeout(this.bot.pathfinder.goto(new goals.GoalY(groundY)), MOVE_TIMEOUT_MS, "내려가기");
    } catch (err) {
      this.bot.pathfinder.setGoal(null);
      this.log(`[기술] 못 내려왔어: ${err.message}`);
    } finally {
      this.movements.maxDropDown = normalDrop;
    }
  },
};

module.exports = { methods, MOVE_TIMEOUT_MS };
