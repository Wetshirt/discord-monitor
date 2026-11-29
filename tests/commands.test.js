const path = require('path');
const { loadCommands, toApiDefinitions } = require('../lib/common/commands');

const COMMANDS_DIR = path.join(__dirname, '..', 'commands');

// Discord rejects the whole registration if one command breaks these limits, and the container
// runs the registration before the bot starts, so a bad definition would keep the bot down.
const NAME = /^[\w-]{1,32}$/;

describe('slash commands', () => {
  const commands = loadCommands(COMMANDS_DIR);
  const definitions = toApiDefinitions(commands);

  test('every command file is picked up and can be run', () => {
    expect(commands.map((c) => c.name).sort()).toEqual(['mnick', 'ping', 'voice-hours', 'who-is-online']);
    commands.forEach((c) => expect(typeof c.execute).toBe('function'));
  });

  test('registration is generated from the same files that run the commands, with no duplicates', () => {
    expect(definitions.map((d) => d.name).sort()).toEqual(commands.map((c) => c.name).sort());
    expect(new Set(definitions.map((d) => d.name)).size).toBe(definitions.length);
  });

  test.each(toApiDefinitions(loadCommands(COMMANDS_DIR)).map((d) => [d.name, d]))(
    '%s is something Discord accepts',
    (_name, definition) => {
      expect(definition.name).toMatch(NAME);
      expect(definition.name).toBe(definition.name.toLowerCase());
      expect(definition.description.length).toBeGreaterThanOrEqual(1);
      expect(definition.description.length).toBeLessThanOrEqual(100);
      (definition.options || []).forEach((o) => {
        expect(o.name).toMatch(NAME);
        expect(o.description.length).toBeGreaterThanOrEqual(1);
        expect(o.description.length).toBeLessThanOrEqual(100);
        expect(typeof o.type).toBe('number');
        // a bad choice would make Discord refuse every command at once
        const choices = o.choices || [];
        expect(choices.length).toBeLessThanOrEqual(25);
        choices.forEach((choice) => {
          expect(choice.name.length).toBeGreaterThanOrEqual(1);
          expect(choice.name.length).toBeLessThanOrEqual(100);
          expect(String(choice.value).length).toBeLessThanOrEqual(100);
        });
      });
    }
  );

  test('only plain data is sent to Discord, never the code that runs the command', () => {
    definitions.forEach((d) => expect(d).not.toHaveProperty('execute'));
  });

  test('descriptions are in Chinese while names stay in English', () => {
    definitions.forEach((d) => {
      expect(d.name).toMatch(/^[a-z-]+$/);
      expect(d.description).toMatch(/[\u4e00-\u9fff]/);
    });
  });

  test('/mnick still takes its required name option', () => {
    const mnick = definitions.find((d) => d.name === 'mnick');
    expect(mnick.options).toEqual([
      expect.objectContaining({ name: 'name', type: 3, required: true }),
    ]);
  });

  test('works the same when given a relative directory', () => {
    const relative = path.relative(process.cwd(), COMMANDS_DIR);

    expect(loadCommands(relative).map((c) => c.name).sort()).toEqual(commands.map((c) => c.name).sort());
  });
});

describe('/voice-hours as Discord will see it', () => {
  const definition = toApiDefinitions(loadCommands(COMMANDS_DIR)).find((d) => d.name === 'voice-hours');

  test('offers the four periods in Chinese, with plain English values the code understands', () => {
    const period = definition.options.find((o) => o.name === 'period');

    expect(period.choices).toEqual([
      { name: '本週', value: 'this_week' },
      { name: '上週', value: 'last_week' },
      { name: '近 30 天', value: 'last_30_days' },
      { name: '全部', value: 'all' },
    ]);
    expect(period.required).toBe(false);
  });

  test('lets a member be picked from the server, and does not insist on it', () => {
    const member = definition.options.find((o) => o.name === 'member');

    expect(member).toMatchObject({ type: 6, required: false });
  });
});
