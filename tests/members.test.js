jest.mock('../lib/google-sheet/googleSheet.js');

const NOW = new Date('2026-11-29T10:00:00.000Z');

function makeRow(userId, name) {
  const values = { user_id: userId, name };
  return { get: (key) => values[key], set: jest.fn((key, value) => { values[key] = value; }), save: jest.fn(async () => {}) };
}

/** A fresh copy of the module, because it remembers what it has already seen. */
function setup(rowsInSheet = []) {
  jest.resetModules();
  const sheet = require('../lib/google-sheet/googleSheet.js');
  sheet.getRowsOfTab.mockResolvedValue(rowsInSheet);
  sheet.appendToTab.mockResolvedValue();
  const { trackMember } = require('../lib/event-log/members.js');
  return { trackMember, sheet };
}

describe('trackMember', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('a member the tab has never seen is added once, and not again while the name stays the same', async () => {
    const { trackMember, sheet } = setup();

    await trackMember('user1', 'Nick');
    await trackMember('user1', 'Nick');
    await trackMember('user1', 'Nick');

    expect(sheet.appendToTab).toHaveBeenCalledTimes(1);
    expect(sheet.appendToTab).toHaveBeenCalledWith('members', expect.any(Array), {
      user_id: 'user1',
      name: 'Nick',
      updated_utc: '2026-11-29T10:00:00.000Z',
    });
    // the tab is read once for the whole run, not once per call
    expect(sheet.getRowsOfTab).toHaveBeenCalledTimes(1);
  });

  test('a member that is already in the tab with the same name causes no write at all', async () => {
    const { trackMember, sheet } = setup([makeRow('user1', 'Nick')]);

    await trackMember('user1', 'Nick');

    expect(sheet.appendToTab).not.toHaveBeenCalled();
  });

  test('a changed name updates the existing row instead of adding a second one', async () => {
    const row = makeRow('user1', 'Old');
    const { trackMember, sheet } = setup([row]);

    await trackMember('user1', 'New');
    await trackMember('user1', 'New');

    expect(sheet.appendToTab).not.toHaveBeenCalled();
    expect(row.set).toHaveBeenCalledWith('name', 'New');
    expect(row.set).toHaveBeenCalledWith('updated_utc', '2026-11-29T10:00:00.000Z');
    expect(row.save).toHaveBeenCalledTimes(1);
  });

  test('a missing name never overwrites a good one, and never creates a row', async () => {
    const row = makeRow('user1', 'Nick');
    const { trackMember, sheet } = setup([row]);

    await trackMember('user1', 'Unknown');
    await trackMember('user1', '');
    await trackMember('user1', undefined);
    await trackMember('user2', 'Unknown');

    expect(row.save).not.toHaveBeenCalled();
    expect(sheet.appendToTab).not.toHaveBeenCalled();
  });

  test('calls at the same moment for the same new member add it only once', async () => {
    const { trackMember, sheet } = setup();
    sheet.getRowsOfTab.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve([]), 20)));

    const all = Promise.all([trackMember('user1', 'Nick'), trackMember('user1', 'Nick'), trackMember('user1', 'Nick')]);
    await jest.advanceTimersByTimeAsync(50);
    await all;

    expect(sheet.appendToTab).toHaveBeenCalledTimes(1);
  });

  test('a failing sheet is reported, never thrown, and is tried again later', async () => {
    const { trackMember, sheet } = setup();
    sheet.getRowsOfTab.mockRejectedValueOnce(new Error('network down'));

    await expect(trackMember('user1', 'Nick')).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('network down'));

    await trackMember('user1', 'Nick'); // the sheet is back
    expect(sheet.appendToTab).toHaveBeenCalledTimes(1);
  });

  test('a member added during this run can be renamed later through the row that was added', async () => {
    const { trackMember, sheet } = setup();
    const addedRow = makeRow('user1', 'Nick');
    sheet.appendToTab.mockResolvedValue(addedRow);

    await trackMember('user1', 'Nick');
    await trackMember('user1', 'Nick (new)');

    expect(sheet.appendToTab).toHaveBeenCalledTimes(1);
    expect(addedRow.set).toHaveBeenCalledWith('name', 'Nick (new)');
    expect(addedRow.save).toHaveBeenCalledTimes(1);
  });

  test('a failed write is forgotten, so the same name is written on the next call', async () => {
    const { trackMember, sheet } = setup();
    sheet.appendToTab.mockRejectedValueOnce(new Error('quota exceeded'));

    await trackMember('user1', 'Nick'); // fails, reported
    await trackMember('user1', 'Nick'); // tried again

    expect(sheet.appendToTab).toHaveBeenCalledTimes(2);
  });

  test('a failed rename is forgotten too, so it is saved on the next call', async () => {
    const row = makeRow('user1', 'Old');
    row.save.mockRejectedValueOnce(new Error('quota exceeded'));
    const { trackMember } = setup([row]);

    await trackMember('user1', 'New'); // save fails
    await trackMember('user1', 'New'); // saved now

    expect(row.save).toHaveBeenCalledTimes(2);
  });
});
