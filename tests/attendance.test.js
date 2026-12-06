const { joinDays, dateOfSerial } = require('../scripts/lib/attendance');

describe('dateOfSerial', () => {
  test('is the calendar date of the cell, which the sheet already keeps in its own (Taipei) time', () => {
    expect(dateOfSerial(46000.99)).toBe(dateOfSerial(46000.0));
    expect(dateOfSerial(46001.0)).not.toBe(dateOfSerial(46000.99));
    expect(dateOfSerial(25569)).toBe('1970-01-01');
  });
});

describe('joinDays', () => {
  // a log row as the sheet gives it: id, username, online (a date-time), action
  const row = (id, day, action) => [id, 'a name', day, action];

  test('only the day somebody came in counts: the leave after midnight does not make the next day count', () => {
    const rows = [
      row('a', 46000 + 23 / 24, 'enter channel'), // evening of one day
      row('a', 46001 + 0.5 / 24, 'leave channel (Duration: 1 小時 30 分鐘 0 秒)'), // half past midnight, the next day
    ];

    expect(joinDays(rows)).toEqual([{ id: 'a', date: dateOfSerial(46000) }]);
  });

  test('coming in again the next day counts that day too', () => {
    const rows = [row('a', 46000.9, 'enter channel'), row('a', 46001.02, 'leave channel'), row('a', 46001.8, 'enter channel')];

    expect(joinDays(rows).map((d) => d.date)).toEqual([dateOfSerial(46000), dateOfSerial(46001)]);
  });

  test('a message, a reaction or a bot restart is not coming in', () => {
    const rows = [row('a', 46000.5, 'message'), row('a', 46000.5, '👍'), row('a', 46000.5, 'session restored: bot restarted')];

    expect(joinDays(rows)).toEqual([]);
  });

  test('a row whose time is not a date-time is left out, as the formulas leave it out', () => {
    expect(joinDays([row('a', '2026/12/6 下午11:00:00', 'enter channel'), row('a', '', 'enter channel'), ['', 'x', 46000.5, 'enter channel']])).toEqual([]);
  });

  test('ids are text: a long Discord ID is not turned into a number', () => {
    expect(joinDays([row('3300000000000000001', 46000.5, 'enter channel')])[0].id).toBe('3300000000000000001');
  });
});
