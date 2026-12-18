// The table of skills the planner may ask for.
//
// One row per verb: its name, one line telling the planner what it does, and how
// to run it from a plan step. Adding a skill means writing its method in one of
// the skill files and adding a row here — agent.js does not change, because it
// only ever calls `skills.run(step)`.
//
// `describe` is what the planner is told. It is the only description of the
// skill the model ever sees, so it says what the arguments are.
const MAX_COUNT = 32;

const TABLE = [
  {
    name: "mine",
    describe: "블록을 캔다. what=wood/stone/coal/iron/dirt/sand 같은 묶음 이름이나 정확한 블록 이름, count=개수",
    run: (s, step) => s.mine(step.what, step.count),
  },
  {
    name: "craft",
    describe: "아이템을 만든다. what=아이템 이름(planks 처럼 묶음도 됨), count=개수",
    run: (s, step) => s.craft(step.what, step.count),
  },
  {
    name: "equip",
    describe: "그 블록에 맞는 제일 좋은 도구를 든다. what=블록 이름",
    run: (s, step) => s.equipBestTool(step.what),
  },
  {
    name: "goto",
    describe: "좌표로 간다. x, y, z",
    run: (s, step) => s.goTo(Number(step.x), Number(step.y), Number(step.z), 2),
  },
  {
    name: "wait",
    describe: "잠깐 기다린다. seconds",
    run: async (_s, step) => {
      const seconds = Math.max(1, Math.min(30, Number(step.seconds) || 5));
      await new Promise((r) => setTimeout(r, seconds * 1000));
      return { ok: true, detail: `${seconds}초 기다렸어` };
    },
  },
];

const methods = {
  /** What she can do, as the planner should hear it. */
  catalog() {
    return TABLE.map(({ name, describe }) => ({ name, describe }));
  },

  /**
   * Runs one step of a plan. A step the table does not know comes back as an
   * answer, like any other failure, so the planner reads it and picks again.
   */
  async run(step) {
    const entry = TABLE.find((e) => e.name === step?.skill);
    if (!entry) return { ok: false, detail: `"${step?.skill}" 은 내가 할 줄 모르는 거야` };
    const what = typeof step.what === "string" ? step.what : "";
    const count = Number.isFinite(step.count) ? Math.max(1, Math.min(MAX_COUNT, Math.round(step.count))) : 1;
    return entry.run(this, { ...step, what, count });
  },
};

module.exports = { methods, TABLE };
