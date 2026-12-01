const { getSheet, getSheetByName } = require('../google-sheet/googleSheet.js');

/**
 * This module only READS. It uses `getSheet` and `getSheetByName`, which look a tab up, and never
 * `ensureTab`, `getRowsOfTab` or `appendToTab`: those create a missing tab and add missing headers,
 * and a check that changes the sheet it is checking is not a check.
 */

async function rowsOf(sheet) {
  const rows = await sheet.getRows();
  const headers = sheet.headerValues;
  return rows.map((row) => Object.fromEntries(headers.map((header) => [header, row.get(header) ?? ''])));
}

/** The event log (the second tab), as plain rows keyed by header */
async function readLogRows() {
  return rowsOf(await getSheet(1));
}

/** The `sessions` tab as plain rows, or null when there is none (it is not created) */
async function readSessionRows() {
  const sheet = await getSheetByName('sessions');
  return sheet ? rowsOf(sheet) : null;
}

module.exports = { readLogRows, readSessionRows };
