const { toRecord } = require('../lib/history/toRecord');

// the shape Discord's REST API returns for a message
function apiMessage(overrides = {}) {
  return {
    id: '1100000000000000001',
    channel_id: '2200000000000000001',
    type: 0,
    content: 'hello there',
    timestamp: '2026-11-29T10:05:03.123000+00:00',
    author: { id: '3300000000000000001', username: 'real_account_name', global_name: 'Real Display Name', bot: false },
    member: { nick: 'Server Nickname' },
    attachments: [],
    ...overrides,
  };
}

describe('toRecord', () => {
  test('keeps only what the analysis needs: no account name, display name or nickname', () => {
    const record = toRecord(apiMessage());

    expect(record).toEqual({
      id: '1100000000000000001',
      channel_id: '2200000000000000001',
      author_id: '3300000000000000001',
      author_is_bot: false,
      ts_utc: '2026-11-29T10:05:03.123Z',
      content: 'hello there',
      reply_to_id: null,
      has_attachments: false,
    });
    const everything = JSON.stringify(record);
    expect(everything).not.toContain('real_account_name');
    expect(everything).not.toContain('Real Display Name');
    expect(everything).not.toContain('Server Nickname');
  });

  test('a reply records who it answers (the message), and attachments are only flagged, not kept', () => {
    const record = toRecord(apiMessage({
      type: 19,
      message_reference: { message_id: '1100000000000000000', channel_id: '2200000000000000001' },
      attachments: [{ id: '9', filename: 'secret-holiday.png', url: 'https://cdn.example/secret-holiday.png' }],
    }));

    expect(record.reply_to_id).toBe('1100000000000000000');
    expect(record.has_attachments).toBe(true);
    expect(JSON.stringify(record)).not.toContain('secret-holiday');
  });
});
