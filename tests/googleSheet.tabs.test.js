jest.mock('google-spreadsheet', () => ({ GoogleSpreadsheet: jest.fn() }));

const HEADERS = ['user_id', 'hours'];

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
  const { appendToTab } = require('../lib/google-sheet/googleSheet.js');
  return { appendToTab, doc };
}

describe('appendToTab', () => {
  test('creates the tab with its header row when it does not exist yet, then adds the row', async () => {
    const { appendToTab, doc } = setup();

    await appendToTab('sessions', HEADERS, { user_id: 'user1', hours: 1.5 });

    expect(doc.addSheet).toHaveBeenCalledWith({ title: 'sessions', headerValues: HEADERS });
    expect(doc.sheetsByTitle.sessions.addRows).toHaveBeenCalledWith([{ user_id: 'user1', hours: 1.5 }], { insert: true });
  });

  test('a tab that already exists is only written to, never created again', async () => {
    const existing = { title: 'sessions', addRows: jest.fn(async () => {}) };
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
    const existing = { title: 'sessions', addRows: jest.fn(async () => []) };
    const { appendToTab } = setup({ sessions: existing });

    await appendToTab('sessions', HEADERS, { user_id: 'user1', hours: 1 });

    expect(existing.addRows).toHaveBeenCalledWith([{ user_id: 'user1', hours: 1 }], { insert: true });
  });

  test('hands back the row that was added, so it can be updated later', async () => {
    const added = { get: jest.fn() };
    const existing = { title: 'members', addRows: jest.fn(async () => [added]) };
    const { appendToTab } = setup({ members: existing });

    await expect(appendToTab('members', HEADERS, { user_id: 'user1' })).resolves.toBe(added);
  });
});
