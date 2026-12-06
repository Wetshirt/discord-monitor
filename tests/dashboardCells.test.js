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
  const cells = buildCells({ log: '事件 log', now });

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

  test('formulas read the tabs by their names, so the bot position rule is never involved', () => {
    const all = JSON.stringify(cells);

    expect(all).toContain('\'事件 log\'!');
    expect(all).toContain('\'sessions\'!');
    expect(all).toContain('\'members\'!');
  });

  test('a log tab with a quote in its name still gives formulas that parse', () => {
    const odd = buildCells({ log: 'Bob\'s log', now });

    expect(JSON.stringify(odd.calendar[0])).toContain('\'Bob\'\'s log\'!');
  });

  describe('attendance is coming in, nothing else (#71)', () => {
    const dayCell = cells.calendar[0][2]; // the first day of the first person

    test('a day is marked only by a row of the event log that says somebody came in', () => {
      expect(dayCell).toContain('COUNTIFS(\'事件 log\'!$A:$A,$AJ33,\'事件 log\'!$D:$D,"enter channel",');
    });

    test('the connections tab is not read for attendance at all: it has a row for leaving too', () => {
      expect(JSON.stringify(cells)).not.toContain('連線時間');
    });

    test('the number of days a person came is counted from the same rows', () => {
      expect(cells.daysPerPerson[0][0]).toContain('\'事件 log\'!D2:D="enter channel"');
    });

    test('the months on offer start at the oldest time somebody came in', () => {
      expect(cells.monthList[0][0]).toContain('MINIFS(\'事件 log\'!C2:C,\'事件 log\'!D2:D,"enter channel")');
    });
  });

  test('every calculated cell is a formula, and nothing that is meant as text is one by accident', () => {
    const formulas = [...cells.calendar.flat(), ...cells.helpers.flat(), ...cells.ranking.flat(), ...cells.sortedIds.flat()];
    formulas.forEach((cell) => expect(String(cell).startsWith('=')).toBe(true));
    // the labels people read are plain text
    [...cells.calHeader[0].slice(0, 2), ...cells.controls.flat()].forEach((cell) => expect(String(cell).startsWith('=')).toBe(false));
  });
});
