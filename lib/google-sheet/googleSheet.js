/* eslint-disable linebreak-style */
require('dotenv').config({ path: process.env.NODE_ENV === 'test' ? '.env.test' : '.env' });
const { GoogleSpreadsheet } = require('google-spreadsheet');
const { JWT } = require('google-auth-library');

let doc;

// Rows must be INSERTED. Without this, an append goes to "the next free row", and two appends that
// ask at the same moment get the same row and overwrite each other, silently losing one of them.
// Measured on the test sheet: 6 rows written at once left 2 or 3 behind; with insert, all 6.
const INSERT_ROWS = { insert: true };
// Every Sheets request is slow from the server (seconds), so the sheet info and the header
// check are done once per process instead of once per row.
let infoLoading = null;
const headerChecks = new WeakMap();

/**
 * Lazy initialization of Google Sheets doc
 */
async function initDoc() {
  if (doc) return doc;

  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = process.env.GOOGLE_PRIVATE_KEY;
  const sheetId = process.env.GOOGLE_SHEET_ID;

  if (!email || !privateKey || !sheetId) {
    if (process.env.NODE_ENV === 'test') {
      // In test mode, we might be mocking GoogleSpreadsheet anyway
      doc = new GoogleSpreadsheet(sheetId || 'test-id', { email: 'test', key: 'test' });
      return doc;
    }
    throw new Error('[GoogleSheets] Missing environment variables for Google Sheets authentication.');
  }

  const serviceAccountAuth = new JWT({
    email,
    key: privateKey.split(String.raw`\n`).join('\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  doc = new GoogleSpreadsheet(sheetId, serviceAccountAuth);
  return doc;
}

/**
 * The document with its sheet info loaded. Loaded once; concurrent callers share one request.
 */
async function loadedDoc() {
  const d = await initDoc();
  if (!infoLoading) {
    infoLoading = Promise.resolve(d.loadInfo()).catch((err) => {
      infoLoading = null; // a failed load must not be remembered
      throw err;
    });
  }
  await infoLoading;
  return d;
}

/**
 * @param {*} index
 */
async function getSheet(index) {
  const d = await loadedDoc();
  return d.sheetsByIndex[index];
}

/**
 * @param {string} name
 */
async function getSheetByName(name) {
  let d = await loadedDoc();
  if (!d.sheetsByTitle[name]) {
    // It may have been added to the spreadsheet after the info was loaded: look again
    infoLoading = null;
    d = await loadedDoc();
  }
  return d.sheetsByTitle[name];
}

/**
 * @param {*} id
 * @param {*} username
 * @param {*} lastConnect
 */
async function updateRow(id, username, lastConnect) {
  // get first sheet in xls
  const sheet = await getSheet(0);

  await sheet.addRows([
    {
      id: id,
      username: username,
      lastConnect: lastConnect,
    },
  ], INSERT_ROWS);

  console.log('updated row');
}

const STRUCTURED_COLUMNS = ['event_type', 'channel_id', 'ts_utc', 'payload'];

/**
 * Append any of the given columns that are missing to the header row, leaving existing columns
 * untouched. Checked once per sheet, and a failed check is tried again later.
 * @param {*} sheet
 * @param {string[]} columns
 */
async function ensureColumns(sheet, columns) {
  if (!headerChecks.has(sheet)) {
    const check = (async () => {
      await sheet.loadHeaderRow();
      const missing = columns.filter((c) => !sheet.headerValues.includes(c));
      if (missing.length > 0) {
        await sheet.setHeaderRow([...sheet.headerValues, ...missing]);
      }
    })();
    headerChecks.set(sheet, check);
    // A failed check must not be remembered, so it is tried again on the next row
    check.catch(() => headerChecks.delete(sheet));
  }
  await headerChecks.get(sheet);
}

/**
 * @param {*} id
 * @param {*} username
 * @param {*} online
 * @param {*} action
 * @param {{event_type: string, channel_id: string, ts_utc: string, payload: string}} [structured]
 */
async function createLoggingInfo(id, username, online, action, structured) {
  // get first sheet in xls
  const sheet = await getSheet(1);

  let structuredFields = structured;
  if (structured) {
    try {
      await ensureColumns(sheet, STRUCTURED_COLUMNS);
    } catch (err) {
      // Dual-write must never break the legacy log row.
      console.error(`[GoogleSheets] Could not prepare structured columns, writing legacy row only: ${err.message}`);
      structuredFields = undefined;
    }
  }

  await sheet.addRows([
    {
      id: id,
      username: username,
      online: online,
      action: action,
      ...structuredFields,
    },
  ], INSERT_ROWS);
}

// Tabs the bot creates itself (derived data such as `sessions`): one lookup-or-create per tab
const tabsReady = new Map();

/**
 * The tab with this title, created with the given header row when it does not exist yet.
 * Concurrent callers share one lookup, so the tab is never created twice.
 * @param {string} title
 * @param {string[]} headers
 */
async function ensureTab(title, headers) {
  if (!tabsReady.has(title)) {
    const ready = (async () => {
      const existing = await getSheetByName(title);
      if (existing) {
        // An older version of the bot may have created it with fewer columns. Rows are matched to
        // columns by their header, so a column without a header would be silently dropped.
        await ensureColumns(existing, headers);
        return existing;
      }
      const d = await initDoc();
      return d.addSheet({ title, headerValues: headers });
    })();
    tabsReady.set(title, ready);
    // A failed attempt must not be remembered, so the next row tries again
    ready.catch(() => tabsReady.delete(title));
  }
  return tabsReady.get(title);
}

/**
 * Add one row to a tab the bot maintains, creating the tab first if needed.
 * @param {string} title
 * @param {string[]} headers  header row used when the tab has to be created
 * @param {object} row  keyed by header
 * @returns {Promise<object|undefined>} the row that was added, so it can be updated later
 */
async function appendToTab(title, headers, row) {
  const sheet = await ensureTab(title, headers);
  const added = await sheet.addRows([row], INSERT_ROWS);
  return added?.[0];
}

/**
 * Add many rows to a tab the bot maintains with a single request, creating the tab first if needed.
 * @param {string} title
 * @param {string[]} headers  header row used when the tab has to be created
 * @param {object[]} rows  each keyed by header
 * @returns {Promise<object[]>} the rows that were added, in the same order
 */
async function appendRowsToTab(title, headers, rows) {
  if (rows.length === 0) return [];
  const sheet = await ensureTab(title, headers);
  return sheet.addRows(rows, INSERT_ROWS);
}

/**
 * All rows of a tab the bot maintains, creating the tab first if needed.
 * @param {string} title
 * @param {string[]} headers  header row used when the tab has to be created
 */
async function getRowsOfTab(title, headers) {
  const sheet = await ensureTab(title, headers);
  return sheet.getRows();
}

/**
 * Get configuration from 'Config' sheet
 * Assumes Sheet structure: Key | Value
 */
async function getConfig() {
  console.log('[GoogleSheets] Loading config from "Config" sheet...');
  const sheet = await getSheetByName('Config');
  if (!sheet) {
    const d = await initDoc();
    const sheetTitles = d.sheetsByIndex.map(s => s.title).join(', ');
    console.error(`[GoogleSheets] Error: "Config" sheet not found! Available sheets: [${sheetTitles}]`);
    return {};
  }

  const rows = await sheet.getRows();
  const config = {};
  rows.forEach((row) => {
    // Case-insensitive key/value access
    const key = row.get('Key') || row.get('key');
    const value = row.get('Value') || row.get('value');
    if (key) config[key] = value;
  });
  return config;
}

/**
 * Update configuration in 'Config' sheet
 * @param {string} key
 * @param {string} value
 */
async function updateConfig(key, value) {
  console.log(`[GoogleSheets] Updating config: ${key} = ${value}`);
  const sheet = await getSheetByName('Config');
  if (!sheet) {
    const d = await initDoc();
    const sheetTitles = d.sheetsByIndex.map(s => s.title).join(', ');
    throw new Error(`Worksheet "Config" not found. Available sheets: [${sheetTitles}]`);
  }

  const rows = await sheet.getRows();
  const row = rows.find((r) => (r.get('Key') || r.get('key')) === key);

  if (row) {
    row.set('Value', value);
    await row.save();
    console.log(`[GoogleSheets] Successfully updated ${key} to ${value}`);
  } else {
    console.log(`[GoogleSheets] Key ${key} not found, adding new row...`);
    await sheet.addRow({ Key: key, Value: value });
  }
}

module.exports = {
  initDoc,
  // Only look a tab up, never create or change one. The quality check reads with these.
  getSheet,
  getSheetByName,
  updateRow,
  createLoggingInfo,
  appendToTab,
  appendRowsToTab,
  getRowsOfTab,
  getConfig,
  updateConfig,
};
