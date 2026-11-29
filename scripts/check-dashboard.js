/**
 * Checks the 儀表板 tab against the raw data, by working out the same answers in code.
 *
 *   node scripts/check-dashboard.js
 *   docker exec monitor-service node scripts/check-dashboard.js     (on the server)
 *
 * It does not trust the formulas: it reads the connections, sessions and members tabs, works out
 * the ranking and the attendance calendar with the bot's own code, then changes the dropdowns one
 * after another and compares what the dashboard shows. The dropdowns are put back as they were.
 * Exits with 1 when anything is wrong.
 */
require('dotenv').config({ path: process.env.NODE_ENV === 'test' ? '.env.test' : '.env' });
const { createSheetsApi, quoteTab } = require('./lib/sheetsApi');
const { periodRange, summarize } = require('../lib/utils/voiceHours');
const { monthLabel, monthDates } = require('../lib/utils/monthLabel');
const { DASHBOARD, PERIODS, ROW, CALENDAR_ROWS, FIRST_DAY_COLUMN } = require('./build-dashboard');

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
};

const isTrue = (v) => v === true || String(v).trim().toUpperCase() === 'TRUE';
const isFalse = (v) => v === false || String(v).trim().toUpperCase() === 'FALSE';
// a sheet date-time is a number of days since 1899-12-30: the part before the point is the date
// (25569 is the serial number of 1970-01-01)
const dateOf = (serial) => new Date((Math.floor(serial) - 25569) * 86400000).toISOString().slice(0, 10);

async function main() {
  const { api, put, get } = createSheetsApi({
    sheetId: process.env.GOOGLE_SHEET_ID,
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY,
  });
  const info = await api('?fields=properties(title,timeZone),sheets(properties(sheetId,title,index))');
  const tabs = info.sheets.map((s) => s.properties).sort((a, b) => a.index - b.index);
  console.log(`Spreadsheet: ${info.properties.title}   Time zone: ${info.properties.timeZone}\n`);

  if (!tabs.find((t) => t.title === DASHBOARD)) {
    console.log(`The tab ${DASHBOARD} does not exist yet. Build it first: node scripts/build-dashboard.js --apply`);
    process.exit(1);
  }
  check('the dashboard is the last tab, so the bot still finds its first two tabs by position', tabs[tabs.length - 1].title === DASHBOARD);
  const first = tabs[0].title;
  const now = new Date();
  const D = quoteTab(DASHBOARD);

  // ---- the raw data, read the way a person would see it
  const connections = (await get(`${quoteTab(first)}!A2:C`, 'UNFORMATTED_VALUE'))
    .filter((r) => r[0] && typeof r[2] === 'number')
    .map((r) => ({ id: String(r[0]), date: dateOf(r[2]) }));
  const sessionRows = (await get(`${quoteTab('sessions')}!A2:M`, 'FORMATTED_VALUE'))
    .map((r) => ({ user_id: r[0], date: r[10], hours: r[7], approx: r[8] }));
  const memberRows = (await get(`${quoteTab('members')}!A2:F`, 'FORMATTED_VALUE'))
    .filter((r) => r[0])
    .map((r) => ({ id: String(r[0]), name: r[1], isBot: isTrue(r[3]), inServer: r[5] }));
  console.log(`Raw data: ${connections.length} connection rows, ${sessionRows.length} sessions, ${memberRows.length} members\n`);

  const original = {
    period: (await get(`${D}!B${ROW.period}`))[0]?.[0],
    member: (await get(`${D}!B${ROW.member}`))[0]?.[0],
    month: (await get(`${D}!B${ROW.month}`))[0]?.[0],
  };

  try {
    // ---- hours: every period, then one member
    await put(`${D}!B${ROW.member}`, [['全部']]);
    for (const period of PERIODS) {
      await put(`${D}!B${ROW.period}`, [[period]]);
      const key = { 本週: 'this_week', 上週: 'last_week', '近 30 天': 'last_30_days', 全部: 'all' }[period];
      const want = summarize(sessionRows, { range: periodRange(key, now) }).slice(0, 15);
      const ids = (await get(`${D}!AZ${ROW.rankFirst}:BA${ROW.rankLast}`, 'UNFORMATTED_VALUE')).filter((r) => r[0]);
      const got = ids.map((r) => [String(r[0]), Math.round(Number(r[1]) * 10000) / 10000]);
      const same = got.length === want.length && want.every((w, i) => got[i][0] === w.userId && Math.abs(got[i][1] - w.hours) < 0.001);
      check(`hours ranking for "${period}" is what the sessions add up to`, same, `${want.length} people`);
    }
    await put(`${D}!B${ROW.period}`, [['全部']]);
    const everyone = summarize(sessionRows, { range: { from: null, to: null } });
    if (everyone.length > 0) {
      const target = memberRows.find((m) => m.id === everyone[0].userId);
      const names = memberRows.map((m) => m.name);
      const label = names.filter((n) => n === target.name).length > 1 ? `${target.name} (${target.id.slice(-4)})` : target.name;
      await put(`${D}!B${ROW.member}`, [[label]]);
      const ids = (await get(`${D}!AZ${ROW.rankFirst}:BA${ROW.rankLast}`, 'UNFORMATTED_VALUE')).filter((r) => r[0]);
      const want = summarize(sessionRows, { range: { from: null, to: null }, userId: target.id });
      check(`choosing a member ("${label}") shows only that person`, ids.length === 1 && String(ids[0][0]) === target.id && Math.abs(Number(ids[0][1]) - want[0].hours) < 0.001);
    }
    // two people with the same name get the end of their id added in the dropdown, so each can be picked
    const allNames = memberRows.map((m) => m.name);
    const sameName = new Set(allNames.filter((n, i) => allNames.indexOf(n) !== i));
    for (const person of memberRows.filter((m) => !m.isBot && sameName.has(m.name))) {
      const label = `${person.name} (${person.id.slice(-4)})`;
      await put(`${D}!B${ROW.member}`, [[label]]);
      const ids = (await get(`${D}!AZ${ROW.rankFirst}:BA${ROW.rankLast}`, 'UNFORMATTED_VALUE')).filter((r) => r[0]);
      const want = summarize(sessionRows, { range: { from: null, to: null }, userId: person.id });
      const ok = want.length === 0
        ? ids.length === 0
        : ids.length === 1 && String(ids[0][0]) === person.id && Math.abs(Number(ids[0][1]) - want[0].hours) < 0.001;
      check(`two people called "${person.name}" can be told apart: "${label}" shows only that person`, ok);
    }
    await put(`${D}!B${ROW.member}`, [['全部']]);

    // ---- the month dropdown
    const offered = (await get(`${D}!AV2:AV100`)).map((r) => r[0]).filter(Boolean);
    const dates = connections.map((c) => c.date).sort();
    const oldestMonth = monthLabel(new Date(`${dates[0]}T12:00:00+08:00`));
    check('the month list starts with this month and reaches back to the oldest connection',
      offered[0] === monthLabel(now) && offered[offered.length - 1] === oldestMonth, `${offered.length} months: ${offered[0]} ... ${offered[offered.length - 1]}`);

    // ---- attendance calendar: the newest months, cell by cell
    const FIRST = ROW.calFirst;
    const lastDayLetter = (n) => { let s = ''; for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
    for (const label of offered.slice(0, 3)) {
      await put(`${D}!B${ROW.month}`, [[label]]);
      const days = monthDates(label);
      const daysByPerson = new Map();
      connections.filter((c) => days.includes(c.date)).forEach((c) => {
        if (!daysByPerson.has(c.id)) daysByPerson.set(c.id, new Set());
        daysByPerson.get(c.id).add(c.date);
      });
      const shown = memberRows
        .filter((m) => !m.isBot && (!isFalse(m.inServer) || (daysByPerson.get(m.id) || new Set()).size > 0))
        .map((m) => ({ ...m, days: (daysByPerson.get(m.id) || new Set()).size }))
        .sort((a, b) => b.days - a.days || (a.id < b.id ? -1 : 1))
        .slice(0, CALENDAR_ROWS);

      const block = await get(`${D}!A${FIRST}:${lastDayLetter(FIRST_DAY_COLUMN + 30)}${FIRST + CALENDAR_ROWS - 1}`, 'UNFORMATTED_VALUE');
      let wrong = 0;
      let marks = 0;
      shown.forEach((person, i) => {
        const row = block[i] || [];
        if (row[0] !== person.name) wrong += 1;
        if (Number(row[1]) !== person.days) wrong += 1;
        days.forEach((date, d) => {
          const marked = Number(row[FIRST_DAY_COLUMN - 1 + d]) === 1;
          const want = daysByPerson.get(person.id)?.has(date) || false;
          if (marked !== want) wrong += 1;
          if (want) marks += 1;
        });
        for (let d = days.length; d < 31; d += 1) { // days the month does not have stay empty
          const cell = row[FIRST_DAY_COLUMN - 1 + d];
          if (cell !== '' && cell !== undefined) wrong += 1;
        }
      });
      const extra = block.slice(shown.length).filter((r) => r[0] !== '' && r[0] !== undefined).length;
      check(`attendance calendar for ${label}: right people, right order, every day right`, wrong === 0 && extra === 0,
        `${shown.length} people, ${marks} marked days, ${shown.filter((p) => p.days === 0).length} who never came`);
    }
  } finally {
    // put the dropdowns back as the maintainer left them
    if (original.period) await put(`${D}!B${ROW.period}`, [[original.period]]);
    if (original.member) await put(`${D}!B${ROW.member}`, [[original.member]]);
    if (original.month) await put(`${D}!B${ROW.month}`, [[original.month]]);
  }

  const failed = results.filter((ok) => !ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((error) => {
  console.error('ERROR', error.message);
  process.exit(1);
});
