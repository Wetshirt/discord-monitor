const { normalizeEvent } = require('../quality/normalizeEvent');
const { analyzeVoice } = require('../quality/analyzeVoice');
const { detectPeriods, periodOf } = require('../quality/groups');
const { datasetVersion } = require('./datasetVersion');
const { assessPeriods } = require('./assessPeriods');
const { activityTrend } = require('./activityTrend');
const { buildResult } = require('./result');

const ANALYSIS_VERSION = 1;

const METRIC_DEFINITION = {
  voiceJoins: '一次 voice_join 事件（加入語音頻道）；換頻道與重啟補建不算',
  voiceMembers: '當天至少加入語音一次的不同成員數',
  messages: '一次 msg_create 事件（機器人的訊息不記錄）',
  messageAuthors: '當天至少發言一次的不同成員數',
  members: '每個成員有加入語音的不同日數（voiceDays）與有發言的不同日數（messageDays）',
  date: '台北時間的日期（UTC+8，沒有日光節約）；原始時間一律是 UTC',
};

/**
 * The activity trend of the recorded server, worked out from the rows of the event log.
 *
 * @param {object[]} rows  the rows of the log tab, values as text
 * @param {{guildId: string, generatedAt: Date}} options
 */
function runActivityTrend(rows, { guildId, generatedAt }) {
  const readable = rows.map(normalizeEvent).filter((e) => e && e.at);
  const events = readable.filter((e) => !e.guildId || e.guildId === guildId);
  if (events.length === 0) throw new Error('沒有可用的事件：log 是空的，或時間都讀不出來。');

  const periods = detectPeriods(events);
  const voiceEvents = events.filter((e) => e.type.startsWith('voice_') || e.type.startsWith('session_'));
  const byPeriod = analyzeVoice(voiceEvents, (e) => periodOf(e, periods));
  const verdict = assessPeriods(byPeriod);

  const times = events.map((e) => e.at.getTime());
  return buildResult({
    name: 'activity-trend',
    analysisVersion: ANALYSIS_VERSION,
    datasetVersion: datasetVersion(events),
    period: { from: new Date(Math.min(...times)), to: new Date(Math.max(...times)) },
    metricDefinition: METRIC_DEFINITION,
    sampleSize: {
      events: events.length,
      voiceJoins: events.filter((e) => e.type === 'voice_join').length,
      messages: events.filter((e) => e.type === 'msg_create').length,
      otherServersLeftOut: readable.length - events.length,
    },
    result: activityTrend(events),
    quality: { periods: verdict },
    limitations: limitationsFor(verdict),
    generatedAt,
  });
}

function limitationsFor(verdict) {
  const limits = [
    '只用加入與訊息事件；離開、時長、同時在線與共同在線都沒有使用',
    '事件 log 從第一筆事件開始；更早的訊息只存在 Discord，這份結果沒有涵蓋',
  ];
  for (const [name, v] of Object.entries(verdict)) {
    if (!v.leavesReliable) limits.push(`時期「${name}」的離開事件不可信（${v.reasons.join('；')}）：任何時長類分析都不能用這段資料`);
    if (!v.enoughData) limits.push(`時期「${name}」的事件太少，品質判斷只供參考`);
  }
  return limits;
}

module.exports = { runActivityTrend };
