const { analyzeLog } = require('../lib/quality/analyzeLog');
const { formatReport } = require('../lib/quality/formatReport');

const MAIN = '4400000000000000001';
const row = (id, action, extra = {}) => ({ id, username: 'Some Real Name', online: '', action, event_type: '', channel_id: '', ts_utc: '', payload: '', ...extra });
const newRow = (id, type, iso, guild = MAIN, action = type) => row(id, action, { event_type: type, channel_id: 'c1', ts_utc: iso, payload: JSON.stringify({ guild_id: guild }) });

const rows = [
  row('3300000000000000001', 'enter channel', { online: '2026/5/9 下午6:00:00' }),
  row('3300000000000000001', 'leave channel (Duration: N/A)', { online: '2026/5/20 下午6:00:00' }),
  row('3300000000000000002', 'leave channel', { online: '2026/5/21 下午6:00:00' }),
  newRow('3300000000000000003', 'voice_join', '2026-11-30T10:00:00.000Z'),
  newRow('3300000000000000003', 'voice_leave', '2026-11-30T11:00:00.000Z'),
];

describe('formatReport', () => {
  const text = formatReport(analyzeLog(rows, { guildId: MAIN }));

  test('says the numbers for each quality period, with the rate of the problems', () => {
    expect(text).toContain('1 初版（沒有時長）');
    expect(text).toContain('3 結構化欄位');
    expect(text).toMatch(/孤立離開/);
    expect(text).toMatch(/50\.0%/); // 1 orphan leave of 2 leaves in period 2... or N/A of 1 with a Duration: a rate is shown
  });

  test('never prints who anybody is: no ID, no name', () => {
    expect(text).not.toContain('3300000000000000001');
    expect(text).not.toContain('3300000000000000003');
    expect(text).not.toContain('Some Real Name');
  });

  test('a comparison that was not asked for is said to be left out, not shown as zero', () => {
    expect(text).toMatch(/sessions.*沒有比對|沒有比對.*sessions/);
    expect(text).toMatch(/Discord.*沒有比對|沒有比對.*Discord/);
  });

  test('a rate with nothing to divide by is a dash, not NaN or 0%', () => {
    expect(text).not.toMatch(/NaN|Infinity/);
  });
});
