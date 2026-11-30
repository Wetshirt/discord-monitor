const { execFileSync } = require('child_process');

// The pulled messages are what people wrote: they must never be committed by accident.
describe('the folder the history is pulled into', () => {
  test.each([
    'data/history/messages/2200000000000000001.jsonl',
    'data/history/exclude-ids.txt',
  ])('git ignores %s', (file) => {
    // exits with 0 when the path is ignored, with 1 when it is not
    expect(() => execFileSync('git', ['check-ignore', '-q', file], { stdio: 'ignore' })).not.toThrow();
  });
});
