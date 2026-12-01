const { analyzeVoice } = require('../lib/quality/analyzeVoice');

// a normalized event, as normalizeEvent gives it
const at = (minutes) => new Date(Date.UTC(2026, 10, 30, 10, minutes, 0));
const ev = (userId, type, minutes, extra = {}) => ({
  userId, type, at: at(minutes), structured: true, channelId: 'c1', guildId: 'g1', approx: false, durationText: null, ...extra,
});
const all = (events) => analyzeVoice(events).all;

describe('analyzeVoice', () => {
  test('a leave nobody saw the join of is an orphan leave; a join followed by its leave is not', () => {
    expect(all([ev('a', 'voice_leave', 1)]).orphanLeaves).toBe(1);
    expect(all([ev('a', 'voice_join', 1), ev('a', 'voice_leave', 2)]).orphanLeaves).toBe(0);
    expect(all([ev('a', 'voice_join', 1), ev('a', 'voice_leave', 2)])).toEqual(expect.objectContaining({ joins: 1, leaves: 1 }));
  });

  test('a second join while the first one is still open is a duplicate join', () => {
    expect(all([ev('a', 'voice_join', 1), ev('a', 'voice_join', 2)]).duplicateJoins).toBe(1);
    expect(all([ev('a', 'voice_join', 1), ev('a', 'voice_leave', 2), ev('a', 'voice_join', 3)]).duplicateJoins).toBe(0);
  });

  test('rows are in the order the sheet has them, which is not the order things happened', () => {
    const inSheetOrder = [ev('a', 'voice_leave', 5), ev('a', 'voice_join', 1)];

    expect(all(inSheetOrder)).toEqual(expect.objectContaining({ orphanLeaves: 0, duplicateJoins: 0 }));
  });

  test('people are followed one by one: one person leaving says nothing about another', () => {
    const result = all([ev('a', 'voice_join', 1), ev('b', 'voice_leave', 2)]);

    expect(result.orphanLeaves).toBe(1);
  });

  test('moving to another channel is not leaving: the person stays in voice', () => {
    const result = all([ev('a', 'voice_join', 1), ev('a', 'voice_move', 2), ev('a', 'voice_leave', 3)]);

    expect(result).toEqual(expect.objectContaining({ moves: 1, leaves: 1, orphanLeaves: 0, orphanMoves: 0 }));
  });

  test('a move nobody saw the join of is counted, and the person is in voice from then on', () => {
    const result = all([ev('a', 'voice_move', 1), ev('a', 'voice_leave', 2)]);

    expect(result).toEqual(expect.objectContaining({ orphanMoves: 1, orphanLeaves: 0 }));
  });

  describe('the bot stopping and starting again', () => {
    test('someone still in voice when the bot came back is restored: they are in voice again, and that is the expected pairing', () => {
      const result = all([ev('a', 'voice_join', 1), ev('a', 'session_interrupted', 2), ev('a', 'session_restored', 3), ev('a', 'voice_leave', 4)]);

      expect(result).toEqual(expect.objectContaining({ interrupted: 1, interruptedThenRestored: 1, orphanLeaves: 0 }));
    });

    test('someone who left while the bot was down and came back later simply joins: that is not a duplicate join', () => {
      const result = all([ev('a', 'voice_join', 1), ev('a', 'session_interrupted', 2), ev('a', 'voice_join', 9)]);

      expect(result).toEqual(expect.objectContaining({ interruptedThenRejoined: 1, duplicateJoins: 0 }));
    });

    test('a leave right after an interruption means the restore was missed: that is the pairing breaking', () => {
      const result = all([ev('a', 'voice_join', 1), ev('a', 'session_interrupted', 2), ev('a', 'voice_leave', 3)]);

      expect(result).toEqual(expect.objectContaining({ interruptedThenBroken: 1, orphanLeaves: 1 }));
    });

    test('someone who never came back after the interruption is normal and counted as such', () => {
      const result = all([ev('a', 'voice_join', 1), ev('a', 'session_interrupted', 2)]);

      expect(result).toEqual(expect.objectContaining({ interrupted: 1, interruptedNoReturn: 1, interruptedThenBroken: 0 }));
    });

    test('every interruption ends up in one of the groups, also when the same person is interrupted again before coming back', () => {
      const result = all([
        ev('a', 'voice_join', 1), ev('a', 'session_interrupted', 2),
        ev('a', 'session_interrupted', 3), // again, with nothing in between
        ev('b', 'voice_join', 4), ev('b', 'session_interrupted', 5), ev('b', 'session_restored', 6),
      ]);

      const grouped = result.interruptedThenRestored + result.interruptedThenRejoined + result.interruptedThenBroken + result.interruptedNoReturn;
      expect(result.interrupted).toBe(3);
      expect(grouped).toBe(3);
      expect(result.interruptedNoReturn).toBe(2);
    });

    test('a restore for somebody who was already in voice, and an interruption for somebody who was not, are counted as odd', () => {
      expect(all([ev('a', 'voice_join', 1), ev('a', 'session_restored', 2)]).restoredWhileIn).toBe(1);
      expect(all([ev('a', 'session_interrupted', 1)]).interruptedWhileOut).toBe(1);
    });
  });

  describe('what the leave events say about their duration', () => {
    const leave = (minutes, extra) => [ev('a', 'voice_join', minutes), ev('a', 'voice_leave', minutes + 1, extra)];

    test('N/A is counted among the leaves that have a Duration at all: before it existed there was nothing to be N/A', () => {
      const result = all([
        ...leave(1, { durationText: null }), // an older row: no Duration written
        ...leave(3, { durationText: '0 小時 5 分鐘 0 秒' }),
        ...leave(5, { durationText: 'N/A' }),
      ]);

      expect(result).toEqual(expect.objectContaining({ leaves: 3, leavesWithDuration: 2, leavesNA: 1 }));
    });

    test('a leave of a session that started at a bot restart is approximate', () => {
      expect(all(leave(1, { approx: true, durationText: '0 小時 1 分鐘 0 秒 (approx, bot restarted)' })).leavesApprox).toBe(1);
      expect(all(leave(1, { approx: false, durationText: '0 小時 1 分鐘 0 秒' })).leavesApprox).toBe(0);
    });
  });
});
