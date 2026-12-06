const fs = require('fs');
const path = require('path');

/**
 * Keep a result on this computer as `<research id>.json`. The id holds the analysis, its version and
 * the data it was run on, so the same run is the same file and nothing piles up.
 *
 * @param {string} dir  a folder that is in .gitignore: a result holds user IDs
 * @returns {string} the file
 */
function saveResult(dir, result) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${result.research_id}.json`);
  fs.writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  return file;
}

module.exports = { saveResult };
