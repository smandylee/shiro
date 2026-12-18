// Getting from one place to another.
const { goals } = require("mineflayer-pathfinder");
const { SKILL_TIMEOUT_MS } = require("./base.js");

const MOVE_TIMEOUT_MS = 45_000;

const methods = {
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

    this.log(`[기술] 나뭇잎 위라 ${Math.round(this.bot.entity.position.y - groundY)}칸 내려간다`);
    try {
      await this.withTimeout(this.bot.pathfinder.goto(new goals.GoalY(groundY)), MOVE_TIMEOUT_MS, "내려가기");
    } catch (err) {
      this.bot.pathfinder.setGoal(null);
      this.log(`[기술] 못 내려왔어: ${err.message}`);
    }
  },
};

module.exports = { methods, MOVE_TIMEOUT_MS };
