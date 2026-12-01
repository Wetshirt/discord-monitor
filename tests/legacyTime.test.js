const { parseTaipeiTime } = require('../lib/quality/legacyTime');

describe('parseTaipeiTime', () => {
  test.each([
    ['2026/11/29 下午6:36:11', '2026-11-29T10:36:11.000Z'], // what the bot wrote (no space after 下午)
    ['2026/11/29 下午 6:36:11', '2026-11-29T10:36:11.000Z'], // what Google Sheets turns it into
    ['2026/5/10 上午12:05:00', '2026-05-09T16:05:00.000Z'], // just after midnight in Taipei is the day before in UTC
    ['2026/5/10 下午12:05:00', '2026-05-10T04:05:00.000Z'], // noon is 下午12
    ['2026/11/29 18:36:11', '2026-11-29T10:36:11.000Z'], // 24-hour text
  ])('%s is the Taipei time %s in UTC, whatever time zone this computer is in', (text, utc) => {
    expect(parseTaipeiTime(text).toISOString()).toBe(utc);
  });

  test.each([[''], [undefined], [null], ['yesterday'], ['2026/13/45 下午6:00:00']])('%p cannot be read, and says so instead of guessing', (text) => {
    expect(parseTaipeiTime(text)).toBeNull();
  });
});
