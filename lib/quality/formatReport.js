const pct = (n, of) => (of === 0 ? '-' : `${((n / of) * 100).toFixed(1)}%`);
const day = (date) => (date ? date.toISOString().slice(0, 10) : '(沒有找到)');

/** the problems of one group of voice events, as one line of numbers */
function voiceLine(label, m) {
  return [
    label,
    `加入 ${m.joins}`,
    `離開 ${m.leaves}`,
    `孤立離開 ${m.orphanLeaves} (${pct(m.orphanLeaves, m.leaves)})`,
    `重複加入 ${m.duplicateJoins} (${pct(m.duplicateJoins, m.joins)})`,
    `N/A ${m.leavesNA}/${m.leavesWithDuration} (${pct(m.leavesNA, m.leavesWithDuration)})`,
    `近似 ${m.leavesApprox} (${pct(m.leavesApprox, m.leaves)})`,
    `中斷 ${m.interrupted}: 補建 ${m.interruptedThenRestored}、重新加入 ${m.interruptedThenRejoined}、沒回來 ${m.interruptedNoReturn}、配對失敗 ${m.interruptedThenBroken}`,
    `不合理 補建時已在語音 ${m.restoredWhileIn}、中斷時不在語音 ${m.interruptedWhileOut}`,
  ].join('  ');
}

/**
 * The report as text. It is made of counts, rates and period names only: nobody's ID or name is in it.
 * @param {object} report  from analyzeLog
 */
function formatReport(report) {
  const lines = [
    '語音資料品質檢查（唯讀，沒有寫入任何東西）',
    '',
    `事件 log：${report.rows} 列，其中 ${report.events} 列是語音或訊息事件`,
    `時間讀不出來而略過：${report.unreadableTime} 列`,
    `其他伺服器的列（不是被監控的那個）：${report.otherServers} 列；沒有伺服器資訊（舊格式）：${report.withoutServer} 列`,
    '',
    '品質時期的邊界（從資料本身找出）',
    `  第一筆有 Duration 的離開：${day(report.periods.durationFrom)}`,
    `  第一筆有結構化欄位的事件：${day(report.periods.structuredFrom)}`,
    '',
    '依品質時期',
    ...Object.entries(report.voiceByPeriod).filter(([name]) => name !== 'all').sort().map(([name, m]) => `  ${voiceLine(name, m)}`),
    '',
    `全部  ${voiceLine('', report.voice.all)}`,
    '',
    '依週（週一開始，台北時間）',
    ...Object.entries(report.voiceByWeek).filter(([name]) => name !== 'all').sort().map(([week, m]) => `  ${voiceLine(week, m)}`),
    '',
  ];

  if (report.sessions) {
    const s = report.sessions;
    lines.push(
      'sessions 分頁與事件重算的比對（只比結構化欄位之後的事件）',
      `  分頁開始寫入之前結束的 ${s.beforeTab} 段不比（當時還沒有這個分頁）
  之後事件算出 ${s.fromEvents} 段；分頁有 ${s.inTab} 列；相符 ${s.matched}；分頁缺少 ${s.missingInTab}；分頁多出 ${s.extraInTab}；時間讀不出來 ${s.unreadableRows}`,
    );
  } else {
    lines.push('sessions 分頁：沒有比對（分頁不存在）');
  }
  lines.push('');

  if (report.messages) {
    lines.push('每月訊息量：事件 log 與 Discord（差距 = Discord 減 log，正數代表 log 漏記）');
    lines.push(...report.messages.map((r) => `  ${r.month}  log ${r.sheet}  Discord ${r.discord}  差距 ${r.missed}`));
  } else {
    lines.push('每月訊息量：沒有比對 Discord（沒有本機的回填資料）');
  }
  return lines.join('\n');
}

module.exports = { formatReport };
