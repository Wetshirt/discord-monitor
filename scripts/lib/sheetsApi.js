const { JWT } = require('google-auth-library');

/**
 * A thin client for the parts of the Google Sheets API that the library the bot uses does not cover
 * (charts, dropdowns, conditional formats, hiding columns...). Used by the dashboard scripts only.
 * Uses the same service account as the bot, from the same environment variables.
 */
function createSheetsApi({ sheetId, email, key }) {
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}`;
  const auth = new JWT({
    email,
    key: (key || '').split(String.raw`\n`).join('\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  async function api(path, { method = 'GET', body } = {}) {
    const { token } = await auth.getAccessToken();
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${JSON.stringify(json.error || json).slice(0, 300)}`);
    return json;
  }

  return {
    api,
    batch: (requests) => api(':batchUpdate', { method: 'POST', body: { requests } }),
    // values are typed like a person would (USER_ENTERED): formulas are formulas, "TRUE" is a boolean
    put: (range, values) =>
      api(`/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`, { method: 'PUT', body: { values } }),
    get: async (range, render = 'FORMATTED_VALUE') =>
      (await api(`/values/${encodeURIComponent(range)}?valueRenderOption=${render}`)).values || [],
  };
}

/** 'My tab' -> "'My tab'", with a quote inside doubled, as a formula needs it */
const quoteTab = (title) => `'${title.replace(/'/g, '\'\'')}'`;

/** 1 -> A, 27 -> AA */
function columnLetter(n) {
  let letters = '';
  for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) letters = String.fromCharCode(65 + ((i - 1) % 26)) + letters;
  return letters;
}

module.exports = { createSheetsApi, quoteTab, columnLetter };
