const http = require('http');

jest.mock('axios');

/**
 * Load a fresh copy of the module, because it reads USER_TOKEN once at load time.
 */
function loadWithToken(token) {
  jest.resetModules();
  process.env.USER_TOKEN = token;
  const axios = require('axios');
  axios.patch.mockResolvedValue({});
  const changeNickName = require('../lib/user-name/nameMonitor');
  return { changeNickName, patch: axios.patch };
}

describe('changeNickName', () => {
  const originalToken = process.env.USER_TOKEN;

  afterEach(() => {
    if (originalToken === undefined) delete process.env.USER_TOKEN;
    else process.env.USER_TOKEN = originalToken;
  });

  test('sends an Authorization header Node accepts even when the secret has a trailing newline', async () => {
    const { changeNickName, patch } = loadWithToken('abc.def.ghi\n');

    await changeNickName('guild-1', 'Nick');

    const { headers } = patch.mock.calls[0][2];
    expect(() => http.validateHeaderValue('Authorization', headers.Authorization)).not.toThrow();
    expect(headers.Authorization).toBe('abc.def.ghi');
  });

  test('patches the member nickname with a clean JSON request', async () => {
    const { changeNickName, patch } = loadWithToken('abc.def.ghi');

    await changeNickName('guild-1', 'Nick');

    expect(patch).toHaveBeenCalledWith(
      'https://discord.com/api/v9/guilds/guild-1/members/@me',
      JSON.stringify({ nick: 'Nick' }),
      { headers: { 'Content-Type': 'application/json', Authorization: 'abc.def.ghi' } }
    );
  });
});
