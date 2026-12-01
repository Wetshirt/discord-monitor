const googleSheet = require('../lib/google-sheet/googleSheet.js');
const { readLogRows, readSessionRows } = require('../lib/quality/readLog');

jest.mock('../lib/google-sheet/googleSheet.js');

// every function of googleSheet.js that changes something, or could (ensureTab creates a tab)
const WRITERS = ['updateRow', 'createLoggingInfo', 'appendToTab', 'appendRowsToTab', 'getRowsOfTab', 'updateConfig'];

/**
 * A tab that can be read and nothing else: touching any other member throws, so a write (addRow,
 * setHeaderRow, delete, save...) cannot slip by unnoticed.
 */
function readOnlyTab(headerValues, values) {
  const allowed = {
    title: 'a tab',
    headerValues,
    getRows: async () => values.map((v) => ({ get: (header) => v[header] })),
  };
  return new Proxy(allowed, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then') return undefined; // a promise check, not a use of the tab
      throw new Error(`the check touched "${String(prop)}" of a tab: it must only read`);
    },
  });
}

describe('reading the sheet for the quality check', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  test('the log tab (the second one) is read as plain rows keyed by header; an empty cell is an empty text', async () => {
    googleSheet.getSheet.mockResolvedValue(readOnlyTab(['id', 'online', 'action', 'ts_utc'], [
      { id: '3300000000000000001', online: '2026/11/29 下午6:36:11', action: 'enter channel', ts_utc: undefined },
    ]));

    const rows = await readLogRows();

    expect(googleSheet.getSheet).toHaveBeenCalledWith(1);
    expect(rows).toEqual([{ id: '3300000000000000001', online: '2026/11/29 下午6:36:11', action: 'enter channel', ts_utc: '' }]);
  });

  test('the sessions tab is read when it is there, and when it is not the answer is null: it is not created', async () => {
    googleSheet.getSheetByName.mockResolvedValueOnce(readOnlyTab(['user_id', 'start_utc'], [{ user_id: 'a', start_utc: 'x' }]));
    expect(await readSessionRows()).toEqual([{ user_id: 'a', start_utc: 'x' }]);

    googleSheet.getSheetByName.mockResolvedValueOnce(undefined);
    expect(await readSessionRows()).toBeNull();
    expect(googleSheet.getSheetByName).toHaveBeenCalledWith('sessions');
  });

  test('nothing is written: none of the writing functions is called, and a tab is only ever read', async () => {
    googleSheet.getSheet.mockResolvedValue(readOnlyTab(['id'], [{ id: 'a' }]));
    googleSheet.getSheetByName.mockResolvedValue(readOnlyTab(['user_id'], [{ user_id: 'a' }]));

    await readLogRows();
    await readSessionRows();

    for (const name of WRITERS) expect(googleSheet[name]).not.toHaveBeenCalled();
  });
});
