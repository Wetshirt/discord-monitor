/**
 * Builds the 儀表板 (dashboard) tab: an attendance calendar and a voice-hours ranking, driven by
 * dropdowns and formulas that Google recalculates by itself. See #26 and ADR 0003.
 *
 *   node scripts/build-dashboard.js           shows what it would do, changes nothing
 *   node scripts/build-dashboard.js --apply   builds it (replaces the 儀表板 tab if it exists)
 *   node scripts/check-dashboard.js           recomputes everything from the raw data and compares
 *
 * On the server, which has the production settings:
 *   docker exec monitor-service node scripts/build-dashboard.js --apply
 *
 * It only ever creates, or deletes and recreates, the 儀表板 tab. Every other tab is left alone.
 * The tab is added at the END: the bot reads the first two tabs by position, so nothing may be
 * inserted in front of them.
 *
 * Not run by the bot. Safe to run again at any time (for example after changing the layout).
 */
require('dotenv').config({ path: process.env.NODE_ENV === 'test' ? '.env.test' : '.env' });
const { createSheetsApi, quoteTab, columnLetter } = require('./lib/sheetsApi');
const { monthLabel } = require('../lib/utils/monthLabel');

const DASHBOARD = '儀表板';
const PERIODS = ['本週', '上週', '近 30 天', '全部'];

// Where things are on the dashboard (rows are 1-based, like in the sheet)
const ROW = { hoursTitle: 4, period: 5, member: 6, from: 7, to: 8, rankHeader: 10, rankFirst: 11, rankLast: 25,
  calTitle: 28, month: 29, calNote: 30, calHeader: 32, calFirst: 33 };
const CALENDAR_ROWS = 60; // people shown in the calendar
const ROSTER_ROWS = 300; // people the helper columns can hold (rows 2..301 of the members tab)
const FIRST_DAY_COLUMN = 3; // C: day 1 ... AG: day 31
const dayColumn = (day) => columnLetter(FIRST_DAY_COLUMN + day - 1);
const LAST_DAY_COLUMN = dayColumn(31);

const apply = process.argv.includes('--apply');
const ignoreTimeZone = process.argv.includes('--ignore-timezone');

/** Every formula, as plain data, so the layout can be read in one place */
function buildCells({ log, now }) {
  const S = quoteTab('sessions');
  const M = quoteTab('members');
  // The event log (second tab): A id, B name, C online (a date-time), D action. Attendance is read from the
  // rows that say somebody came IN. The connections tab (first) has a row for leaving too, so somebody who
  // came in at 23:00 and left at 00:30 would have been marked on both days (#71).
  const L = quoteTab(log);
  const CAME_IN = `${L}!D2:D,"enter channel"`;
  const lastRoster = ROSTER_ROWS + 1;
  const range = (col) => `$${col}$2:$${col}$${lastRoster}`;

  // ---- hidden helper columns, one row per row of the members tab (rows 2..301)
  // AK id | AL days in the chosen month | AM show in the calendar | AN is a person | AO label for the dropdown
  const rosterRows = [];
  const names = [];
  for (let r = 2; r <= lastRoster; r++) {
    rosterRows.push([
      `=IF(${M}!A${r}="","",${M}!A${r})`,
      `=IF(AK${r}="",0,IFERROR(VLOOKUP(AK${r},$AP$2:$AQ$${lastRoster},2,FALSE),0))`,
      // show people who are not machines, and are on the server or were there that month
      `=AND(AN${r},OR(NOT(ISNUMBER(SEARCH("FALSE",${M}!F${r}&""))),AL${r}>0))`,
      `=AND(AK${r}<>"",NOT(ISNUMBER(SEARCH("TRUE",${M}!D${r}&""))))`,
      // two people with the same name get the end of their id added, so the dropdown stays unambiguous
      `=IF(AN${r},IF(COUNTIF(${range('AU')},AU${r})>1,AU${r}&" ("&RIGHT(AK${r},4)&")",AU${r}),"")`,
    ]);
    names.push([`=IF(AK${r}="","",${M}!B${r})`]);
  }

  // first and last day of the chosen month
  const firstOfMonth = 'DATE(REGEXEXTRACT($B$29,"(\\d{4})"),REGEXEXTRACT($B$29,"(\\d+) 月"),1)';
  // the months the dropdown offers: from the month of the oldest time somebody came in up to this month, newest first
  const thisMonth = 'DATE(YEAR(TODAY()),MONTH(TODAY()),1)';
  const oldestIn = `MINIFS(${L}!C2:C,${CAME_IN})`;
  const oldest = `DATE(YEAR(${oldestIn}),MONTH(${oldestIn}),1)`;
  const howMany = `IF(COUNTIFS(${CAME_IN},${L}!C2:C,">0")=0,1,DATEDIF(${oldest},${thisMonth},"M")+1)`;
  const monthDates = `EDATE(${thisMonth},-SEQUENCE(${howMany},1,0,1))`;

  const cells = {
    title: [['儀表板'], ['資料每次打開都會依據原始資料重新計算。標記與時數都來自 bot 記下的進出語音。']],

    // ---- voice hours
    hoursTitle: [['語音時數排行']],
    controls: [['期間', '本週'], ['成員', '全部']],
    dates: [
      ['從', '=IF($B$5="本週",TODAY()-WEEKDAY(TODAY(),3),IF($B$5="上週",TODAY()-WEEKDAY(TODAY(),3)-7,IF($B$5="近 30 天",TODAY()-29,DATE(2000,1,1))))'],
      ['到', '=IF($B$5="本週",TODAY()-WEEKDAY(TODAY(),3)+6,IF($B$5="上週",TODAY()-WEEKDAY(TODAY(),3)-1,TODAY()+3650))'],
    ],
    // the ranking itself is worked out in hidden columns AZ:BA (id, hours); the visible A:B show the names
    rankQuery: [[`=IFERROR(QUERY(${S}!A:M,"select A, sum(H) where K >= date '"&TEXT($B$7,"yyyy-mm-dd")&"' and K <= date '"&TEXT($B$8,"yyyy-mm-dd")&"'"&IF($B$6="全部",""," and A = '"&INDEX(${range('AK')},MATCH($B$6,${range('AO')},0))&"'")&" group by A order by sum(H) desc limit 15 label A '成員 ID', sum(H) '時數'",1),"沒有資料")`]],
    rankHeader: [['成員', '時數（小時）']],
    ranking: Array.from({ length: ROW.rankLast - ROW.rankFirst + 1 }, (_, i) => {
      const r = ROW.rankFirst + i;
      return [
        i === 0
          ? `=IF($AZ$10="沒有資料","這個期間沒有資料",IF(AZ${r}="","",IFERROR(VLOOKUP(AZ${r},${M}!A:B,2,FALSE),AZ${r})))`
          : `=IF(AZ${r}="","",IFERROR(VLOOKUP(AZ${r},${M}!A:B,2,FALSE),AZ${r}))`,
        `=IF(AZ${r}="","",BA${r})`,
      ];
    }),

    // ---- attendance calendar
    calTitle: [['出席月曆']],
    month: [['月份', monthLabel(now)]],
    calNote: [['那天有「進入」語音頻道就標記（只看進入，離開不算；晚上進來、隔天凌晨離開只算進來那一天）。依這個月出席的天數由多到少排序，沒來過的排在最後；不含機器人。']],
    calHeader: [['成員', '天數', ...Array.from({ length: 31 }, (_, i) => i + 1)]],
    calendar: Array.from({ length: CALENDAR_ROWS }, (_, i) => {
      const r = ROW.calFirst + i;
      return [
        `=IF($AJ${r}="","",IFERROR(VLOOKUP($AJ${r},${M}!A:B,2,FALSE),$AJ${r}))`,
        `=IF($AJ${r}="","",COUNT(C${r}:${LAST_DAY_COLUMN}${r}))`,
        ...Array.from({ length: 31 }, (_, d) => {
          const col = dayColumn(d + 1);
          const day = `($AX$2+${col}$${ROW.calHeader}-1)`;
          return `=IF(OR($AJ${r}="",${col}$${ROW.calHeader}>DAY($AX$3)),"",IF(COUNTIFS(${L}!$A:$A,$AJ${r},${L}!$D:$D,"enter channel",${L}!$C:$C,">="&${day},${L}!$C:$C,"<"&(${day}+1))>0,1,""))`;
        }),
      ];
    }),
    sortedIds: Array.from({ length: CALENDAR_ROWS }, (_, i) => [`=IFERROR(INDEX(${range('AR')},${i + 1}),"")`]),

    // ---- helper cells
    helpers: rosterRows,
    names,
    firstLast: [[`=${firstOfMonth}`], ['=EOMONTH(AX2,0)']],
    // per person, on how many different days in the chosen month they came in
    daysPerPerson: [[`=IFERROR(QUERY(UNIQUE(FILTER({${L}!A2:A,ARRAYFORMULA(INT(${L}!C2:C))},${L}!C2:C<>"",${L}!D2:D="enter channel")),"select Col1, count(Col2) where Col2 >= "&$AX$2&" and Col2 <= "&$AX$3&" group by Col1 label count(Col2) ''",0),"")`]],
    // the people the calendar shows, most days first (ties by id)
    sorted: [[`=IFERROR(INDEX(SORT(FILTER({${range('AK')},${range('AL')}},${range('AM')}=TRUE),2,FALSE,1,TRUE),0,1),"")`]],
    memberList: [[`={"全部";FILTER(${range('AO')},${range('AO')}<>"")}`]],
    monthList: [[`=ARRAYFORMULA(TEXT(${monthDates},"yyyy")&" 年 "&TEXT(${monthDates},"m")&" 月")`]],
  };
  return cells;
}

async function main() {
  const sheetId = process.env.GOOGLE_SHEET_ID;
  const sheets = createSheetsApi({
    sheetId,
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY,
  });
  const { api, batch, put } = sheets;

  const info = await api('?fields=properties(title,timeZone,locale),sheets(properties(sheetId,title,index))');
  const tabs = info.sheets.map((s) => s.properties).sort((a, b) => a.index - b.index);
  const byTitle = (title) => tabs.find((t) => t.title === title);
  const first = tabs[0];
  const log = tabs[1];

  console.log(`Spreadsheet : ${info.properties.title}`);
  console.log(`Time zone   : ${info.properties.timeZone}   Locale: ${info.properties.locale}`);
  console.log(`Tabs        : ${tabs.map((t) => t.title).join(' | ')}`);
  console.log(`  first tab (connections, read by position): ${first.title}`);
  console.log(`  second tab (event log, read by position) : ${log && log.title}`);

  const problems = [];
  if (!log) problems.push('there is no second tab: the dashboard reads the event log from it');
  if (!byTitle('sessions')) problems.push('the tab "sessions" is missing (the bot creates it when somebody leaves voice)');
  if (!byTitle('members')) problems.push('the tab "members" is missing (the bot creates it when it starts)');
  if (info.properties.timeZone !== 'Asia/Taipei' && !ignoreTimeZone) {
    problems.push(`the time zone is ${info.properties.timeZone}, not Asia/Taipei: "this week" would be wrong (use --ignore-timezone to go on anyway)`);
  }
  if (problems.length) {
    console.log('\nCannot build the dashboard:');
    problems.forEach((p) => console.log(`  - ${p}`));
    process.exit(1);
  }

  const existing = byTitle(DASHBOARD);
  console.log(`\n${existing ? `The tab ${DASHBOARD} exists: it will be deleted and built again.` : `The tab ${DASHBOARD} does not exist: it will be created at the end.`}`);
  console.log('No other tab is touched.');
  if (!apply) {
    console.log('\nDry run only. Run again with --apply to build it.');
    return;
  }

  // ---- build
  if (existing) await batch([{ deleteSheet: { sheetId: existing.sheetId } }]);
  const created = await batch([{ addSheet: { properties: { title: DASHBOARD, gridProperties: { rowCount: 120, columnCount: 56 } } } }]);
  const D = created.replies[0].addSheet.properties.sheetId;
  const after = (await api('?fields=sheets(properties(sheetId,title,index))')).sheets.map((s) => s.properties).sort((a, b) => a.index - b.index);
  if (after[after.length - 1].title !== DASHBOARD || after[0].title !== first.title || after[1].title !== log.title) {
    throw new Error('The dashboard did not end up last, or the first two tabs moved. Stopping: the bot reads them by position.');
  }

  const cells = buildCells({ log: log.title, now: new Date() });
  const at = (range) => `'${DASHBOARD}'!${range}`;
  await put(at('A1'), cells.title);
  await put(at('A4'), cells.hoursTitle);
  await put(at('A5'), cells.controls);
  await put(at('A7'), cells.dates);
  await put(at('AZ10'), cells.rankQuery);
  await put(at('A10'), cells.rankHeader);
  await put(at(`A${ROW.rankFirst}`), cells.ranking);
  await put(at('A28'), cells.calTitle);
  await put(at('A29'), cells.month);
  await put(at('A30'), cells.calNote);
  await put(at('A32'), cells.calHeader);
  // helpers first, so the calendar finds what it needs when it is calculated
  await put(at('AK2'), cells.helpers);
  await put(at('AU2'), cells.names);
  await put(at('AX2'), cells.firstLast);
  await put(at('AP2'), cells.daysPerPerson);
  await put(at('AR2'), cells.sorted);
  await put(at('AT2'), cells.memberList);
  await put(at('AV2'), cells.monthList);
  await put(at(`AJ${ROW.calFirst}`), cells.sortedIds);
  await put(at(`A${ROW.calFirst}`), cells.calendar);

  const calendarRange = (extra = {}) => ({ sheetId: D, startRowIndex: ROW.calFirst - 1, endRowIndex: ROW.calFirst - 1 + CALENDAR_ROWS,
    startColumnIndex: FIRST_DAY_COLUMN - 1, endColumnIndex: FIRST_DAY_COLUMN - 1 + 31, ...extra });
  const col = (from, to, pixelSize) => ({ updateDimensionProperties: { range: { sheetId: D, dimension: 'COLUMNS', startIndex: from, endIndex: to },
    properties: { pixelSize }, fields: 'pixelSize' } });
  const bold = (range, size) => ({ repeatCell: { range: { sheetId: D, ...range },
    cell: { userEnteredFormat: { textFormat: { bold: true, ...(size ? { fontSize: size } : {}) } } }, fields: 'userEnteredFormat.textFormat(bold,fontSize)' } });
  const note = (range) => ({ repeatCell: { range: { sheetId: D, ...range },
    cell: { userEnteredFormat: { textFormat: { foregroundColor: { red: 0.4, green: 0.4, blue: 0.4 }, fontSize: 9 } } }, fields: 'userEnteredFormat.textFormat(foregroundColor,fontSize)' } });
  const list = (rowIndex, values) => ({ setDataValidation: { range: { sheetId: D, startRowIndex: rowIndex, endRowIndex: rowIndex + 1, startColumnIndex: 1, endColumnIndex: 2 },
    rule: { condition: values, showCustomUi: true, strict: true } } });

  await batch([
    // dropdowns
    list(ROW.period - 1, { type: 'ONE_OF_LIST', values: PERIODS.map((v) => ({ userEnteredValue: v })) }),
    list(ROW.member - 1, { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: '=$AT$2:$AT$302' }] }),
    list(ROW.month - 1, { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: '=$AV$2:$AV$100' }] }),
    // the calendar: a filled square on the days somebody was there
    { repeatCell: { range: calendarRange(), cell: { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: '"■"' }, horizontalAlignment: 'CENTER' } },
      fields: 'userEnteredFormat(numberFormat,horizontalAlignment)' } },
    { addConditionalFormatRule: { index: 0, rule: { ranges: [calendarRange()], booleanRule: { condition: { type: 'NUMBER_EQ', values: [{ userEnteredValue: '1' }] },
      format: { backgroundColor: { red: 0.72, green: 0.88, blue: 0.8 }, textFormat: { foregroundColor: { red: 0.1, green: 0.5, blue: 0.3 } } } } } } },
    // dates and numbers
    { repeatCell: { range: { sheetId: D, startRowIndex: ROW.from - 1, endRowIndex: ROW.to, startColumnIndex: 1, endColumnIndex: 2 },
      cell: { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'yyyy-mm-dd' }, horizontalAlignment: 'LEFT' } }, fields: 'userEnteredFormat(numberFormat,horizontalAlignment)' } },
    { repeatCell: { range: { sheetId: D, startRowIndex: ROW.rankFirst - 1, endRowIndex: ROW.rankLast, startColumnIndex: 1, endColumnIndex: 2 },
      cell: { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: '0.0' }, horizontalAlignment: 'LEFT' } }, fields: 'userEnteredFormat(numberFormat,horizontalAlignment)' } },
    { repeatCell: { range: { sheetId: D, startRowIndex: ROW.calFirst - 1, endRowIndex: ROW.calFirst - 1 + CALENDAR_ROWS, startColumnIndex: 1, endColumnIndex: 2 },
      cell: { userEnteredFormat: { horizontalAlignment: 'LEFT' } }, fields: 'userEnteredFormat.horizontalAlignment' } },
    // looks
    bold({ startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 }, 16),
    bold({ startRowIndex: ROW.hoursTitle - 1, endRowIndex: ROW.hoursTitle, startColumnIndex: 0, endColumnIndex: 1 }, 12),
    bold({ startRowIndex: ROW.calTitle - 1, endRowIndex: ROW.calTitle, startColumnIndex: 0, endColumnIndex: 1 }, 12),
    bold({ startRowIndex: ROW.rankHeader - 1, endRowIndex: ROW.rankHeader, startColumnIndex: 0, endColumnIndex: 2 }),
    bold({ startRowIndex: ROW.calHeader - 1, endRowIndex: ROW.calHeader, startColumnIndex: 0, endColumnIndex: 2 + 31 }),
    note({ startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: 1 }),
    note({ startRowIndex: ROW.calNote - 1, endRowIndex: ROW.calNote, startColumnIndex: 0, endColumnIndex: 1 }),
    { repeatCell: { range: { sheetId: D, startRowIndex: ROW.calHeader - 1, endRowIndex: ROW.calHeader, startColumnIndex: 0, endColumnIndex: 2 + 31 },
      cell: { userEnteredFormat: { horizontalAlignment: 'CENTER', backgroundColor: { red: 0.93, green: 0.95, blue: 0.97 } } }, fields: 'userEnteredFormat(horizontalAlignment,backgroundColor)' } },
    col(0, 1, 230), col(1, 2, 170), col(FIRST_DAY_COLUMN - 1, FIRST_DAY_COLUMN - 1 + 31, 26),
    // the helper columns AJ..BB do the work and are hidden
    { updateDimensionProperties: { range: { sheetId: D, dimension: 'COLUMNS', startIndex: 35, endIndex: 54 }, properties: { hiddenByUser: true }, fields: 'hiddenByUser' } },
    // the bar chart of the ranking
    { addChart: { chart: {
      spec: { title: '語音時數排行', basicChart: { chartType: 'BAR', legendPosition: 'NO_LEGEND', headerCount: 0,
        axis: [{ position: 'BOTTOM_AXIS', title: '小時' }],
        domains: [{ domain: { sourceRange: { sources: [{ sheetId: D, startRowIndex: ROW.rankFirst - 1, endRowIndex: ROW.rankLast, startColumnIndex: 0, endColumnIndex: 1 }] } } }],
        series: [{ targetAxis: 'BOTTOM_AXIS', series: { sourceRange: { sources: [{ sheetId: D, startRowIndex: ROW.rankFirst - 1, endRowIndex: ROW.rankLast, startColumnIndex: 1, endColumnIndex: 2 }] } } }] } },
      position: { overlayPosition: { anchorCell: { sheetId: D, rowIndex: 3, columnIndex: 3 }, widthPixels: 560, heightPixels: 340 } } } } },
  ]);

  console.log(`\nBuilt the tab ${DASHBOARD}. Check it with:  node scripts/check-dashboard.js`);
}

module.exports = { buildCells, ROW, CALENDAR_ROWS, ROSTER_ROWS, FIRST_DAY_COLUMN, DASHBOARD, PERIODS };

if (require.main === module) {
  main().catch((error) => {
    console.error('ERROR', error.message);
    process.exit(1);
  });
}
