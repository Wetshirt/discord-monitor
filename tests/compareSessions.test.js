const { compareSessions } = require('../lib/quality/compareSessions');

const at = (minutes, seconds = 0, ms = 0) => new Date(Date.UTC(2026, 10, 30, 10, minutes, seconds, ms));
const ev = (userId, type, when, extra = {}) => ({
  userId, type, at: when, structured: true, channelId: 'c1', guildId: 'g1', approx: false, durationText: null, ...extra,
});
const row = (userId, start, end) => ({ user_id: userId, start_utc: start.toISOString(), end_utc: end.toISOString() });

describe('compareSessions', () => {
  const stay = [ev('a', 'voice_join', at(1, 0, 123)), ev('a', 'voice_leave', at(5, 30, 456))];

  test('a stay the events describe and the sessions tab holds is matched', () => {
    const result = compareSessions(stay, [row('a', at(1, 0, 123), at(5, 30, 456))]);

    expect(result).toEqual(expect.objectContaining({ fromEvents: 1, inTab: 1, matched: 1, missingInTab: 0, extraInTab: 0 }));
  });

  test('a stay the events describe but the tab does not hold is a row that was lost', () => {
    expect(compareSessions(stay, [])).toEqual(expect.objectContaining({ fromEvents: 1, matched: 0, missingInTab: 1 }));
  });

  test('a row in the tab that no events explain is extra', () => {
    expect(compareSessions([], [row('a', at(1), at(2))])).toEqual(expect.objectContaining({ extraInTab: 1, matched: 0 }));
  });

  test('a stay cut by the bot stopping is two stays, as it is in the tab', () => {
    const events = [
      ev('a', 'voice_join', at(1)), ev('a', 'session_interrupted', at(3)),
      ev('a', 'session_restored', at(4)), ev('a', 'voice_leave', at(9)),
    ];

    const result = compareSessions(events, [row('a', at(1), at(3)), row('a', at(4), at(9))]);

    expect(result).toEqual(expect.objectContaining({ fromEvents: 2, matched: 2, missingInTab: 0, extraInTab: 0 }));
  });

  test('a leave nobody saw the join of makes no stay, and a join that was never left makes none either', () => {
    const events = [ev('a', 'voice_leave', at(1)), ev('b', 'voice_join', at(2))];

    expect(compareSessions(events, [])).toEqual(expect.objectContaining({ fromEvents: 0, missingInTab: 0 }));
  });

  test('rows from before the structured fields are not compared: the tab did not exist then', () => {
    const legacy = [ev('a', 'voice_join', at(1), { structured: false }), ev('a', 'voice_leave', at(2), { structured: false })];

    expect(compareSessions(legacy, [])).toEqual(expect.objectContaining({ fromEvents: 0, missingInTab: 0 }));
  });

  test('the same two people with the same times are not matched against each other twice', () => {
    const events = [ev('a', 'voice_join', at(1)), ev('a', 'voice_leave', at(2))];
    const one = row('a', at(1), at(2));

    expect(compareSessions(events, [one, one])).toEqual(expect.objectContaining({ matched: 1, extraInTab: 1 }));
  });

  test('times that Google Sheets turned into Taipei time text still match: the tab is read the way it is shown', () => {
    const events = [ev('a', 'voice_join', at(1)), ev('a', 'voice_leave', at(5))];
    // 10:01:00 and 10:05:00 UTC are 18:01:00 and 18:05:00 in Taipei
    const reformatted = [{ user_id: 'a', start_utc: '2026/11/30 下午 6:01:00', end_utc: '2026/11/30 下午 6:05:00' }];

    expect(compareSessions(events, reformatted)).toEqual(expect.objectContaining({ matched: 1, unreadableRows: 0 }));
  });

  test('a row whose times cannot be read is counted on its own, not as a lost or an extra row', () => {
    const events = [ev('a', 'voice_join', at(1)), ev('a', 'voice_leave', at(2))];
    const broken = [{ user_id: 'a', start_utc: 'soon', end_utc: '' }];

    expect(compareSessions(events, broken)).toEqual(expect.objectContaining({ unreadableRows: 1, extraInTab: 0, inTab: 1 }));
  });

  test('stays that ended before the first row of the tab are not compared: the tab did not exist yet, so nothing was lost', () => {
    const events = [
      ev('a', 'voice_join', at(1)), ev('a', 'voice_leave', at(2)), // before the tab existed
      ev('a', 'voice_join', at(10)), ev('a', 'voice_leave', at(12)),
    ];

    const result = compareSessions(events, [row('a', at(10), at(12))]);

    expect(result).toEqual(expect.objectContaining({ beforeTab: 1, fromEvents: 1, matched: 1, missingInTab: 0 }));
  });

  test('with an empty tab there is no way to tell when it began, so every stay counts as lost', () => {
    const events = [ev('a', 'voice_join', at(1)), ev('a', 'voice_leave', at(2))];

    expect(compareSessions(events, [])).toEqual(expect.objectContaining({ beforeTab: 0, missingInTab: 1 }));
  });
});
