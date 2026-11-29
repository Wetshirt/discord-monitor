jest.mock('google-spreadsheet', () => ({ GoogleSpreadsheet: jest.fn() }));

const LEGACY_HEADERS = ['id', 'username', 'online', 'action'];
const STRUCTURED_HEADERS = ['event_type', 'channel_id', 'ts_utc', 'payload'];

const structured = {
  event_type: 'voice_join',
  channel_id: 'channel-A',
  ts_utc: '2026-05-09T08:00:00.000Z',
  payload: '{"guild_id":"guild-1"}',
};

/**
 * Build a fake log worksheet (index 1) and load a fresh copy of the module under test.
 * Only the Google API boundary is faked; the sheet keeps its own header state like the real one.
 */
function setup(initialHeaders) {
  jest.resetModules();
  const logSheet = {
    headerValues: [...initialHeaders],
    loadHeaderRow: jest.fn(async () => {}),
    setHeaderRow: jest.fn(async (headers) => {
      logSheet.headerValues = [...headers];
    }),
    addRows: jest.fn(async () => {}),
  };
  const { GoogleSpreadsheet } = require('google-spreadsheet');
  const firstSheet = { addRows: jest.fn(async () => {}) };
  const doc = {
    loadInfo: jest.fn(async () => {}),
    sheetsByIndex: [firstSheet, logSheet],
    sheetsByTitle: {},
  };
  GoogleSpreadsheet.mockImplementation(() => doc);
  const { createLoggingInfo, updateRow, getConfig } = require('../lib/google-sheet/googleSheet.js');
  return { createLoggingInfo, updateRow, getConfig, logSheet, firstSheet, doc };
}

describe('createLoggingInfo with structured fields', () => {
  test('appends the missing structured columns to the header row, keeping legacy columns first', async () => {
    const { createLoggingInfo, logSheet } = setup(LEGACY_HEADERS);

    await createLoggingInfo('user1', 'Nick', '2026/5/9 下午4:00:00', 'enter channel', structured);

    expect(logSheet.setHeaderRow).toHaveBeenCalledWith([...LEGACY_HEADERS, ...STRUCTURED_HEADERS]);
    expect(logSheet.addRows).toHaveBeenCalledWith([
      {
        id: 'user1',
        username: 'Nick',
        online: '2026/5/9 下午4:00:00',
        action: 'enter channel',
        ...structured,
      },
    ], { insert: true });
  });

  test('does not touch the header row when the structured columns already exist', async () => {
    const { createLoggingInfo, logSheet } = setup([...LEGACY_HEADERS, ...STRUCTURED_HEADERS]);

    await createLoggingInfo('user1', 'Nick', '2026/5/9 下午4:00:00', 'enter channel', structured);
    await createLoggingInfo('user2', 'Other', '2026/5/9 下午4:01:00', 'enter channel', structured);

    expect(logSheet.setHeaderRow).not.toHaveBeenCalled();
    expect(logSheet.headerValues).toEqual([...LEGACY_HEADERS, ...STRUCTURED_HEADERS]);
    expect(logSheet.addRows).toHaveBeenCalledTimes(2);
  });

  test('only appends the columns that are missing and keeps any other existing columns in place', async () => {
    const { createLoggingInfo, logSheet } = setup([...LEGACY_HEADERS, 'note', 'event_type']);

    await createLoggingInfo('user1', 'Nick', '2026/5/9 下午4:00:00', 'enter channel', structured);

    expect(logSheet.headerValues).toEqual([
      ...LEGACY_HEADERS, 'note', 'event_type', 'channel_id', 'ts_utc', 'payload',
    ]);
  });

  test('still writes the legacy row, and reports the error, when the header row cannot be updated', async () => {
    const { createLoggingInfo, logSheet } = setup(LEGACY_HEADERS);
    logSheet.setHeaderRow.mockRejectedValue(new Error('permission denied'));
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      createLoggingInfo('user1', 'Nick', '2026/5/9 下午4:00:00', 'enter channel', structured)
    ).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('permission denied'));
    expect(logSheet.addRows).toHaveBeenCalledWith([
      { id: 'user1', username: 'Nick', online: '2026/5/9 下午4:00:00', action: 'enter channel' },
    ], { insert: true });
    errorSpy.mockRestore();
  });

  test('callers that pass no structured fields get exactly the legacy row and no header changes', async () => {
    const { createLoggingInfo, logSheet } = setup(LEGACY_HEADERS);

    await createLoggingInfo('user1', 'Nick', '2026/5/9 下午4:00:00', 'message');

    expect(logSheet.setHeaderRow).not.toHaveBeenCalled();
    expect(logSheet.addRows).toHaveBeenCalledWith([
      { id: 'user1', username: 'Nick', online: '2026/5/9 下午4:00:00', action: 'message' },
    ], { insert: true });
  });
});

describe('Sheets requests are not repeated for every row', () => {
  const write = (createLoggingInfo, n) =>
    createLoggingInfo(`user${n}`, 'Nick', '2026/5/9 下午4:00:00', 'enter channel', structured);

  test('the sheet info and the header row are loaded once, however many rows are written', async () => {
    const { createLoggingInfo, logSheet, doc } = setup(LEGACY_HEADERS);

    await write(createLoggingInfo, 1);
    await write(createLoggingInfo, 2);
    await write(createLoggingInfo, 3);

    expect(doc.loadInfo).toHaveBeenCalledTimes(1);
    expect(logSheet.loadHeaderRow).toHaveBeenCalledTimes(1);
    expect(logSheet.addRows).toHaveBeenCalledTimes(3);
  });

  test('rows written at the same moment share one header check, so the header is added only once', async () => {
    const { createLoggingInfo, logSheet, doc } = setup(LEGACY_HEADERS);
    // slow, like the real API: nothing is resolved until every row has already asked
    logSheet.loadHeaderRow.mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 20)));

    await Promise.all([write(createLoggingInfo, 1), write(createLoggingInfo, 2), write(createLoggingInfo, 3)]);

    expect(doc.loadInfo).toHaveBeenCalledTimes(1);
    expect(logSheet.loadHeaderRow).toHaveBeenCalledTimes(1);
    expect(logSheet.setHeaderRow).toHaveBeenCalledTimes(1);
    expect(logSheet.addRows).toHaveBeenCalledTimes(3);
  });

  test('a failed header check is not remembered: the next row tries again and succeeds', async () => {
    const { createLoggingInfo, logSheet } = setup(LEGACY_HEADERS);
    logSheet.setHeaderRow.mockRejectedValueOnce(new Error('temporary outage'));
    jest.spyOn(console, 'error').mockImplementation(() => {});

    await write(createLoggingInfo, 1); // header cannot be added: legacy row only
    await write(createLoggingInfo, 2); // outage is over

    expect(logSheet.setHeaderRow).toHaveBeenCalledTimes(2);
    expect(logSheet.addRows).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'user2', ...structured })], { insert: true });
    jest.restoreAllMocks();
  });

  test('a failed loadInfo is not remembered either', async () => {
    const { createLoggingInfo, logSheet, doc } = setup(LEGACY_HEADERS);
    doc.loadInfo.mockRejectedValueOnce(new Error('network down'));

    await expect(write(createLoggingInfo, 1)).rejects.toThrow('network down');
    await write(createLoggingInfo, 2);

    expect(doc.loadInfo).toHaveBeenCalledTimes(2);
    expect(logSheet.addRows).toHaveBeenCalledTimes(1);
  });

  test('a sheet that did not exist yet is found after one reload, without reloading on every call', async () => {
    const { getConfig, doc } = setup(LEGACY_HEADERS);
    const configSheet = {
      getRows: jest.fn(async () => [{ get: (col) => (col === 'Key' ? 'NICKNAME' : 'Nick') }]),
    };
    // Config is added to the spreadsheet after the bot has started
    doc.loadInfo.mockImplementation(async () => {
      if (doc.loadInfo.mock.calls.length >= 3) doc.sheetsByTitle.Config = configSheet;
    });
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});

    expect(await getConfig()).toEqual({}); // load + one reload, still not there (diagnostic is printed)
    expect(await getConfig()).toEqual({ NICKNAME: 'Nick' }); // looked again, now it exists
    await getConfig(); // found straight away, no more reloading

    expect(doc.loadInfo).toHaveBeenCalledTimes(3);
    jest.restoreAllMocks();
  });

  test('rows are inserted, never written over the next free row, so rows written at the same moment all survive', async () => {
    const { createLoggingInfo, updateRow, logSheet, firstSheet } = setup(LEGACY_HEADERS);

    await createLoggingInfo('user1', 'Nick', '2026/5/9 下午4:00:00', 'enter channel', structured);
    await createLoggingInfo('user2', 'Nick', '2026/5/9 下午4:00:00', 'message');
    await updateRow('user1', 'Nick', '2026/5/9 下午4:00:00');

    // Two requests that ask for "the next free row" at once get the same row and overwrite each other
    expect(logSheet.addRows).toHaveBeenCalledTimes(2);
    logSheet.addRows.mock.calls.forEach((call) => expect(call[1]).toEqual({ insert: true }));
    expect(firstSheet.addRows.mock.calls[0][1]).toEqual({ insert: true });
  });
});
