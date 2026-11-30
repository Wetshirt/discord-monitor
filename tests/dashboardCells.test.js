const { buildCells, ROW, CALENDAR_ROWS, ROSTER_ROWS } = require('../scripts/build-dashboard');
const { quoteTab, columnLetter } = require('../scripts/lib/sheetsApi');

describe('sheet helpers', () => {
  test('column letters count like a spreadsheet does', () => {
    expect([1, 26, 27, 33, 52, 54].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'AG', 'AZ', 'BB']);
  });

  test('a tab name is quoted for a formula, a quote inside it doubled', () => {
    expect(quoteTab('sessions')).toBe('\'sessions\'');
    expect(quoteTab('Bob\'s log')).toBe('\'Bob\'\'s log\'');
  });
});

describe('the cells of the dashboard', () => {
  const now = new Date('2026-11-29T10:00:00.000Z');
  const cells = buildCells({ first: '連線時間', now });

  test('the calendar has a row for each place on the page: a name, a total, and 31 days', () => {
    expect(cells.calendar).toHaveLength(CALENDAR_ROWS);
    cells.calendar.forEach((row) => expect(row).toHaveLength(2 + 31));
    expect(cells.calHeader[0]).toHaveLength(2 + 31);
    expect(cells.sortedIds).toHaveLength(CALENDAR_ROWS);
  });

  test('the ranking has a row for each place between its header and its last row, a name and the hours', () => {
    expect(cells.ranking).toHaveLength(ROW.rankLast - ROW.rankFirst + 1);
    cells.ranking.forEach((row) => expect(row).toHaveLength(2));
  });

  test('the helper columns cover as many members as the members tab is read for', () => {
    expect(cells.helpers).toHaveLength(ROSTER_ROWS);
    cells.helpers.forEach((row) => expect(row).toHaveLength(5));
    expect(cells.names).toHaveLength(ROSTER_ROWS);
  });

  test('the month dropdown starts out on the month the dashboard was built in, as plain text', () => {
    expect(cells.month).toEqual([['月份', '2026 年 11 月']]);
  });

  test('formulas read the first tab by its name, so the bot position rule is never involved', () => {
    const all = JSON.stringify(cells);

    expect(all).toContain('\'連線時間\'!');
    expect(all).toContain('\'sessions\'!');
    expect(all).toContain('\'members\'!');
  });

  test('a first tab with a quote in its name still gives formulas that parse', () => {
    const odd = buildCells({ first: 'Bob\'s log', now });

    expect(JSON.stringify(odd.calendar[0])).toContain('\'Bob\'\'s log\'!');
  });

  test('every calculated cell is a formula, and nothing that is meant as text is one by accident', () => {
    const formulas = [...cells.calendar.flat(), ...cells.helpers.flat(), ...cells.ranking.flat(), ...cells.sortedIds.flat()];
    formulas.forEach((cell) => expect(String(cell).startsWith('=')).toBe(true));
    // the labels people read are plain text
    [...cells.calHeader[0].slice(0, 2), ...cells.controls.flat()].forEach((cell) => expect(String(cell).startsWith('=')).toBe(false));
  });
});
