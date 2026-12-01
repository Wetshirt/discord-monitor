const { normalizeEvent } = require('./normalizeEvent');
const { analyzeVoice } = require('./analyzeVoice');
const { compareSessions } = require('./compareSessions');
const { weekOf, detectPeriods, periodOf } = require('./groups');
const { monthlyCounts, compareMonthly } = require('./messageMonths');

/**
 * The quality of the event log, from its rows. Reads nothing and writes nothing: it is given the
 * rows and answers with numbers.
 *
 * @param {object[]} rows  the rows of the log tab, values as text
 * @param {{guildId: string, sessionRows?: object[], discordInstants?: Date[]}} options  the server that is meant
 *   to be recorded; the rows of the sessions tab, and when each message was sent on Discord (bots left
 *   out), to compare with (left out: not compared)
 */
function analyzeLog(rows, { guildId, sessionRows, discordInstants }) {
  const all = rows.map(normalizeEvent).filter(Boolean);
  const events = all.filter((e) => e.at);
  const unreadableTime = all.length - events.length;

  const periods = detectPeriods(events);
  const voiceEvents = events.filter((e) => e.type.startsWith('voice_') || e.type.startsWith('session_'));

  return {
    rows: rows.length,
    events: all.length,
    unreadableTime,
    otherServers: events.filter((e) => e.guildId && e.guildId !== guildId).length,
    withoutServer: events.filter((e) => !e.guildId).length,
    periods,
    voice: analyzeVoice(voiceEvents),
    voiceByPeriod: analyzeVoice(voiceEvents, (e) => periodOf(e, periods)),
    voiceByWeek: analyzeVoice(voiceEvents, (e) => weekOf(e.at)),
    sessions: sessionRows ? compareSessions(events, sessionRows) : null,
    messages: discordInstants ? compareMonthly(monthlyCounts(sheetMessages(events, guildId)), monthlyCounts(discordInstants)) : null,
  };
}

/** when each message in the log was sent; those of another server are not ours */
function sheetMessages(events, guildId) {
  return events.filter((e) => e.type === 'msg_create' && (!e.guildId || e.guildId === guildId)).map((e) => e.at);
}

module.exports = { analyzeLog };
