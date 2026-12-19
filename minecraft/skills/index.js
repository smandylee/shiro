// Puts the skills together: the shared class from base.js, plus the methods each
// skill file adds to it. Everything else requires this file, never the others.
const { Skills, GROUPS } = require("./base.js");

for (const file of ["./move.js", "./mine.js", "./place.js", "./craft.js", "./opening.js", "./startorder.js", "./table.js"]) {
  Object.assign(Skills.prototype, require(file).methods);
}

module.exports = { Skills, GROUPS };
