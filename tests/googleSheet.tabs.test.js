jest.mock('google-spreadsheet', () => ({ GoogleSpreadsheet: jest.fn() }));

const HEADERS = ['user_id', 'hours'];

/** A tab that already exists in the spreadsheet, with a header row that can be read and changed. */
function fakeTab(title, headerValues, overrides = {}) {
  const tab = {
    title,
    headerValues: [...headerValues],
    loadHeaderRow: jest.fn(async () => {}),
    setHeaderRow: jest.fn(async (headers) => { tab.headerValues = [...headers]; }),
    addRows: jest.fn(async () => []),
    ...overrides,
  };
  return tab;
}

/**
 * A fake spreadsheet that starts with the given tabs. Only the Google API boundary is faked.
 */
function setup(existingTabs = {}) {
  jest.resetModules();
  const doc = {
    loadInfo: jest.fn(async () => {}),
    sheetsByIndex: [],
    sheetsByTitle: { ...existingTabs },
    addSheet: jest.fn(async ({ title, headerValues }) => {
      const sheet = { title, headerValues, addRows: jest.fn(async () => {}) };
      doc.sheetsByTitle[title] = sheet;
      return sheet;
    }),
  };
  const { GoogleSpreadsheet } = require('google-spreadsheet');
  GoogleSpreadsheet.mockImplementation(() => doc);
  const { appendToTab, appendRowsToTab } = require('../lib/google-sheet/googleSheet.js');
  return { appendToTab, appendRowsToTab, doc };
}

describe('appendToTab', () => {
  test('creates the tab with its header row when it does not exist yet, then adds the row', async () => {
    const { appendToTab, doc } = setup();

    await appendToTab('sessions', HEADERS, { user_id: 'user1', hours: 1.5 });

    expect(doc.addSheet).toHaveBeenCalledWith({ title: 'sessions', headerValues: HEADERS });
    expect(doc.sheetsByTitle.sessions.addRows).toHaveBeenCalledWith([{ user_id: 'user1', hours: 1.5 }], { insert: true });
  });

  test('a tab that already exists is only written to, never created again', async () => {
    const existing = fakeTab('sessions', HEADERS);
    const { appendToTab, doc } = setup({ sessions: existing });

    await appendToTab('sessions', HEADERS, { user_id: 'user1', hours: 1 });
    await appendToTab('sessions', HEADERS, { user_id: 'user2', hours: 2 });

    expect(doc.addSheet).not.toHaveBeenCalled();
    expect(existing.addRows).toHaveBeenCalledTimes(2);
  });

  test('rows written at the same moment share one lookup, so the tab is created only once', async () => {
    const { appendToTab, doc } = setup();
    // creating a tab is slow, like the real API
    const realAdd = doc.addSheet.getMockImplementation();
    doc.addSheet.mockImplementation(async (args) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return realAdd(args);
    });

    await Promise.all([1, 2, 3].map((n) => appendToTab('sessions', HEADERS, { user_id: `user${n}`, hours: n })));

    expect(doc.addSheet).toHaveBeenCalledTimes(1);
    expect(doc.sheetsByTitle.sessions.addRows).toHaveBeenCalledTimes(3);
  });

  test('a failed attempt to create the tab is not remembered: the next row tries again', async () => {
    const { appendToTab, doc } = setup();
    const realAdd = doc.addSheet.getMockImplementation();
    doc.addSheet.mockRejectedValueOnce(new Error('temporary outage'));

    await expect(appendToTab('sessions', HEADERS, { user_id: 'user1', hours: 1 })).rejects.toThrow('temporary outage');
    doc.addSheet.mockImplementation(realAdd);
    await appendToTab('sessions', HEADERS, { user_id: 'user2', hours: 2 });

    expect(doc.addSheet).toHaveBeenCalledTimes(2);
    expect(doc.sheetsByTitle.sessions.addRows).toHaveBeenCalledWith([{ user_id: 'user2', hours: 2 }], { insert: true });
  });

  test('rows are inserted, never written over the next free row, so rows written at the same moment all survive', async () => {
    const existing = fakeTab('sessions', HEADERS);
    const { appendToTab } = setup({ sessions: existing });

    await appendToTab('sessions', HEADERS, { user_id: 'user1', hours: 1 });

    expect(existing.addRows).toHaveBeenCalledWith([{ user_id: 'user1', hours: 1 }], { insert: true });
  });

  test('hands back the row that was added, so it can be updated later', async () => {
    const added = { get: jest.fn() };
    const existing = fakeTab('members', HEADERS, { addRows: jest.fn(async () => [added]) });
    const { appendToTab } = setup({ members: existing });

    await expect(appendToTab('members', HEADERS, { user_id: 'user1' })).resolves.toBe(added);
  });

  test('a tab that exists with an older header gets the missing columns added after the ones it has', async () => {
    const old = fakeTab('members', ['user_id', 'name', 'my_own_note']);
    const { appendToTab } = setup({ members: old });

    await appendToTab('members', ['user_id', 'name', 'is_bot', 'in_server'], { user_id: 'user1', name: 'Nick', is_bot: false });

    // nothing the sheet already has is moved or removed, so rows already written keep their columns
    expect(old.setHeaderRow).toHaveBeenCalledWith(['user_id', 'name', 'my_own_note', 'is_bot', 'in_server']);
  });

  test('the header of an existing tab is checked once, and a tab that is already complete is left alone', async () => {
    const complete = fakeTab('members', ['user_id', 'name', 'is_bot']);
    const { appendToTab } = setup({ members: complete });

    await appendToTab('members', ['user_id', 'name', 'is_bot'], { user_id: 'a' });
    await appendToTab('members', ['user_id', 'name', 'is_bot'], { user_id: 'b' });

    expect(complete.setHeaderRow).not.toHaveBeenCalled();
    expect(complete.loadHeaderRow).toHaveBeenCalledTimes(1);
  });

  test('a tab that was just created already has its header, so it is not checked again', async () => {
    const { appendToTab, doc } = setup();

    await appendToTab('sessions', HEADERS, { user_id: 'user1' });

    expect(doc.sheetsByTitle.sessions.setHeaderRow).toBeUndefined();
  });

  test('several rows go in with ONE request, inserted, and the added rows are handed back in order', async () => {
    const added = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const tab = fakeTab('members', HEADERS, { addRows: jest.fn(async () => added) });
    const { appendRowsToTab } = setup({ members: tab });
    const rows = [{ user_id: 'a' }, { user_id: 'b' }, { user_id: 'c' }];

    const result = await appendRowsToTab('members', HEADERS, rows);

    expect(tab.addRows).toHaveBeenCalledTimes(1);
    expect(tab.addRows).toHaveBeenCalledWith(rows, { insert: true });
    expect(result).toBe(added);
  });

  test('adding no rows at all costs no request', async () => {
    const tab = fakeTab('members', HEADERS);
    const { appendRowsToTab, doc } = setup({ members: tab });

    await expect(appendRowsToTab('members', HEADERS, [])).resolves.toEqual([]);

    expect(tab.addRows).not.toHaveBeenCalled();
    expect(doc.addSheet).not.toHaveBeenCalled();
  });

  test('creates the tab first when it is missing, like a single row does', async () => {
    const { appendRowsToTab, doc } = setup();

    await appendRowsToTab('members', HEADERS, [{ user_id: 'a' }, { user_id: 'b' }]);

    expect(doc.addSheet).toHaveBeenCalledWith({ title: 'members', headerValues: HEADERS });
    expect(doc.sheetsByTitle.members.addRows).toHaveBeenCalledTimes(1);
  });
});
