const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { saveResult } = require('../lib/analytics/saveResult');
const { describeResult } = require('../lib/analytics/describeResult');
const { runActivityTrend } = require('../lib/analytics/runActivityTrend');

const MAIN = '4400000000000000001';
const row = (id, type, iso, action = type) => ({
  id, username: 'Some Real Name', online: '', action, event_type: type, channel_id: 'c1', ts_utc: iso, payload: JSON.stringify({ guild_id: MAIN }),
});
const result = runActivityTrend([
  row('3300000000000000001', 'voice_join', '2026-11-30T10:00:00.000Z'),
  row('3300000000000000002', 'msg_create', '2026-12-01T10:00:00.000Z', 'message'),
], { guildId: MAIN, generatedAt: new Date('2026-12-02T00:00:00Z') });

describe('saveResult', () => {
  let dir;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'analytics-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  test('writes the result as <research id>.json, readable back exactly as it was', () => {
    const file = saveResult(path.join(dir, 'analytics'), result);

    expect(path.basename(file)).toBe(`${result.research_id}.json`);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(result);
  });

  test('saving the same result again writes the same file: nothing piles up', () => {
    saveResult(path.join(dir, 'analytics'), result);
    saveResult(path.join(dir, 'analytics'), result);

    expect(fs.readdirSync(path.join(dir, 'analytics'))).toHaveLength(1);
  });

  test('the folder it is saved into is ignored by git: a result holds user IDs', () => {
    expect(() => execFileSync('git', ['check-ignore', '-q', 'data/analytics/activity-trend-v1-abc123def456.json'], { stdio: 'ignore' })).not.toThrow();
  });
});

describe('describeResult', () => {
  const text = describeResult(result);

  test('says what the result is, over what time, how much data, and how far to trust it', () => {
    expect(text).toContain(result.research_id);
    expect(text).toContain('2026-11-30');
    expect(text).toMatch(/加入 1/);
    expect(text).toMatch(/限制/);
  });

  test('prints no ID and no name: the people are only in the saved file', () => {
    expect(text).not.toContain('3300000000000000001');
    expect(text).not.toContain('Some Real Name');
  });
});
