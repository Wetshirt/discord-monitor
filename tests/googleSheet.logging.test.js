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
  GoogleSpreadsheet.mockImplementation(() => ({
    loadInfo: jest.fn(async () => {}),
    sheetsByIndex: [{}, logSheet],
    sheetsByTitle: {},
  }));
  const { createLoggingInfo } = require('../lib/google-sheet/googleSheet.js');
  return { createLoggingInfo, logSheet };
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
    ]);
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
    ]);
    errorSpy.mockRestore();
  });

  test('callers that pass no structured fields get exactly the legacy row and no header changes', async () => {
    const { createLoggingInfo, logSheet } = setup(LEGACY_HEADERS);

    await createLoggingInfo('user1', 'Nick', '2026/5/9 下午4:00:00', 'message');

    expect(logSheet.setHeaderRow).not.toHaveBeenCalled();
    expect(logSheet.addRows).toHaveBeenCalledWith([
      { id: 'user1', username: 'Nick', online: '2026/5/9 下午4:00:00', action: 'message' },
    ]);
  });
});
