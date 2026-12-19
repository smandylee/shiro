// Putting a block down.
//
// The server refuses a block placed in a cell she is standing in, so "put it on the
// ground at my feet" never works — it asks for her own cell. This finds an empty cell
// beside her with something solid under it and places the block there.
const { Vec3 } = require("vec3");

// Nearest first: the four sides, the corners, then one further out.
const OFFSETS = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [2, 0], [-2, 0], [0, 2], [0, -2],
];
const MAX_TRIES = 4;
const AIR = new Set(["air", "cave_air", "void_air"]);

const methods = {
  /**
   * Cells beside `feet` where a block can go: empty, with a full block under it.
   * Returns `{ cell, under }` pairs, nearest first.
   */
  placeSpots(feet) {
    const spots = [];
    for (const [dx, dz] of OFFSETS) {
      const cell = feet.offset(dx, 0, dz);
      const at = this.bot.blockAt(cell);
      const under = this.bot.blockAt(cell.offset(0, -1, 0));
      if (!at || !AIR.has(at.name)) continue;
      if (!under || under.boundingBox !== "block") continue;
      spots.push({ cell, under });
    }
    return spots;
  },

  /**
   * Places one `itemName` (an item whose name is also its block's) beside her.
   * `{ ok, detail, position }`; never throws.
   */
  async placeNearby(itemName) {
    const item = this.bot.inventory.items().find((i) => i.name === itemName);
    if (!item) return { ok: false, detail: `${itemName} 이 가방에 없어` };

    const spots = this.placeSpots(this.bot.entity.position.floored());
    if (!spots.length) return { ok: false, detail: `${itemName} 을 놓을 빈 자리가 주변에 없어` };

    let lastProblem = null;
    for (const { cell, under } of spots.slice(0, MAX_TRIES)) {
      try {
        await this.bot.equip(item, "hand");
        await this.bot.lookAt(under.position.offset(0.5, 1, 0.5), true);
        await this.bot.placeBlock(under, new Vec3(0, 1, 0));
        const placed = this.bot.blockAt(cell);
        if (placed && placed.name === itemName) {
          return { ok: true, detail: `${itemName} 을 ${cell.x}, ${cell.y}, ${cell.z} 에 놓았어`, position: cell };
        }
        lastProblem = `${cell.x}, ${cell.y}, ${cell.z} 에 놓았다고 했는데 블록이 없어`;
      } catch (err) {
        lastProblem = err.message;
        this.log(`[기술] ${itemName} 놓기 실패 (${cell.x}, ${cell.y}, ${cell.z}): ${err.message}`);
      }
    }
    return { ok: false, detail: `${itemName} 을 못 놓았어: ${lastProblem}` };
  },
};

module.exports = { methods };
