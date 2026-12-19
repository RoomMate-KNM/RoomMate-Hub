/* ==========================================================================
   ai.js - Trợ lý AI: Phân tích quỹ phòng, báo cáo Note cuối tháng & Chatbox
   ========================================================================== */

function computeAIAnalysis() {
  const curM = monthKey(0);
  const prevM = monthKey(-1);
  const curExpenses = state.expenses.filter(e => e.date.startsWith(curM));
  const prevExpenses = state.expenses.filter(e => e.date.startsWith(prevM));
  const noteReport = computeNoteReport(curM);

  const curFundTotal = curExpenses.reduce((s, e) => s + e.amount, 0);
  const curTotal = curFundTotal + noteReport.total;
  const prevTotal = prevExpenses.reduce((s, e) => s + e.amount, 0);
  const budget = state.monthlyBudget || 1500000;

  const today = new Date();
  const dayOfMonth = Math.max(1, today.getDate());
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const projected = (curTotal / dayOfMonth) * daysInMonth;

  const catTotals = {};
  curExpenses.forEach(e => {
    catTotals[e.category] = (catTotals[e.category] || 0) + e.amount;
  });
  if (noteReport.total > 0) catTotals['Note chi vặt'] = noteReport.total;
  const sortedCats = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);
  const topCat = sortedCats[0] || ['Chưa có', 0];
  const topPct = curTotal > 0 ? Math.round((topCat[1] / curTotal) * 100) : 0;

  const memberStats = computeMemberStats(curM);
  const unpaidList = state.members
    .map(m => ({ member: m, owes: memberStats[m.id]?.owes || 0, count: memberStats[m.id]?.unpaidItems.length || 0 }))
    .filter(x => x.owes > 0)
    .sort((a, b) => b.owes - a.owes);
  const totalUnpaid = unpaidList.reduce((s, x) => s + x.owes, 0);

  const momDelta = prevTotal > 0 ? Math.round(((curTotal - prevTotal) / prevTotal) * 100) : 0;
  const budgetPct = Math.round((curTotal / budget) * 100);

  if (curTotal === 0) {
    return {
      curFundTotal: 0,
      curTotal: 0,
      prevTotal,
      budget,
      budgetPct: 0,
      projected: 0,
      topCat: 'Chưa có',
      topCatAmount: 0,
      topPct: 0,
      momDelta: 0,
      totalUnpaid: 0,
      unpaidList: [],
      score: 100,
      statusLevel: 'good',
      verdict: 'Chưa có khoản chi nào trong tháng này. Hãy thêm khoản chi hoặc Note để AI bắt đầu phân tích.',
      recs: [
        'Bấm "Mời bạn" hoặc "Thành viên" để thêm bạn cùng phòng và tải ảnh QR nhận tiền.',
        'Dùng nút "+ Thêm chi" để ghi tiền điện, nước, Wi-Fi hoặc gõ Note chi vặt hằng ngày.'
      ],
      noteReport,
      perPersonAvg: 0
    };
  }

  let score = 92;
  if (budgetPct > 100) score -= 28;
  else if (budgetPct > 85) score -= 14;
  if (projected > budget * 1.15) score -= 12;
  if (totalUnpaid > curFundTotal * 0.35 && curFundTotal > 0) score -= 15;
  else if (totalUnpaid > 0) score -= 6;
  if (topPct > 55) score -= 6;
  score = Math.max(35, Math.min(98, score));

  let statusLevel = 'good';
  let verdict = 'Quỹ phòng đang ở trạng thái ổn định & kiểm soát tốt.';
  if (score < 60) {
    statusLevel = 'danger';
    verdict = 'Cảnh báo: Chi tiêu đang vượt ngân sách hoặc tồn đọng nợ quỹ cao.';
  } else if (score < 80) {
    statusLevel = 'warn';
    verdict = 'Cần lưu ý: Một vài hạng mục tăng nhanh hoặc còn thành viên chưa thanh toán.';
  }

  const recs = [];
  if (projected > budget) {
    recs.push(`Với tốc độ hiện tại (${fmtVND(curTotal / dayOfMonth)}/ngày), dự báo cuối tháng đạt ${fmtVND(projected)}, vượt ngân sách ${fmtVND(projected - budget)}.`);
  } else {
    recs.push(`Tốc độ chi tiêu hợp lý (${fmtVND(curTotal / dayOfMonth)}/ngày). Dự báo cuối tháng khoảng ${fmtVND(projected)}, vẫn trong ngân sách ${fmtVND(budget)}.`);
  }
  if (noteReport.total > 0 && noteReport.entries.length) {
    const topBuyer = noteReport.entries[0];
    recs.push(`Tháng này có ${noteReport.notes.length} Note chi vặt (tổng ${fmtVND(noteReport.total)}). Người mua nhiều nhất là ${topBuyer[0]} (${fmtVND(topBuyer[1])}), nhớ đối soát cộng/trừ cuối tháng.`);
  }
  if (topCat[0] === 'Điện' && topPct >= 40) {
    recs.push(`Tiền Điện chiếm ${topPct}% tổng chi (${fmtVND(topCat[1])}). Nên hẹn giờ điều hòa và tắt thiết bị không cần thiết.`);
  }
  if (unpaidList.length > 0) {
    recs.push(`Còn ${unpaidList.length} bạn chưa đóng đủ quỹ. Bấm nút "Thanh toán QR" trên từng khoản để chuyển nhanh qua mã QR người nhận.`);
  } else if (curFundTotal > 0) {
    recs.push('Tuyệt vời! Tất cả thành viên đã hoàn thành đóng quỹ tháng này.');
  }

  return {
    curFundTotal, curTotal, prevTotal, budget, budgetPct, projected,
    topCat: topCat[0], topCatAmount: topCat[1], topPct,
    momDelta, totalUnpaid, unpaidList, score, statusLevel, verdict, recs,
    noteReport,
    perPersonAvg: curTotal / (state.members.length || 1)
  };
}

function renderAI() {
  const ai = computeAIAnalysis();
  const banner = document.getElementById('aiHealthBanner');
  const tone = ai.statusLevel === 'good'
    ? 'bg-brand-50 border-brand-200 text-brand-900'
    : ai.statusLevel === 'warn'
      ? 'bg-amber-50 border-amber-200 text-amber-900'
      : 'bg-rose-50 border-rose-200 text-rose-900';

  banner.className = `rounded-xl p-4 border ${tone}`;
  banner.innerHTML = `
    <div class="flex items-center justify-between gap-3">
      <div class="min-w-0">
        <p class="text-[11px] font-bold uppercase tracking-wide opacity-75">Đánh giá tài chính phòng (Quỹ + Note)</p>
        <p class="text-sm font-bold mt-1 leading-snug">${escapeHtml(ai.verdict)}</p>
      </div>
      <div class="ai-score-ring-wrap">
        <svg class="ai-score-ring-svg" viewBox="0 0 68 68" aria-hidden="true">
          <circle class="ai-score-ring-track" cx="34" cy="34" r="28"></circle>
          <circle id="aiScoreRingCircle" class="ai-score-ring-progress" cx="34" cy="34" r="28"></circle>
        </svg>
        <div class="ai-score-ring-label">
          <span id="aiScoreRingValue" class="text-base font-extrabold num-tabular">${ai.curTotal > 0 ? ai.score : '--'}</span>
          <span class="text-[9px] font-semibold opacity-75 mt-0.5">${ai.curTotal > 0 ? '/100' : 'điểm'}</span>
        </div>
      </div>
    </div>
  `;
  if (typeof animateAIScoreRing === 'function') {
    animateAIScoreRing(ai.curTotal > 0 ? ai.score : 0);
  }

  document.getElementById('aiInsightsGrid').innerHTML = `
    <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
      <p class="text-[11px] font-medium text-slate-500">Dự báo chi cuối tháng</p>
      <p class="text-base font-extrabold text-slate-900 mt-1">${fmtVND(ai.projected)}</p>
      <p class="text-[11px] mt-0.5 ${ai.projected > ai.budget ? 'text-rose-600' : 'text-brand-700'}">
        ${ai.projected > ai.budget ? `Vượt ${fmtVND(ai.projected - ai.budget)}` : `Dưới ngân sách ${fmtVND(ai.budget - ai.projected)}`}
      </p>
    </div>
    <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
      <p class="text-[11px] font-medium text-slate-500">Khoản chi chiếm tỷ trọng cao nhất</p>
      <p class="text-base font-extrabold text-slate-900 mt-1">${escapeHtml(ai.topCat)} (${ai.topPct}%)</p>
      <p class="text-[11px] text-slate-500 mt-0.5">${fmtVND(ai.topCatAmount)} trong tháng này</p>
    </div>
  `;

  document.getElementById('aiNoteReportTotal').textContent = `Tổng Note: ${fmtVND(ai.noteReport.total)}`;
  document.getElementById('aiNoteReportBody').innerHTML = ai.noteReport.entries.length
    ? ai.noteReport.entries.map(([name, val]) => `<div class="flex justify-between"><span>• <strong>${escapeHtml(name)}</strong> đã chi vặt</span><span class="font-bold text-brand-800">${fmtVND(val)}</span></div>`).join('')
      + `<p class="pt-1 text-[11px] text-slate-600">Trung bình mỗi thành viên nên chia từ quỹ Note tháng này: <strong>${fmtVND(ai.noteReport.total / (state.members.length || 1))}</strong>/người.</p>`
    : `<p class="text-slate-500">Chưa có ghi chú chi vặt trong tháng này.</p>`;

  document.getElementById('aiRecommendations').innerHTML = ai.recs.map(r => `
    <li class="flex items-start gap-2"><span class="mt-1 w-1.5 h-1.5 rounded-full bg-brand-600 shrink-0"></span><span>${escapeHtml(r)}</span></li>
  `).join('');
}

function appendChat(role, htmlText) {
  const box = document.getElementById('aiChatMessages');
  if (!box) return;
  const div = document.createElement('div');
  div.className = role === 'user' ? 'flex justify-end' : 'flex justify-start';
  const content = role === 'user' ? escapeHtml(htmlText) : htmlText;
  div.innerHTML = `<div class="chat-bubble max-w-[88%] px-3 py-2 rounded-2xl leading-relaxed ${
    role === 'user' ? 'bg-brand-600 text-white rounded-br-sm' : 'bg-slate-100 text-slate-800 rounded-bl-sm'
  }">${content}</div>`;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function answerAIChat(question) {
  const q = question.toLowerCase();
  const ai = computeAIAnalysis();
  if (q.includes('note') || q.includes('chi vặt') || q.includes('rau')) {
    if (!ai.noteReport.entries.length) return 'Tháng này chưa có Note chi vặt nào.';
    return `Báo cáo Note chi vặt tháng này (${ai.noteReport.notes.length} mục, tổng <b>${fmtVND(ai.noteReport.total)}</b>):<br>` +
      ai.noteReport.entries.map(([n, v]) => `• <b>${escapeHtml(n)}</b>: ${fmtVND(v)}`).join('<br>');
  }
  if (q.includes('nợ') || q.includes('chưa đóng') || q.includes('thu')) {
    if (!state.expenses.length) return 'Tháng này chưa có khoản chi quỹ phòng nào.';
    if (!ai.unpaidList.length) return 'Tháng này tất cả thành viên đều đã đóng quỹ đầy đủ 100%!';
    return 'Các bạn còn cần đóng:<br>' + ai.unpaidList.map(x => `• <b>${escapeHtml(x.member.name)}</b>: ${fmtVND(x.owes)} (${x.count} khoản)`).join('<br>');
  }
  if (q.includes('trực') || q.includes('hôm nay') || q.includes('lịch')) {
    const today = state.schedule.find(s => s.date === isoDate(0)) || state.schedule[0];
    if (!today) return 'Chưa có lịch trực nhật nào.';
    return `Hôm nay đến lượt <b>${escapeHtml(getMember(today.memberId).name)}</b> làm việc <b>${escapeHtml(today.taskName)}</b> (${today.done ? 'đã xong' : 'chưa hoàn thành'}).`;
  }
  if (q.includes('tiết kiệm') || q.includes('gợi ý')) {
    return ai.recs.slice(0, 2).map(r => `• ${escapeHtml(r)}`).join('<br>');
  }
  if (ai.curTotal === 0) {
    return 'Tháng này phòng chưa ghi khoản chi nào. Hãy thêm khoản chi hoặc Note để mình phân tích chi tiết nhé!';
  }
  return `Tháng này phòng đã chi <b>${fmtVND(ai.curTotal)}</b> (quỹ ${fmtVND(ai.curFundTotal)} + note ${fmtVND(ai.noteReport.total)}). Điểm sức khỏe tài chính: <b>${ai.score}/100</b>.`;
}

function initAIEvents() {
  document.getElementById('refreshAiAnalysisBtn').onclick = () => {
    renderAI();
    showToast('AI đã cập nhật phân tích mới nhất!', 'success');
  };

  const replyWithTyping = (question) => {
    const box = document.getElementById('aiChatMessages');
    if (!box || (typeof prefersReducedMotion === 'function' && prefersReducedMotion())) {
      appendChat('ai', answerAIChat(question));
      return;
    }
    const typingWrap = document.createElement('div');
    typingWrap.className = 'flex justify-start';
    typingWrap.innerHTML = `<div class="chat-bubble px-3 py-2.5 rounded-2xl rounded-bl-sm bg-slate-100"><div class="ai-typing-dots" aria-label="AI đang trả lời"><span></span><span></span><span></span></div></div>`;
    box.appendChild(typingWrap);
    box.scrollTop = box.scrollHeight;
    setTimeout(() => {
      typingWrap.remove();
      appendChat('ai', answerAIChat(question));
    }, 380);
  };

  document.getElementById('aiChatForm').onsubmit = (e) => {
    e.preventDefault();
    const input = document.getElementById('aiChatInput');
    const text = input.value.trim();
    if (!text) return;
    appendChat('user', text);
    input.value = '';
    replyWithTyping(text);
  };

  document.querySelectorAll('.ai-chip').forEach(chip => {
    chip.onclick = () => {
      const text = chip.textContent.trim();
      appendChat('user', text);
      replyWithTyping(text);
    };
  });
}
