const { datasetVersion } = require('../lib/analytics/datasetVersion');

const ev = (userId, type, iso, extra = {}) => ({ userId, type, at: new Date(iso), structured: true, channelId: 'c1', guildId: 'g1', approx: false, durationText: null, ...extra });

describe('datasetVersion', () => {
  const events = [ev('a', 'voice_join', '2026-11-30T10:00:00Z'), ev('a', 'voice_leave', '2026-11-30T11:00:00Z')];

  test('the same events give the same version, whatever order the rows came in', () => {
    expect(datasetVersion(events)).toBe(datasetVersion([...events].reverse()));
    expect(datasetVersion(events)).toMatch(/^[0-9a-f]{12}$/);
  });

  test('a different set of events gives a different version: a new event, or an event that moved in time', () => {
    const more = [...events, ev('b', 'voice_join', '2026-12-01T10:00:00Z')];
    const moved = [events[0], ev('a', 'voice_leave', '2026-11-30T11:00:01Z')];

    expect(datasetVersion(more)).not.toBe(datasetVersion(events));
    expect(datasetVersion(moved)).not.toBe(datasetVersion(events));
  });

  test('the version is a hash that holds no user ID, and no events at all still give a version', () => {
    const person = '3300000000000000001';

    expect(datasetVersion([ev(person, 'voice_join', '2026-11-30T10:00:00Z')])).not.toContain(person.slice(0, 6));
    expect(datasetVersion([])).toMatch(/^[0-9a-f]{12}$/);
  });
});
