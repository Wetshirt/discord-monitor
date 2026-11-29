const { buildSessionRow, SESSION_COLUMNS } = require('../lib/event-log/sessionRow');

const base = {
  userId: 'user1',
  name: 'Nick',
  session: { startedAt: new Date('2026-11-29T10:00:00.000Z'), startChannelId: 'channel-A', moves: 1, approx: false },
  endedAt: new Date('2026-11-29T10:12:00.000Z'),
  endChannelId: 'channel-B',
  endedBy: 'leave',
};

describe('buildSessionRow', () => {
  test('turns one stay into one row, with the time in UTC and the local date, weekday and hour next to it', () => {
    expect(buildSessionRow(base)).toEqual({
      user_id: 'user1',
      name: 'Nick',
      start_utc: '2026-11-29T10:00:00.000Z',
      end_utc: '2026-11-29T10:12:00.000Z',
      start_channel_id: 'channel-A',
      end_channel_id: 'channel-B',
      moves: 1,
      hours: 0.2,
      approx: false,
      ended_by: 'leave',
      date: '2026-11-29',
      weekday: '週日',
      hour: 18,
    });
  });

  test('every column of the tab is filled, and nothing else is added', () => {
    expect(Object.keys(buildSessionRow(base))).toEqual(SESSION_COLUMNS);
  });

  test('the local date, weekday and hour follow Taipei time, also across midnight', () => {
    const row = buildSessionRow({
      ...base,
      session: { ...base.session, startedAt: new Date('2026-11-29T17:30:00.000Z') }, // 01:30 on Monday in Taipei
      endedAt: new Date('2026-11-29T18:00:00.000Z'),
    });

    expect(row).toMatchObject({ date: '2026-11-30', weekday: '週一', hour: 1, hours: 0.5 });
  });

  test('keeps the approximate flag and the reason the session ended', () => {
    const row = buildSessionRow({ ...base, session: { ...base.session, approx: true }, endedBy: 'bot_shutdown' });

    expect(row).toMatchObject({ approx: true, ended_by: 'bot_shutdown' });
  });

  test('hours is a plain number that can be summed, kept precise for short stays', () => {
    const row = buildSessionRow({ ...base, endedAt: new Date('2026-11-29T10:01:40.000Z') }); // 100 seconds

    expect(row.hours).toBe(0.0278);
  });

  test('a session whose start instant is unknown cannot be placed in time, so no row is made', () => {
    expect(buildSessionRow({ ...base, session: { ...base.session, startedAt: undefined } })).toBeNull();
  });
});
