/**
 * Prototype for #47: what can the Google Sheets API build for a dashboard?
 *
 * Runs against the TEST sheet from .env only (it refuses any sheet whose title does not contain
 * "test"), with invented data. It creates the tabs proto-sessions, proto-members, proto-connections (stand-in for
 * the first tab) and proto-dashboard, checks each capability by reading the result back, and prints PASS or FAIL.
 *
 *   node scripts/prototype-sheets-dashboard.js --rows 5000
 *   node scripts/prototype-sheets-dashboard.js --cleanup     # removes the proto-* tabs
 *
 * Not used by the bot. Kept in the repo as the reference for #26 and #27.
 */
require('dotenv').config({ path: process.env.NODE_ENV === 'test' ? '.env.test' : '.env' });
const { JWT } = require('google-auth-library');
const { periodRange, summarize } = require('../lib/utils/voiceHours');
const { SESSION_COLUMNS } = require('../lib/event-log/sessionRow');

const SHEET_ID = process.env.GOOGLE_SHEET_ID;
const API = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}`;
const TABS = { sessions: 'proto-sessions', members: 'proto-members', conn: 'proto-connections', dash: 'proto-dashboard' };
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};
const ROWS = Number(arg('rows', 5000));

const auth = new JWT({
  email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
  key: (process.env.GOOGLE_PRIVATE_KEY || '').split(String.raw`\n`).join('\n'),
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});

async function api(path, { method = 'GET', body } = {}) {
  const { token } = await auth.getAccessToken();
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${JSON.stringify(json.error || json).slice(0, 300)}`);
  return json;
}
const batch = (requests) => api(':batchUpdate', { method: 'POST', body: { requests } });
const put = (range, values) =>
  api(`/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`, { method: 'PUT', body: { values } });
const get = async (range, render = 'FORMATTED_VALUE') =>
  (await api(`/values/${encodeURIComponent(range)}?valueRenderOption=${render}`)).values || [];

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

// ---------- invented data (deterministic) ----------
function fakeData(n, now) {
  let seed = 12345;
  const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const names = ['成員 A', '成員 B', '成員 C', '成員 D', '成員 E', '成員 F', '成員 G', '成員 H'];
  const weekdays = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
  const rows = [];
  for (let i = 0; i < n; i++) {
    const u = Math.floor(rand() ** 1.6 * names.length);
    const daysAgo = Math.floor(rand() * 60);
    const start = new Date(now.getTime() - daysAgo * 86400000 - Math.floor(rand() * 86400000));
    const hours = Math.round((0.1 + rand() * 4) * 10000) / 10000;
    const local = new Date(start.getTime() + 8 * 3600000);
    rows.push({
      user_id: `fake-user-${u + 1}`,
      name: names[u],
      start_utc: start.toISOString(),
      end_utc: new Date(start.getTime() + hours * 3600000).toISOString(),
      start_channel_id: 'fake-channel-1',
      end_channel_id: 'fake-channel-1',
      moves: 0,
      hours,
      approx: rand() < 0.1 ? 'TRUE' : 'FALSE',
      ended_by: 'leave',
      date: local.toISOString().slice(0, 10),
      weekday: weekdays[local.getUTCDay()],
      hour: local.getUTCHours(),
    });
  }
  return { rows, names };
}

async function main() {
  const meta = await api('?fields=properties(title,timeZone),sheets(properties(sheetId,title))');
  if (!/test/i.test(meta.properties.title)) throw new Error(`Not the test sheet, refusing: ${meta.properties.title}`);
  console.log(`sheet: ${meta.properties.title}   timeZone: ${meta.properties.timeZone}   rows: ${ROWS}`);

  // clean slate: remove earlier proto tabs
  const old = meta.sheets.filter((s) => Object.values(TABS).includes(s.properties.title));
  if (old.length) await batch(old.map((s) => ({ deleteSheet: { sheetId: s.properties.sheetId } })));
  if (process.argv.includes('--cleanup')) { console.log('proto tabs removed'); return; }

  // 0. time zone: TODAY() must be Taipei's today
  if (meta.properties.timeZone !== 'Asia/Taipei') {
    await batch([{ updateSpreadsheetProperties: { properties: { timeZone: 'Asia/Taipei' }, fields: 'timeZone' } }]);
    console.log(`(changed the test sheet's time zone from ${meta.properties.timeZone} to Asia/Taipei)`);
  }

  // tabs
  const added = await batch(Object.values(TABS).map((title) => ({ addSheet: { properties: { title, gridProperties: { rowCount: 2000, columnCount: 30 } } } })));
  const ids = {};
  Object.keys(TABS).forEach((key, i) => { ids[key] = added.replies[i].addSheet.properties.sheetId; });
  // make room for the data
  await batch([
    { updateSheetProperties: { properties: { sheetId: ids.sessions, gridProperties: { rowCount: ROWS + 100, columnCount: 14 } }, fields: 'gridProperties(rowCount,columnCount)' } },
    { updateSheetProperties: { properties: { sheetId: ids.conn, gridProperties: { rowCount: 7000, columnCount: 4 } }, fields: 'gridProperties(rowCount,columnCount)' } },
    { updateSheetProperties: { properties: { sheetId: ids.dash, gridProperties: { rowCount: 80, columnCount: 40 } }, fields: 'gridProperties(rowCount,columnCount)' } },
  ]);

  // data
  const now = new Date();
  const { rows, names } = fakeData(ROWS, now);
  // Everyone on the server, as the bot could list it. Two of them never connect, so they have no row
  // anywhere in the first tab: only a roster of the server can show them.
  const roster = [
    ...names.map((name, i) => ({ id: `fake-user-${i + 1}`, name })),
    { id: 'fake-user-9', name: '成員 I（從沒出現）' },
    { id: 'fake-user-10', name: '成員 J（從沒出現）' },
  ];
  const t0 = Date.now();
  const sessionValues = [SESSION_COLUMNS, ...rows.map((r) => SESSION_COLUMNS.map((c) => r[c]))];
  for (let i = 0; i < sessionValues.length; i += 5000) {
    await put(`'${TABS.sessions}'!A${i + 1}`, sessionValues.slice(i, i + 5000));
  }
  const memberRows = roster.map((m) => [m.id, m.name, now.toISOString()]);
  await put(`'${TABS.members}'!A1`, [['user_id', 'name', 'updated_utc'], ...memberRows]);
  // helper list for the member dropdown: "all" followed by the names
  await put(`'${TABS.members}'!E1`, [['選項'], ['=ARRAYFORMULA({"全部";B2:B})']]);
  // The real first tab: one row per connect OR leave, the time typed by the bot as text
  // ("2026/11/29 下午8:20:03"), which Sheets turns into a real date-time. Joins and leaves look alike.
  const localParts = (instant) => {
    const l = new Date(instant.getTime() + 8 * 3600000);
    return { date: l.toISOString().slice(0, 10), h: l.getUTCHours(), l };
  };
  const zhTw = (instant) => {
    const { h, l } = localParts(instant);
    const pad = (n) => String(n).padStart(2, '0');
    return `${l.getUTCFullYear()}/${l.getUTCMonth() + 1}/${l.getUTCDate()} ${h < 12 ? '上午' : '下午'}${h % 12 || 12}:${pad(l.getUTCMinutes())}:${pad(l.getUTCSeconds())}`;
  };
  const connSessions = rows.slice(0, 3000);
  const connRows = connSessions.flatMap((r) => [
    [r.user_id, r.name, zhTw(new Date(r.start_utc))],
    [r.user_id, r.name, zhTw(new Date(r.end_utc))],
  ]);
  await put(`'${TABS.conn}'!A1`, [['id', 'username', 'lastConnect'], ...connRows]);
  // the right answer: which Taipei dates each person has at least one row on
  const attendance = new Map();
  connSessions.forEach((r) => {
    const days = attendance.get(r.user_id) || new Set();
    days.add(localParts(new Date(r.start_utc)).date);
    days.add(localParts(new Date(r.end_utc)).date);
    attendance.set(r.user_id, days);
  });
  console.log(`data written in ${Date.now() - t0} ms`);

  // ---------- dashboard ----------
  const S = `'${TABS.sessions}'`;
  const M = `'${TABS.members}'`;
  const D = ids.dash;
  await put(`'${TABS.dash}'!A1`, [
    ['期間', '本週'],
    ['成員', '全部'],
    ['從', '=IF($B$1="本週",TODAY()-WEEKDAY(TODAY(),3),IF($B$1="上週",TODAY()-WEEKDAY(TODAY(),3)-7,IF($B$1="近 30 天",TODAY()-29,DATE(2000,1,1))))'],
    ['到', '=IF($B$1="本週",TODAY()-WEEKDAY(TODAY(),3)+6,IF($B$1="上週",TODAY()-WEEKDAY(TODAY(),3)-1,TODAY()+3650))'],
  ]);
  // ranking: grouped by user id, filtered by the two dropdowns, most hours first
  const query = `=IFERROR(QUERY(${S}!A:M,"select A, sum(H) where K >= date '"&TEXT($B$3,"yyyy-mm-dd")&"' and K <= date '"&TEXT($B$4,"yyyy-mm-dd")&"'"&IF($B$2="全部",""," and A = '"&INDEX(${M}!A:A,MATCH($B$2,${M}!B:B,0))&"'")&" group by A order by sum(H) desc label A '成員 ID', sum(H) '時數'",1),"沒有資料")`;
  await put(`'${TABS.dash}'!A7`, [[query]]);
  await put(`'${TABS.dash}'!D7`, [['名稱']]);
  await put(`'${TABS.dash}'!D8`, [[`=ARRAYFORMULA(IF(A8:A20="",,IFERROR(VLOOKUP(A8:A20,${M}!A:B,2,FALSE),A8:A20)))`]]);

  // attendance calendar: one row per person, one column per day of the chosen month.
  // A day is marked when the person has at least one row in the first tab on that date.
  const C = `'${TABS.conn}'`;
  const letter = (n) => { let s = ''; for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
  const monthLabel = (instant) => { const l = new Date(instant.getTime() + 8 * 3600000); return `${l.getUTCFullYear()} 年 ${l.getUTCMonth() + 1} 月`; };
  const months = [0, 1, 2].map((back) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 15)));
  const dayNumbers = Array.from({ length: 31 }, (_, i) => i + 1);
  // first day of the month written in cell B25 as "2026 年 11 月" (a label Sheets does not turn into a date)
  const firstOfMonth = 'DATE(REGEXEXTRACT($B$25,"(\\d{4})"),REGEXEXTRACT($B$25,"(\\d+) 月"),1)';
  const FIRST_ROW = 28;
  await put(`'${TABS.dash}'!A24`, [['出席月曆（那天有進過語音頻道就標記）']]);
  await put(`'${TABS.dash}'!A25`, [['月份', monthLabel(months[0])]]);
  await put(`'${TABS.dash}'!A27`, [['成員', ...dayNumbers, '天數']]);
  const LAST_ROW = FIRST_ROW + roster.length - 1;
  // helper columns: AK = every member of the roster, AL = days attended in the chosen month,
  // AI = the same members, most days first (ties by id): the calendar rows follow this order
  await put(`'${TABS.dash}'!AK${FIRST_ROW}`, roster.map((m) => [m.id]));
  const monthDays = `SEQUENCE(31)<=DAY(EOMONTH(${firstOfMonth},0))`;
  await put(`'${TABS.dash}'!AL${FIRST_ROW}`, roster.map((_, r) => [
    `=SUMPRODUCT(--(COUNTIFS(${C}!$A:$A,$AK${FIRST_ROW + r},${C}!$C:$C,">="&(${firstOfMonth}+SEQUENCE(31)-1),${C}!$C:$C,"<"&(${firstOfMonth}+SEQUENCE(31)))>0),--(${monthDays}))`,
  ]));
  await put(`'${TABS.dash}'!AI${FIRST_ROW}`, [[`=INDEX(SORT(AK${FIRST_ROW}:AL${LAST_ROW},2,FALSE,1,TRUE),0,1)`]]);
  const calendar = roster.map((_, r) => {
    const row = FIRST_ROW + r;
    return [
      `=IFERROR(VLOOKUP($AI${row},${M}!A:B,2,FALSE),$AI${row})`,
      ...dayNumbers.map((day) => {
        const col = letter(1 + day);
        const date = `(${firstOfMonth}+${col}$27-1)`;
        return `=IF(${col}$27>DAY(EOMONTH(${firstOfMonth},0)),"",IF(COUNTIFS(${C}!$A:$A,$AI${row},${C}!$C:$C,">="&${date},${C}!$C:$C,"<"&${date}+1)>0,1,""))`;
      }),
      `=COUNT(B${row}:AF${row})`,
    ];
  });
  await put(`'${TABS.dash}'!A${FIRST_ROW}`, calendar);

  // controls, chart, colour scale, slicer
  const created = await batch([
    { setDataValidation: { range: { sheetId: D, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 1, endColumnIndex: 2 },
      rule: { condition: { type: 'ONE_OF_LIST', values: ['本週', '上週', '近 30 天', '全部'].map((v) => ({ userEnteredValue: v })) }, showCustomUi: true, strict: true } } },
    { setDataValidation: { range: { sheetId: D, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 1, endColumnIndex: 2 },
      rule: { condition: { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: `='${TABS.members}'!E2:E` }] }, showCustomUi: true, strict: true } } },
    { addChart: { chart: {
      spec: { title: '語音時數排行', basicChart: { chartType: 'BAR', legendPosition: 'NO_LEGEND', headerCount: 0,
        axis: [{ position: 'BOTTOM_AXIS', title: '小時' }],
        domains: [{ domain: { sourceRange: { sources: [{ sheetId: D, startRowIndex: 7, endRowIndex: 20, startColumnIndex: 3, endColumnIndex: 4 }] } } }],
        series: [{ targetAxis: 'BOTTOM_AXIS', series: { sourceRange: { sources: [{ sheetId: D, startRowIndex: 7, endRowIndex: 20, startColumnIndex: 1, endColumnIndex: 2 }] } } }] } },
      position: { overlayPosition: { anchorCell: { sheetId: D, rowIndex: 1, columnIndex: 6 }, widthPixels: 520, heightPixels: 320 } } } } },
    // the month dropdown, a filled-in look for marked days, and the day marker itself
    { setDataValidation: { range: { sheetId: D, startRowIndex: 24, endRowIndex: 25, startColumnIndex: 1, endColumnIndex: 2 },
      rule: { condition: { type: 'ONE_OF_LIST', values: months.map((m) => ({ userEnteredValue: monthLabel(m) })) }, showCustomUi: true, strict: true } } },
    { repeatCell: { range: { sheetId: D, startRowIndex: FIRST_ROW - 1, endRowIndex: FIRST_ROW - 1 + roster.length, startColumnIndex: 1, endColumnIndex: 32 },
      cell: { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: '"■"' }, horizontalAlignment: 'CENTER' } }, fields: 'userEnteredFormat(numberFormat,horizontalAlignment)' } },
    { addConditionalFormatRule: { index: 0, rule: {
      ranges: [{ sheetId: D, startRowIndex: FIRST_ROW - 1, endRowIndex: FIRST_ROW - 1 + roster.length, startColumnIndex: 1, endColumnIndex: 32 }],
      booleanRule: { condition: { type: 'NUMBER_EQ', values: [{ userEnteredValue: '1' }] },
        format: { backgroundColor: { red: 0.72, green: 0.88, blue: 0.8 }, textFormat: { foregroundColor: { red: 0.1, green: 0.5, blue: 0.3 } } } } } } },
    { addSlicer: { slicer: { spec: { dataRange: { sheetId: ids.sessions, startRowIndex: 0, endRowIndex: ROWS + 1, startColumnIndex: 0, endColumnIndex: 13 }, columnIndex: 1, title: '成員（切片器）' },
      position: { overlayPosition: { anchorCell: { sheetId: D, rowIndex: 35, columnIndex: 0 }, widthPixels: 220, heightPixels: 80 } } } } },
  ]).catch((e) => ({ error: e }));
  check('1a. create dropdowns, chart, colour scale and slicer in one batch', !created.error, created.error && created.error.message);

  // read back what exists
  const sheetInfo = await api('?fields=sheets(properties(sheetId,title),charts(chartId,spec(title)),conditionalFormats(booleanRule),slicers(slicerId,spec(title)))');
  const dash = sheetInfo.sheets.find((s) => s.properties.sheetId === D);
  check('3. the bar chart exists', (dash.charts || []).length === 1, `title: ${dash.charts && dash.charts[0].spec.title}`);
  check('4a. the rule that fills marked days exists', (dash.conditionalFormats || []).some((c) => c.booleanRule));
  check('5a. the slicer exists', (dash.slicers || []).length === 1);
  const validation = await api(`?ranges=${encodeURIComponent(`'${TABS.dash}'!B1:B2`)}&fields=sheets.data.rowData.values.dataValidation&includeGridData=true`);
  const rules = validation.sheets[0].data[0].rowData.map((r) => r.values[0].dataValidation && r.values[0].dataValidation.condition.type);
  check('1b. both dropdowns exist (a fixed list, and a list taken from another tab)', rules[0] === 'ONE_OF_LIST' && rules[1] === 'ONE_OF_RANGE', JSON.stringify(rules));

  // ---------- do the formulas agree with the bot's own code? ----------
  const records = rows.map((r) => ({ user_id: r.user_id, date: r.date, hours: r.hours, approx: r.approx }));
  const rankingFromSheet = async () => {
    const t = Date.now();
    const v = await get(`'${TABS.dash}'!A8:B20`, 'UNFORMATTED_VALUE');
    return { list: v.filter((r) => r[0] && r[1] !== undefined).map((r) => [r[0], Math.round(Number(r[1]) * 10000) / 10000]), ms: Date.now() - t };
  };
  const expected = (period, userId) =>
    summarize(records, { range: periodRange(period, now), userId }).map((e) => [e.userId, e.hours]);
  const sameRanking = (a, b) => a.length === b.length && a.every((row, i) => row[0] === b[i][0] && Math.abs(row[1] - b[i][1]) < 0.001);

  for (const [value, key] of [['本週', 'this_week'], ['上週', 'last_week'], ['近 30 天', 'last_30_days'], ['全部', 'all']]) {
    const t = Date.now();
    await put(`'${TABS.dash}'!B1`, [[value]]);
    const got = await rankingFromSheet();
    const want = expected(key).slice(0, 13);
    check(`2. ranking for "${value}" equals the bot's own calculation`, sameRanking(got.list, want),
      `${want.length} people, change-and-read ${Date.now() - t} ms (${ROWS} rows)`);
  }

  await put(`'${TABS.dash}'!B1`, [['本週']]);
  await put(`'${TABS.dash}'!B2`, [['成員 C']]);
  const one = await rankingFromSheet();
  check('2. picking a member from the second dropdown filters the ranking',
    sameRanking(one.list, expected('this_week', 'fake-user-3')), JSON.stringify(one.list));
  const nameCell = await get(`'${TABS.dash}'!D8`);
  check('2. the id is shown as the member name (lookup in the members tab)', (nameCell[0] || [])[0] === '成員 C', JSON.stringify(nameCell));
  await put(`'${TABS.dash}'!B2`, [['全部']]);

  // attendance calendar, for the three months in the dropdown
  const monthCell = await get(`'${TABS.dash}'!B25`, 'UNFORMATTED_VALUE');
  check('6a. the month label stays text (Sheets does not turn it into a date)', typeof monthCell[0][0] === 'string', JSON.stringify(monthCell));
  const dropdown = await api(`?ranges=${encodeURIComponent(`'${TABS.dash}'!B25`)}&fields=sheets.data.rowData.values.dataValidation&includeGridData=true`);
  check('6b. the month dropdown exists', dropdown.sheets[0].data[0].rowData[0].values[0].dataValidation.condition.type === 'ONE_OF_LIST');

  for (const m of months) {
    const label = monthLabel(m);
    const prefix = new Date(m.getTime() + 8 * 3600000).toISOString().slice(0, 7);
    const daysInMonth = new Date(Date.UTC(Number(prefix.slice(0, 4)), Number(prefix.slice(5, 7)), 0)).getUTCDate();
    await put(`'${TABS.dash}'!B25`, [[label]]);
    const grid = await get(`'${TABS.dash}'!B${FIRST_ROW}:AF${LAST_ROW}`, 'UNFORMATTED_VALUE');
    const totals = await get(`'${TABS.dash}'!AG${FIRST_ROW}:AG${LAST_ROW}`, 'UNFORMATTED_VALUE');
    const shownNames = (await get(`'${TABS.dash}'!A${FIRST_ROW}:A${LAST_ROW}`)).map((r) => r[0]);
    const inMonth = (id) => [...(attendance.get(id) || new Set())].filter((d) => d.startsWith(prefix));
    // the right order: most days first, ties by id
    const order = roster.map((m) => ({ ...m, days: inMonth(m.id).length }))
      .sort((a, b) => b.days - a.days || (a.id < b.id ? -1 : 1));
    let wrong = 0;
    let marked = 0;
    order.forEach((member, r) => {
      const have = new Set(inMonth(member.id));
      if (shownNames[r] !== member.name) wrong += 1; // the row of this member is where it should be
      dayNumbers.forEach((day) => {
        const cell = (grid[r] || [])[day - 1];
        const shown = Number(cell) === 1;
        const want = day <= daysInMonth && have.has(`${prefix}-${String(day).padStart(2, '0')}`);
        if (shown !== want) wrong += 1;
        if (want) marked += 1;
        if (day > daysInMonth && cell !== '' && cell !== undefined) wrong += 1; // no marks beyond the end of the month
      });
      if (Number((totals[r] || [0])[0]) !== have.size) wrong += 1;
    });
    const neverShown = order.filter((m) => m.days === 0).map((m) => m.name);
    const bottom = shownNames.slice(-neverShown.length);
    if (neverShown.length && !neverShown.every((n) => bottom.includes(n))) wrong += 1; // those with no days come last
    check(`6c. ${label}: sorted by days attended, every cell right, people with no day are listed last`, wrong === 0,
      `${marked} marked days, ${roster.length} people (${neverShown.length} with none), ${wrong} wrong`);
  }
  await put(`'${TABS.dash}'!B25`, [[monthLabel(months[0])]]);
  const marker = await get(`'${TABS.dash}'!B${FIRST_ROW}:AF${FIRST_ROW}`, 'FORMATTED_VALUE');
  check('6d. a marked day is shown as a filled square', marker[0].some((v) => v === '■'), JSON.stringify(marker[0].filter(Boolean).slice(0, 3)));
  await put(`'${TABS.dash}'!B1`, [['全部']]);

  // chart follows the dropdown: the chart reads A8:D20 which the formulas fill; verify the source range is what changed
  await put(`'${TABS.dash}'!B1`, [['上週']]);
  const afterChange = await rankingFromSheet();
  check('3b. the range the chart reads changes with the dropdown (so the chart follows)', !sameRanking(afterChange.list, expected('this_week')) || expected('this_week').length === 0);
  await put(`'${TABS.dash}'!B1`, [['本週']]);

  console.log('\nnot checkable from here (needs your eyes on the tab proto-dashboard of the test sheet):');
  console.log('  - the chart, the filled days and the ■ markers really look right, and the chart redraws when you change a dropdown');
  console.log('  - the slicer: it filters the raw data range, so it does not affect charts fed by formulas');

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
}

main().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
