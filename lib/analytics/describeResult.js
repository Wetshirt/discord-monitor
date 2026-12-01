/**
 * What is printed about a result: counts, dates and the quality verdict. Nobody's ID or name: the
 * people are only in the saved file.
 */
function describeResult(result) {
  const days = result.result.days;
  const last = days.slice(-7);
  const sum = (key) => last.reduce((total, d) => total + d[key], 0);
  const lines = [
    `研究：${result.research_id}（私人，只有維護者看得到）`,
    `資料版本：${result.dataset_version}；分析版本：${result.analysis_version}`,
    `涵蓋：${result.period.from_utc} 到 ${result.period.to_utc}（UTC）`,
    `樣本：${result.sample_size.events} 筆事件，其中加入 ${result.sample_size.voiceJoins}、訊息 ${result.sample_size.messages}；略過其他伺服器 ${result.sample_size.otherServersLeftOut} 筆`,
    `每日序列：${days.length} 天，${result.result.members.length} 位成員有活動`,
    `最近 7 天（${last[0]?.date ?? '-'} 到 ${last[last.length - 1]?.date ?? '-'}）：加入 ${sum('voiceJoins')}、訊息 ${sum('messages')}`,
    '',
    '品質時期的判斷（離開事件可不可信，從資料本身算出）',
    ...Object.entries(result.quality.periods).map(([name, v]) => `  ${name}：離開事件${v.leavesReliable ? '可信' : '不可信'}${v.enoughData ? '' : '（事件太少，只供參考）'}${v.reasons.length ? `；${v.reasons.join('；')}` : ''}`),
    '',
    '限制',
    ...result.limitations.map((l) => `  - ${l}`),
  ];
  return lines.join('\n');
}

module.exports = { describeResult };
