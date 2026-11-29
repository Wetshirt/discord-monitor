jest.mock('../lib/google-sheet/googleSheet.js');

const NOW = new Date('2026-11-29T10:00:00.000Z');
const JOINED = '2025-01-05T08:00:00.000Z';

/** A row of the members tab: reads its values, keeps what is set on it, can be saved. */
function makeRow(values) {
  const row = {
    values: { ...values },
    get: (key) => row.values[key],
    set: jest.fn((key, value) => { row.values[key] = value; }),
    save: jest.fn(async () => {}),
  };
  return row;
}

/** A fresh copy of the module, because it remembers what it has already seen. */
function setup(rowsInSheet = []) {
  jest.resetModules();
  const sheet = require('../lib/google-sheet/googleSheet.js');
  sheet.getRowsOfTab.mockResolvedValue(rowsInSheet);
  sheet.appendToTab.mockImplementation(async (_title, _headers, row) => makeRow(row));
  // like the real thing, adding rows hands back the rows that now exist in the sheet
  sheet.appendRowsToTab.mockImplementation(async (_title, _headers, rows) => rows.map((row) => makeRow(row)));
  const { trackMember, syncRoster } = require('../lib/event-log/members.js');
  return { trackMember, syncRoster, sheet };
}

const person = (id, name, extra = {}) => ({ id, name, isBot: false, joinedAt: new Date(JOINED), ...extra });

describe('syncRoster: everyone on the server, including people who never connect', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('everybody missing from the tab is added with ONE request, bots flagged', async () => {
    const { syncRoster, sheet } = setup();

    const result = await syncRoster([person('a', 'Ann'), person('b', 'Bob'), person('bot1', 'Helper', { isBot: true })]);

    expect(sheet.appendRowsToTab).toHaveBeenCalledTimes(1);
    expect(sheet.appendRowsToTab).toHaveBeenCalledWith('members', expect.any(Array), [
      { user_id: 'a', name: 'Ann', updated_utc: NOW.toISOString(), is_bot: false, joined_utc: JOINED, in_server: true },
      { user_id: 'b', name: 'Bob', updated_utc: NOW.toISOString(), is_bot: false, joined_utc: JOINED, in_server: true },
      { user_id: 'bot1', name: 'Helper', updated_utc: NOW.toISOString(), is_bot: true, joined_utc: JOINED, in_server: true },
    ]);
    expect(result).toEqual({ added: 3, updated: 0, left: 0 });
  });

  test('running it again with the same server writes nothing at all', async () => {
    const { syncRoster, sheet } = setup();
    const roster = [person('a', 'Ann'), person('b', 'Bob')];

    await syncRoster(roster);
    sheet.appendRowsToTab.mockClear();
    const again = await syncRoster(roster);

    expect(sheet.appendRowsToTab).not.toHaveBeenCalled();
    expect(again).toEqual({ added: 0, updated: 0, left: 0 });
    expect(sheet.getRowsOfTab).toHaveBeenCalledTimes(1);
  });

  test('somebody who is already in the tab (seen in voice) gets the new columns filled in, not a second row', async () => {
    const seenInVoice = makeRow({ user_id: 'a', name: 'Ann', updated_utc: 'earlier' }); // the three columns of before
    const { syncRoster, sheet } = setup([seenInVoice]);

    const result = await syncRoster([person('a', 'Ann')]);

    expect(sheet.appendRowsToTab).not.toHaveBeenCalled();
    expect(seenInVoice.set).toHaveBeenCalledWith('in_server', true);
    expect(seenInVoice.set).toHaveBeenCalledWith('is_bot', false); // written out, not left blank
    expect(seenInVoice.set).toHaveBeenCalledWith('joined_utc', JOINED);
    expect(seenInVoice.set).toHaveBeenCalledWith('updated_utc', NOW.toISOString());
    expect(seenInVoice.set).not.toHaveBeenCalledWith('name', expect.anything()); // the name is the same
    expect(seenInVoice.save).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ added: 0, updated: 1, left: 0 });
  });

  test('a new name on the server is written into the existing row', async () => {
    const row = makeRow({ user_id: 'a', name: 'Old', is_bot: 'FALSE', joined_utc: JOINED, in_server: 'TRUE' });
    const { syncRoster } = setup([row]);

    await syncRoster([person('a', 'New')]);

    expect(row.set).toHaveBeenCalledWith('name', 'New');
    expect(row.save).toHaveBeenCalledTimes(1);
  });

  test('somebody who is no longer on the server is kept and marked as gone, once', async () => {
    const row = makeRow({ user_id: 'gone', name: 'Gone', is_bot: 'FALSE', joined_utc: JOINED, in_server: 'TRUE' });
    const { syncRoster } = setup([row]);

    const first = await syncRoster([person('a', 'Ann')]);
    const second = await syncRoster([person('a', 'Ann')]);

    expect(row.set).toHaveBeenCalledWith('in_server', false);
    expect(row.save).toHaveBeenCalledTimes(1);
    expect(first.left).toBe(1);
    expect(second.left).toBe(0);
  });

  test('somebody who comes back is marked as being on the server again', async () => {
    const row = makeRow({ user_id: 'a', name: 'Ann', is_bot: 'FALSE', joined_utc: JOINED, in_server: 'FALSE' });
    const { syncRoster } = setup([row]);

    await syncRoster([person('a', 'Ann')]);

    expect(row.set).toHaveBeenCalledWith('in_server', true);
  });

  test('a join date the sheet shows in its own format does not make every start rewrite the row', async () => {
    const row = makeRow({ user_id: 'a', name: 'Ann', is_bot: 'FALSE', joined_utc: '2025/1/5 下午 4:00:00', in_server: 'TRUE' });
    const { syncRoster } = setup([row]);

    const result = await syncRoster([person('a', 'Ann')]);

    expect(row.save).not.toHaveBeenCalled();
    expect(result.updated).toBe(0);
  });

  test('a failing sheet is reported, never thrown, and the next sync tries again', async () => {
    const { syncRoster, sheet } = setup();
    sheet.appendRowsToTab.mockRejectedValueOnce(new Error('quota exceeded'));
    const roster = [person('a', 'Ann')];

    await expect(syncRoster(roster)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('quota exceeded'));

    await expect(syncRoster(roster)).resolves.toEqual({ added: 1, updated: 0, left: 0 });
  });

  test('somebody seen in voice at the same moment is not added a second time', async () => {
    const { syncRoster, trackMember, sheet } = setup();

    await Promise.all([syncRoster([person('a', 'Ann')]), trackMember('a', 'Ann')]);

    const bulk = sheet.appendRowsToTab.mock.calls.flatMap((call) => call[2]).filter((r) => r.user_id === 'a');
    const single = sheet.appendToTab.mock.calls.filter((call) => call[2].user_id === 'a');
    expect(bulk.length + single.length).toBe(1);
  });
});

describe('one member at a time: joining and leaving the server', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('somebody who joins is added, and nobody else in the tab is touched or marked as gone', async () => {
    const other = makeRow({ user_id: 'other', name: 'Other', is_bot: 'FALSE', joined_utc: JOINED, in_server: 'TRUE' });
    const sheetSetup = setup([other]);
    const { upsertMember, sheet } = { ...sheetSetup, upsertMember: require('../lib/event-log/members.js').upsertMember };

    await upsertMember(person('new', 'Newcomer'));

    expect(sheet.appendRowsToTab).toHaveBeenCalledWith('members', expect.any(Array), [
      expect.objectContaining({ user_id: 'new', name: 'Newcomer', in_server: true }),
    ]);
    expect(other.save).not.toHaveBeenCalled();
  });

  test('somebody who joins again is marked as being on the server, instead of getting a second row', async () => {
    const row = makeRow({ user_id: 'a', name: 'Ann', is_bot: 'FALSE', joined_utc: JOINED, in_server: 'FALSE' });
    const { sheet } = setup([row]);
    const { upsertMember } = require('../lib/event-log/members.js');

    await upsertMember(person('a', 'Ann'));

    expect(sheet.appendRowsToTab).not.toHaveBeenCalled();
    expect(row.set).toHaveBeenCalledWith('in_server', true);
  });

  test('somebody who leaves is kept and marked as gone, once', async () => {
    const row = makeRow({ user_id: 'a', name: 'Ann', is_bot: 'FALSE', joined_utc: JOINED, in_server: 'TRUE' });
    setup([row]);
    const { markMemberLeft } = require('../lib/event-log/members.js');

    await markMemberLeft('a');
    await markMemberLeft('a');

    expect(row.set).toHaveBeenCalledWith('in_server', false);
    expect(row.save).toHaveBeenCalledTimes(1);
  });

  test('somebody nobody ever recorded leaves without anything being written', async () => {
    const { sheet } = setup();
    const { markMemberLeft } = require('../lib/event-log/members.js');

    await markMemberLeft('stranger');

    expect(sheet.appendToTab).not.toHaveBeenCalled();
    expect(sheet.appendRowsToTab).not.toHaveBeenCalled();
  });

  test('a failing sheet is reported, never thrown', async () => {
    const row = makeRow({ user_id: 'a', name: 'Ann', in_server: 'TRUE' });
    row.save.mockRejectedValueOnce(new Error('quota exceeded'));
    setup([row]);
    const { markMemberLeft } = require('../lib/event-log/members.js');

    await expect(markMemberLeft('a')).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('quota exceeded'));
  });
});

describe('after a failed write the sheet is read afresh, not trusted from memory', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('a mark as gone that failed to save is tried again, instead of being forgotten', async () => {
    const stored = { user_id: 'a', name: 'Ann', in_server: 'TRUE' };
    // the sheet still says TRUE after the failed save, whatever the row object was told meanwhile
    const rowOnFirstRead = makeRow(stored);
    rowOnFirstRead.save.mockRejectedValueOnce(new Error('quota exceeded'));
    const rowOnSecondRead = makeRow(stored);
    const { sheet } = setup();
    sheet.getRowsOfTab.mockResolvedValueOnce([rowOnFirstRead]).mockResolvedValueOnce([rowOnSecondRead]);
    const { markMemberLeft } = require('../lib/event-log/members.js');

    await markMemberLeft('a'); // fails to save
    await markMemberLeft('a'); // must try again

    expect(rowOnSecondRead.save).toHaveBeenCalledTimes(1);
  });

  test('a roster sync that failed half way starts again from what the sheet really holds', async () => {
    const row = makeRow({ user_id: 'a', name: 'Old', is_bot: 'FALSE', joined_utc: JOINED, in_server: 'TRUE' });
    row.save.mockRejectedValueOnce(new Error('quota exceeded'));
    const fresh = makeRow({ user_id: 'a', name: 'Old', is_bot: 'FALSE', joined_utc: JOINED, in_server: 'TRUE' });
    const { sheet, syncRoster } = setup();
    sheet.getRowsOfTab.mockResolvedValueOnce([row]).mockResolvedValueOnce([fresh]);

    await syncRoster([person('a', 'New')]); // fails to save the new name
    await syncRoster([person('a', 'New')]); // must write it now

    expect(fresh.set).toHaveBeenCalledWith('name', 'New');
    expect(fresh.save).toHaveBeenCalledTimes(1);
  });
});
