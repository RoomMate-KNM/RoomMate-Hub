/* ==========================================================================
   roomchat.js - Chat phòng trọ: Báo cáo tiền cần đóng, lịch trực nhật
                 & gọi AI trực tiếp bằng @RoomMateBot
   ========================================================================== */

let rcMentionOpen = false;
let rcMentionIndex = 0;
let rcMentionCandidates = [];
let rcUnreadCount = 0;

function getRoomChatMessages() {
  if (!Array.isArray(state.roomChatMessages)) {
    state.roomChatMessages = createDefaultRoomChatMessages();
  }
  return state.roomChatMessages;
}

function createDefaultRoomChatMessages() {
  return [
    {
      id: generateUid('rc_welcome'),
      kind: 'bot_text',
      senderName: 'RoomMateBot',
      senderPhone: 'bot',
      createdAt: new Date().toISOString(),
      timeLabel: formatTimeNow(),
      dateIso: isoDate(0),
      text:
        'Chào cả phòng! Mình là **@RoomMateBot** — trợ lý AI của phòng trọ.\n' +
        'Mọi người có thể bấm các nút **Báo tiền đóng** / **Báo trực nhật** ở thanh trên, hoặc gõ **@RoomMateBot** (hoặc **@Bot**) kèm câu hỏi (VD: @RoomMateBot ai chưa đóng tiền?, @RoomMateBot hôm nay ai trực nhật?, @RoomMateBot ghi note mua nước 20k).'
    }
  ];
}

function formatTimeNow() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function highlightMentionsHtml(rawText) {
  let safe = escapeHtml(rawText || '');
  safe = safe.replace(
    /(@RoomMateBot\b)/gi,
    '<span class="rc-mention-pill rc-mention-bot">$1</span>'
  );
  (state.members || []).forEach(m => {
    if (!m.name) return;
    const escapedName = escapeHtml(m.name);
    const pat = new RegExp(`(@${escapeRegex(escapedName)})`, 'gi');
    safe = safe.replace(pat, '<span class="rc-mention-pill">$1</span>');
  });
  return safe.replace(/\n/g, '<br>');
}

function buildFundReportSnapshot() {
  const ai = computeAIAnalysis();
  const curM = monthKey(0);
  const dueDay = Number(state.paymentDueDay || 5);
  const unpaid = ai.unpaidList.map(x => ({
    name: x.member.name,
    owes: Math.round(x.owes),
    count: x.count
  }));
  return {
    month: curM,
    dueDay,
    totalFund: Math.round(ai.curFundTotal),
    totalNote: Math.round(ai.noteReport.total),
    grandTotal: Math.round(ai.curTotal),
    perPersonAvg: Math.round(ai.perPersonAvg),
    unpaid,
    noteEntries: ai.noteReport.entries.map(([n, v]) => ({ name: n, amount: Math.round(v) }))
  };
}

function buildChoresReportSnapshot() {
  if (typeof ensureChoreScheduleFresh === 'function') ensureChoreScheduleFresh(false);
  const todayIso = isoDate(0);
  const tomorrowIso = isoDate(1);
  const items = (state.schedule || []).slice(0, 7).map(s => {
    const m = getMember(s.memberId);
    return {
      date: s.date,
      dayLabel: DAY_FULL[s.dayOfWeek] || '',
      memberName: m.name,
      taskName: s.taskName,
      done: !!s.done,
      isToday: s.date === todayIso,
      isTomorrow: s.date === tomorrowIso
    };
  });
  return { items };
}

function pushRoomChatMessage(msg) {
  const list = getRoomChatMessages();
  list.push(msg);
  if (list.length > 120) {
    state.roomChatMessages = list.slice(list.length - 120);
  }
  if (state.activeTab !== 'roomchat') {
    rcUnreadCount += 1;
    updateRoomChatBadge();
  }
  saveState();
  renderRoomChatMessages(true);
  renderRoomChatSidePanel();
}

function updateRoomChatBadge() {
  const desktopBadge = document.getElementById('roomChatUnreadDesktop');
  const mobileBadge = document.getElementById('roomChatUnreadMobile');
  const show = rcUnreadCount > 0 && state && state.activeTab !== 'roomchat';
  [desktopBadge, mobileBadge].forEach(el => {
    if (!el) return;
    if (show) {
      el.textContent = rcUnreadCount > 9 ? '9+' : String(rcUnreadCount);
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  });
}

function postFundReportToChat(triggeredByBot = false) {
  const snap = buildFundReportSnapshot();
  pushRoomChatMessage({
    id: generateUid('rc_fund'),
    kind: 'report_fund',
    senderName: triggeredByBot ? 'RoomMateBot' : (currentUser ? currentUser.name : 'Thành viên'),
    senderPhone: triggeredByBot ? 'bot' : (currentUser ? normalizePhone(currentUser.phone) : ''),
    isBot: !!triggeredByBot,
    createdAt: new Date().toISOString(),
    timeLabel: formatTimeNow(),
    dateIso: isoDate(0),
    data: snap
  });
  if (!triggeredByBot) {
    logHistory('Đã gửi báo cáo tiền cần đóng vào Chat phòng trọ.');
    showToast('Đã đăng báo cáo tiền cần đóng lên Chat phòng!', 'success');
  }
}

function postChoresReportToChat(triggeredByBot = false) {
  const snap = buildChoresReportSnapshot();
  pushRoomChatMessage({
    id: generateUid('rc_chore'),
    kind: 'report_chores',
    senderName: triggeredByBot ? 'RoomMateBot' : (currentUser ? currentUser.name : 'Thành viên'),
    senderPhone: triggeredByBot ? 'bot' : (currentUser ? normalizePhone(currentUser.phone) : ''),
    isBot: !!triggeredByBot,
    createdAt: new Date().toISOString(),
    timeLabel: formatTimeNow(),
    dateIso: isoDate(0),
    data: snap
  });
  if (!triggeredByBot) {
    logHistory('Đã gửi báo cáo lịch trực nhật vào Chat phòng trọ.');
    showToast('Đã đăng lịch trực nhật lên Chat phòng!', 'success');
  }
}

function htmlToCleanBotText(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function pushBotReplyHtml(html) {
  const cleanText = htmlToCleanBotText(html);
  pushRoomChatMessage({
    id: generateUid('rc_bot'),
    kind: 'bot_text',
    senderName: 'RoomMateBot',
    senderPhone: 'bot',
    isBot: true,
    createdAt: new Date().toISOString(),
    timeLabel: formatTimeNow(),
    dateIso: isoDate(0),
    text: cleanText
  });
}

async function handleRoomMateBotQuery(rawMessage) {
  const cleaned = rawMessage.replace(/@(?:RoomMateBot|Bot)\b/gi, '').trim();
  const q = cleaned.toLowerCase();

  // 1. Lệnh ghi nhanh Note chi vặt ngay trong chat
  if (/^(ghi\s+note|thêm\s+note|lưu\s+note|note\s+|mua\s+)/i.test(q)) {
    const noteText = cleaned.replace(/^(ghi|thêm|lưu)\s+note\s*/i, '').replace(/^note\s+/i, '').trim();
    if (typeof parseQuickNote === 'function') {
      const parsed = parseQuickNote(noteText);
      if (parsed && parsed.error === 'amount_limit') {
        pushBotReplyHtml(`Số tiền vượt quá giới hạn cho phép (tối đa <b>${fmtVND(MAX_AMOUNT_VND)}</b>). Bạn kiểm tra lại nhé!`);
        return;
      }
      if (parsed) {
        state.quickNotes.unshift({ id: generateUid('n'), ...parsed });
        logHistory(`@RoomMateBot lưu Note chi vặt: ${parsed.buyerName} — ${parsed.item} (${fmtVND(parsed.amount)}).`);
        if (!saveState()) {
          state.quickNotes.shift();
          pushBotReplyHtml('Không thể lưu Note chi vặt vì bộ nhớ trình duyệt đã đầy.');
          return;
        }
        renderAll();
        pushBotReplyHtml(
          `Đã lưu <b>Note chi vặt</b> vào sổ phòng!<br>• Người mua: <b>${escapeHtml(parsed.buyerName)}</b><br>• Nội dung: <b>${escapeHtml(parsed.item)}</b> — <b class="num-tabular">${fmtVND(parsed.amount)}</b>`
        );
        return;
      }
      // Thiếu số tiền -> nhắc rõ ràng thay vì rơi xuống "chưa có Note"
      pushBotReplyHtml(
        'Mình chưa nhận diện được số tiền trong ghi chú. Bạn hãy nhập kèm số tiền nhé! VD: <b>@RoomMateBot ghi note mua nước 20k</b>.'
      );
      return;
    }
  }

  // 2. Lệnh gửi Email nhắc qua Gmail Bot (kiểm tra URL + hỏi xác nhận + chờ kết quả thật)
  if (q.includes('gửi email') || q.includes('gui email') || q.includes('nhắc gmail') || q.includes('nhac gmail')) {
    const endpoint = typeof getActiveAppsScriptUrl === 'function' ? getActiveAppsScriptUrl() : '';
    if (!endpoint) {
      pushBotReplyHtml(
        'Chưa thể gửi Email vì chưa gắn <b>URL Google Apps Script</b> trong <code>js/config.js</code>.'
      );
      return;
    }

    if (q.includes('trực') || q.includes('truc')) {
      if (typeof ensureChoreScheduleFresh === 'function') ensureChoreScheduleFresh(false);
      const todayItem = state.schedule.find(s => s.date === isoDate(0)) || state.schedule[0];
      const targetName = todayItem ? getMember(todayItem.memberId).name : 'người trực hôm nay';
      if (!window.confirm(`Xác nhận gửi Email nhắc trực nhật hôm nay tới ${targetName}?`)) {
        pushBotReplyHtml('Đã hủy lệnh gửi Email nhắc trực nhật.');
        return;
      }
      const ok = typeof sendTodayDutyToBot === 'function' ? await sendTodayDutyToBot(true) : false;
      pushBotReplyHtml(
        ok
          ? `Đã gửi thành công Email nhắc lịch trực nhật hôm nay cho <b>${escapeHtml(targetName)}</b>.`
          : 'Không gửi được Email nhắc trực nhật. Hãy kiểm tra lại Gmail của thành viên và cấu hình Apps Script.'
      );
      return;
    }

    const ai = computeAIAnalysis();
    const unpaidWithEmail = ai.unpaidList.filter(x => x.member && x.member.email && String(x.member.email).includes('@'));
    const countUnpaid = unpaidWithEmail.length;
    const missingEmailCount = ai.unpaidList.length - countUnpaid;
    if (!window.confirm(
      countUnpaid
        ? `Xác nhận gửi Email nhắc đóng tiền kèm QR tới ${countUnpaid} thành viên có Gmail chưa đóng đủ${missingEmailCount ? ` (${missingEmailCount} bạn chưa gắn Gmail sẽ được bỏ qua)` : ''}?`
        : 'Hiện không có thành viên chưa đóng nào gắn Gmail. Bạn vẫn muốn đồng bộ báo cáo quỹ lên Google Sheets?'
    )) {
      pushBotReplyHtml('Đã hủy lệnh gửi Email nhắc đóng tiền.');
      return;
    }
    const ok = typeof sendMonthlyReportToBot === 'function' ? await sendMonthlyReportToBot(true) : false;
    pushBotReplyHtml(
      ok
        ? (countUnpaid
            ? `Đã gửi thành công Email nhắc đóng tiền (kèm mã QR) tới <b>${countUnpaid} thành viên</b> có Gmail${missingEmailCount ? ` (bỏ qua ${missingEmailCount} bạn chưa gắn Gmail)` : ''}.`
            : 'Cả phòng đã đóng đủ, mình đã đồng bộ báo cáo quỹ lên Google Sheets!')
        : 'Gửi Email thất bại. Hãy kiểm tra lại URL/Secret của Google Apps Script hoặc kết nối mạng.'
    );
    return;
  }

  const getRoomChatHistoryForGemini = () => {
    try {
      return getRoomChatMessages()
        .filter(m => m && (m.kind === 'text' || m.kind === 'bot_text' || m.type === 'text') && m.text)
        .slice(-4)
        .map(m => ({
          role: m.senderRole === 'bot' ? 'model' : 'user',
          text: (m.senderRole === 'bot'
            ? String(m.text).replace(/<[^>]+>/g, ' ').trim()
            : `${m.senderName || 'TV'}: ${String(m.text).trim()}`).slice(0, 400)
        }));
    } catch (_) {
      return [];
    }
  };

  // 3. Gợi ý tiết kiệm / mẹo (ưu tiên Gemini Skill nếu đã cấu hình, fallback nội bộ)
  if (/(tiết kiệm|tiet kiem|gợi ý|goi y|mẹo|meo)/i.test(q)) {
    if (typeof askGeminiAI === 'function') {
      const apiRes = await askGeminiAI(cleaned, getRoomChatHistoryForGemini());
      if (apiRes && apiRes.ok && apiRes.html) {
        pushBotReplyHtml(apiRes.html);
        return;
      }
    }
    const aiReply = typeof answerAIChat === 'function' ? answerAIChat(cleaned) : '';
    pushBotReplyHtml(aiReply || 'Hãy theo dõi các hạng mục chi lớn nhất để cắt giảm hợp lý nhé!');
    return;
  }

  // 4. Hỏi chi tiêu hôm nay / tháng này / thuê nhà (ưu tiên AI nội bộ 0 token trước)
  if (/(tiêu|tieu|chi\s+bao\s+nhiêu|thuê\s+nhà|thue\s+nha)/i.test(q)) {
    const aiReply = typeof answerAIChat === 'function' ? answerAIChat(cleaned) : '';
    if (aiReply) {
      pushBotReplyHtml(aiReply);
      return;
    }
    if (typeof askGeminiAI === 'function') {
      const apiRes = await askGeminiAI(cleaned, getRoomChatHistoryForGemini());
      if (apiRes && apiRes.ok && apiRes.html) {
        pushBotReplyHtml(apiRes.html);
        return;
      }
    }
    return;
  }

  // 5. Lệnh tổng hợp cả tiền + lịch trực
  if (q.includes('tổng hợp') || q.includes('tong hop') || q.includes('báo cáo') || q.includes('bao cao') || q.includes('tình hình')) {
    postFundReportToChat(true);
    setTimeout(() => postChoresReportToChat(true), 220);
    return;
  }

  // 6. Hỏi về tiền cần đóng / nợ quỹ
  if (/(đóng tiền|dong tien|nợ|chưa đóng|chua dong|cần đóng|can dong|quỹ|quy|qr)/i.test(q)) {
    postFundReportToChat(true);
    return;
  }

  // 7. Hỏi về lịch trực nhật
  if (/(trực|truc|lịch trực|lich truc|dọn|don|rác|rac)/i.test(q)) {
    postChoresReportToChat(true);
    return;
  }

  // 8. Hỏi hướng dẫn lệnh / gọi trống "@RoomMateBot"
  if (!cleaned || q === 'help' || q.includes('lệnh') || q.includes('giúp')) {
    pushBotReplyHtml(
      'Mình có mặt ngay! Bạn có thể gọi mình bằng các câu như:<br>' +
      '• <b>@RoomMateBot ai chưa đóng tiền?</b> — Xuất bảng tiền cần đóng & hạn đóng<br>' +
      '• <b>@RoomMateBot hôm nay ai trực nhật?</b> — Xuất lịch trực nhật 7 ngày<br>' +
      '• <b>@RoomMateBot tổng hợp phòng</b> — Gửi cả báo cáo quỹ lẫn lịch trực<br>' +
      '• <b>@RoomMateBot ghi note mua rau 20k</b> — Tự tách & lưu Note chi vặt<br>' +
      '• <b>@RoomMateBot gợi ý tiết kiệm</b> — Phân tích sức khỏe tài chính phòng'
    );
    return;
  }

  // 9. Các câu hỏi AI còn lại gọi Gemini API + Skill (nếu chưa cấu hình sẽ dùng answerAIChat nội bộ)
  if (typeof askGeminiAI === 'function') {
    const apiRes = await askGeminiAI(cleaned, getRoomChatHistoryForGemini());
    if (apiRes && apiRes.ok && apiRes.html) {
      pushBotReplyHtml(apiRes.html);
      return;
    }
  }
  const aiReply = typeof answerAIChat === 'function'
    ? answerAIChat(cleaned)
    : 'Mình đã ghi nhận yêu cầu của bạn. Hãy thử hỏi về tiền quỹ hoặc lịch trực nhật nhé!';
  pushBotReplyHtml(aiReply);
}

function triggerRoomChatBotReply(rawMessage) {
  const box = document.getElementById('roomChatMessages');
  const reduced = typeof prefersReducedMotion === 'function' && prefersReducedMotion();
  if (!box || reduced) {
    handleRoomMateBotQuery(rawMessage);
    return;
  }
  const existingTyping = document.getElementById('rcTypingIndicator');
  if (existingTyping) existingTyping.remove();
  const typingEl = document.createElement('div');
  typingEl.id = 'rcTypingIndicator';
  typingEl.className = 'flex items-start gap-2.5';
  typingEl.innerHTML = `
    <div class="w-8 h-8 rounded-xl bg-gradient-to-br from-brand-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm" aria-hidden="true">
      <i data-lucide="bot" class="w-4 h-4"></i>
    </div>
    <div class="rc-bubble-bot px-3.5 py-2.5 rounded-2xl rounded-tl-sm">
      <div class="flex items-center gap-2">
        <span class="text-[11px] font-bold text-brand-700">RoomMateBot đang kiểm tra dữ liệu phòng</span>
        <div class="ai-typing-dots" aria-label="AI đang trả lời"><span></span><span></span><span></span></div>
      </div>
    </div>
  `;
  box.appendChild(typingEl);
  if (window.lucide) lucide.createIcons();
  box.scrollTop = box.scrollHeight;

  setTimeout(async () => {
    try {
      await handleRoomMateBotQuery(rawMessage);
    } finally {
      const old = document.getElementById('rcTypingIndicator');
      if (old) old.remove();
    }
  }, 180);
}

function renderFundReportCardHtml(msg) {
  const d = msg.data || buildFundReportSnapshot();
  const hasUnpaid = Array.isArray(d.unpaid) && d.unpaid.length > 0;
  const rowsHtml = hasUnpaid
    ? d.unpaid.map(u => `
        <div class="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 last:border-0">
          <div class="min-w-0">
            <span class="text-xs font-bold text-slate-900 truncate block">${escapeHtml(u.name)}</span>
            <span class="text-[11px] text-slate-500">${u.count} khoản chưa thanh toán</span>
          </div>
          <span class="text-xs font-extrabold text-rose-600 num-tabular shrink-0">${fmtVND(u.owes)}</span>
        </div>
      `).join('')
    : `<div class="py-2 text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
         <i data-lucide="check-circle-2" class="w-4 h-4 shrink-0" aria-hidden="true"></i>
         <span>Tất cả thành viên đã đóng đủ quỹ định kỳ 100%!</span>
       </div>`;

  const noteSummary = d.totalNote > 0
    ? `<p class="text-[11px] text-slate-500 mt-2">Note chi vặt tháng ${escapeHtml(d.month)}: <strong class="text-slate-700 num-tabular">${fmtVND(d.totalNote)}</strong></p>`
    : '';

  return `
    <div class="rc-report-card rounded-2xl border border-amber-200/90 bg-white overflow-hidden shadow-sm max-w-md w-full">
      <div class="px-3.5 py-2.5 bg-amber-50/90 border-b border-amber-200/70 flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <span class="w-6 h-6 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0" aria-hidden="true">
            <i data-lucide="wallet" class="w-3.5 h-3.5"></i>
          </span>
          <div class="min-w-0">
            <p class="text-xs font-extrabold text-slate-900 truncate">Báo cáo tiền cần đóng • ${escapeHtml(d.month)}</p>
            <p class="text-[11px] text-amber-800 font-medium">Hạn đóng: Ngày ${d.dueDay} hàng tháng</p>
          </div>
        </div>
        <span class="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${hasUnpaid ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}">
          ${hasUnpaid ? `${d.unpaid.length} bạn chưa đóng` : ((Number(d.grandTotal || d.curTotal || 0) > 0) ? 'Đủ 100%' : 'Chưa có khoản chi')}
        </span>
      </div>
      <div class="p-3.5">
        <div class="grid grid-cols-2 gap-2 mb-2.5">
          <div class="p-2 rounded-xl bg-slate-50 border border-slate-100">
            <p class="text-[10px] text-slate-500 font-medium">Tổng chi tháng</p>
            <p class="text-xs font-extrabold text-slate-900 num-tabular mt-0.5">${fmtVND(d.grandTotal)}</p>
          </div>
          <div class="p-2 rounded-xl bg-slate-50 border border-slate-100">
            <p class="text-[10px] text-slate-500 font-medium">Trung bình / người</p>
            <p class="text-xs font-extrabold text-brand-700 num-tabular mt-0.5">${fmtVND(d.perPersonAvg)}</p>
          </div>
        </div>
        <div class="divide-y divide-slate-100">${rowsHtml}</div>
        ${noteSummary}
        <div class="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap gap-2">
          <button type="button" data-rc-goto="fund" class="px-3 py-1.5 rounded-lg bg-brand-50 text-brand-700 border border-brand-200 text-[11px] font-semibold hover:bg-brand-100 transition inline-flex items-center gap-1">
            <i data-lucide="qr-code" class="w-3.5 h-3.5" aria-hidden="true"></i> Mở Quỹ & Quét QR
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderChoresReportCardHtml(msg) {
  const d = msg.data || buildChoresReportSnapshot();
  const items = Array.isArray(d.items) ? d.items : [];
  const todayItem = items.find(i => i.isToday) || items[0];
  const restItems = items.filter(i => i !== todayItem).slice(0, 4);

  const bodyHtml = !items.length
    ? `<p class="text-xs text-slate-500 py-2">Chưa có lịch trực nhật nào được tạo.</p>`
    : `
      ${todayItem ? `
        <div class="p-3 rounded-xl bg-brand-50/80 border border-brand-200/80 mb-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-brand-600 text-white">
              ${todayItem.isToday ? 'Trực hôm nay' : escapeHtml(todayItem.dayLabel)}
            </span>
            <span class="text-[11px] font-semibold ${todayItem.done ? 'text-emerald-700' : 'text-amber-700'}">
              ${todayItem.done ? 'Đã hoàn thành' : 'Chưa hoàn thành'}
            </span>
          </div>
          <p class="text-sm font-extrabold text-slate-900 mt-1.5">${escapeHtml(todayItem.memberName)}</p>
          <p class="text-xs text-slate-600 mt-0.5">${escapeHtml(todayItem.taskName)} • ${fmtDateVN(todayItem.date)}</p>
        </div>
      ` : ''}
      ${restItems.length ? `
        <div class="space-y-1.5">
          <p class="text-[10px] font-bold uppercase tracking-wide text-slate-500">Các ngày tiếp theo</p>
          ${restItems.map(it => `
            <div class="flex items-center justify-between gap-2 text-xs py-1 border-b border-slate-100 last:border-0">
              <div class="min-w-0">
                <span class="font-bold text-slate-800">${escapeHtml(it.dayLabel)}</span>
                <span class="text-slate-400 mx-1">•</span>
                <span class="font-semibold text-brand-700">${escapeHtml(it.memberName)}</span>
              </div>
              <span class="text-[11px] text-slate-500 truncate max-w-[140px]">${escapeHtml(it.taskName)}</span>
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;

  return `
    <div class="rc-report-card rounded-2xl border border-brand-200/90 bg-white overflow-hidden shadow-sm max-w-md w-full">
      <div class="px-3.5 py-2.5 bg-brand-50/90 border-b border-brand-200/70 flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <span class="w-6 h-6 rounded-lg bg-brand-600 text-white flex items-center justify-center shrink-0" aria-hidden="true">
            <i data-lucide="calendar-check-2" class="w-3.5 h-3.5"></i>
          </span>
          <p class="text-xs font-extrabold text-slate-900 truncate">Báo cáo lịch trực nhật phòng</p>
        </div>
        <span class="text-[10px] font-semibold text-brand-700 shrink-0">${fmtDateVN(isoDate(0))}</span>
      </div>
      <div class="p-3.5">
        ${bodyHtml}
        <div class="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap gap-2">
          <button type="button" data-rc-goto="chores" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold hover:bg-slate-200/70 transition inline-flex items-center gap-1">
            <i data-lucide="list-checks" class="w-3.5 h-3.5" aria-hidden="true"></i> Xem toàn bộ lịch trực
          </button>
        </div>
      </div>
    </div>
  `;
}


function formatSafeBotHtml(rawText) {
  const escaped = escapeHtml(String(rawText || ''));
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>');
}

function renderRoomChatMessages(scrollToBottom = false) {
  const box = document.getElementById('roomChatMessages');
  if (!box) return;
  const msgs = getRoomChatMessages();
  const myPhone = currentUser ? normalizePhone(currentUser.phone) : '';
  let lastDate = '';

  box.innerHTML = msgs.map(msg => {
    let divider = '';
    if (msg.dateIso && msg.dateIso !== lastDate) {
      lastDate = msg.dateIso;
      const dateText = msg.dateIso === isoDate(0) ? `Hôm nay • ${fmtDateVN(msg.dateIso)}` : fmtDateVN(msg.dateIso);
      divider = `
        <div class="flex items-center justify-center my-2">
          <span class="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200/70">${dateText}</span>
        </div>
      `;
    }

    const isBot = msg.kind === 'bot_text' || msg.isBot || msg.senderPhone === 'bot';
    const isMe = !isBot && myPhone && msg.senderPhone && msg.senderPhone === myPhone;

    if (msg.kind === 'report_fund' || msg.kind === 'report_chores') {
      const cardHtml = msg.kind === 'report_fund' ? renderFundReportCardHtml(msg) : renderChoresReportCardHtml(msg);
      return `
        ${divider}
        <div class="flex items-start gap-2.5 ${isMe ? 'flex-row-reverse' : ''}">
          ${isBot
            ? `<div class="w-8 h-8 rounded-xl bg-gradient-to-br from-brand-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm" aria-hidden="true"><i data-lucide="bot" class="w-4 h-4"></i></div>`
            : `<div class="avatar-badge w-8 h-8 text-[11px] shrink-0" aria-hidden="true">${escapeHtml(getInitials(msg.senderName))}</div>`
          }
          <div class="min-w-0 flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-[92%] sm:max-w-[84%]">
            <div class="flex items-center gap-1.5 mb-1">
              <span class="text-[11px] font-bold text-slate-700">${escapeHtml(msg.senderName)}</span>
              ${isBot ? '<span class="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-700">AI</span>' : ''}
              <span class="text-[10px] text-slate-400 num-tabular">${escapeHtml(msg.timeLabel || '')}</span>
            </div>
            ${cardHtml}
          </div>
        </div>
      `;
    }

    if (isBot) {
      return `
        ${divider}
        <div class="flex items-start gap-2.5">
          <div class="w-8 h-8 rounded-xl bg-gradient-to-br from-brand-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm" aria-hidden="true">
            <i data-lucide="bot" class="w-4 h-4"></i>
          </div>
          <div class="min-w-0 max-w-[88%] sm:max-w-[78%]">
            <div class="flex items-center gap-1.5 mb-1">
              <span class="text-[11px] font-bold text-slate-800">RoomMateBot</span>
              <span class="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-700">AI</span>
              <span class="text-[10px] text-slate-400 num-tabular">${escapeHtml(msg.timeLabel || '')}</span>
            </div>
            <div class="chat-bubble rc-bubble-bot px-3.5 py-2.5 rounded-2xl rounded-tl-sm text-xs leading-relaxed">
              ${formatSafeBotHtml(msg.text || String(msg.html || '').replace(/<[^>]*>/g, ''))}
            </div>
          </div>
        </div>
      `;
    }

    return `
      ${divider}
      <div class="flex items-start gap-2.5 ${isMe ? 'flex-row-reverse' : ''}">
        <div class="avatar-badge w-8 h-8 text-[11px] shrink-0" aria-hidden="true">${escapeHtml(getInitials(msg.senderName))}</div>
        <div class="min-w-0 flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-[84%] sm:max-w-[74%]">
          <div class="flex items-center gap-1.5 mb-1">
            <span class="text-[11px] font-bold text-slate-700">${escapeHtml(isMe ? 'Bạn' : msg.senderName)}</span>
            <span class="text-[10px] text-slate-400 num-tabular">${escapeHtml(msg.timeLabel || '')}</span>
          </div>
          <div class="chat-bubble px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed ${
            isMe ? 'bg-brand-600 text-white rounded-tr-sm rc-bubble-me' : 'bg-slate-100 text-slate-800 rounded-tl-sm rc-bubble-other'
          }">
            ${highlightMentionsHtml(msg.text)}
          </div>
        </div>
      </div>
    `;
  }).join('');

  box.querySelectorAll('[data-rc-goto]').forEach(btn => {
    btn.onclick = () => setTab(btn.dataset.rcGoto);
  });

  if (window.lucide) lucide.createIcons();
  if (scrollToBottom) {
    requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
  }
}

function renderRoomChatSidePanel() {
  if (typeof ensureChoreScheduleFresh === 'function') ensureChoreScheduleFresh(false);
  const ai = computeAIAnalysis();
  const dueDay = Number(state.paymentDueDay || 5);
  const todayItem = (state.schedule || []).find(s => s.date === isoDate(0)) || (state.schedule || [])[0];

  const roomLabel = document.getElementById('rcHeaderRoomName');
  const memberCountLabel = document.getElementById('rcHeaderMemberCount');
  if (roomLabel) roomLabel.textContent = state.roomName;
  if (memberCountLabel) memberCountLabel.textContent = `${state.members.length} thành viên + @RoomMateBot`;

  const fundSummaryEl = document.getElementById('rcSideFundSummary');
  if (fundSummaryEl) {
    fundSummaryEl.innerHTML = ai.unpaidList.length
      ? `Còn <strong class="text-rose-600">${ai.unpaidList.length} bạn</strong> chưa đóng (tổng <strong class="num-tabular">${fmtVND(ai.totalUnpaid)}</strong>) • Hạn ngày ${dueDay}`
      : `Đã đóng đủ quỹ định kỳ • Tổng chi: <strong class="num-tabular">${fmtVND(ai.curTotal)}</strong>`;
  }

  const choreSummaryEl = document.getElementById('rcSideChoreSummary');
  if (choreSummaryEl) {
    choreSummaryEl.innerHTML = todayItem
      ? `Hôm nay: <strong>${escapeHtml(getMember(todayItem.memberId).name)}</strong> — ${escapeHtml(todayItem.taskName)}`
      : 'Chưa có lịch trực nhật nào.';
  }

  const membersListEl = document.getElementById('rcSideMembersList');
  if (membersListEl) {
    const botRow = `
      <button type="button" data-rc-insert-mention="@RoomMateBot " class="w-full flex items-center justify-between gap-2 p-2 rounded-xl hover:bg-brand-50 transition text-left">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-8 h-8 rounded-xl bg-gradient-to-br from-brand-600 to-indigo-600 text-white flex items-center justify-center shrink-0">
            <i data-lucide="bot" class="w-4 h-4" aria-hidden="true"></i>
          </div>
          <div class="min-w-0">
            <p class="text-xs font-bold text-slate-900 truncate">@RoomMateBot</p>
            <p class="text-[10px] text-emerald-600 font-semibold">AI phòng • Luôn trực tuyến</p>
          </div>
        </div>
        <span class="text-[10px] font-semibold text-brand-700 bg-brand-50 px-2 py-0.5 rounded-full shrink-0">Gọi AI</span>
      </button>
    `;
    const memberRows = (state.members || []).map(m => `
      <button type="button" data-rc-insert-mention="@${escapeHtml(m.name)} " class="w-full flex items-center justify-between gap-2 p-2 rounded-xl hover:bg-slate-50 transition text-left">
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="avatar-badge w-8 h-8 text-[11px] shrink-0">${escapeHtml(getInitials(m.name))}</span>
          <div class="min-w-0">
            <p class="text-xs font-semibold text-slate-800 truncate">${escapeHtml(m.name)}</p>
            <p class="text-[10px] text-slate-400 truncate">${escapeHtml(m.phone || 'Thành viên phòng')}</p>
          </div>
        </div>
        <span class="text-[10px] text-slate-400 shrink-0">@Tag</span>
      </button>
    `).join('');
    membersListEl.innerHTML = botRow + memberRows;

    membersListEl.querySelectorAll('[data-rc-insert-mention]').forEach(btn => {
      btn.onclick = () => insertTextIntoRoomChatInput(btn.dataset.rcInsertMention);
    });
  }

  if (window.lucide) lucide.createIcons();
}

function insertTextIntoRoomChatInput(snippet) {
  const input = document.getElementById('roomChatInput');
  if (!input) return;
  const cur = input.value;
  input.value = cur && !cur.endsWith(' ') ? `${cur} ${snippet}` : `${cur}${snippet}`;
  input.focus();
  closeMentionMenu();
}

function getMentionCandidates(filterText) {
  const q = (filterText || '').toLowerCase();
  const list = [
    {
      handle: '@RoomMateBot',
      label: 'RoomMateBot',
      sub: 'AI báo tiền quỹ, lịch trực nhật, ghi Note & phân tích',
      isBot: true
    },
    ...(state.members || []).map(m => ({
      handle: `@${m.name}`,
      label: m.name,
      sub: m.phone || 'Thành viên trong phòng',
      isBot: false
    }))
  ];
  if (!q) return list;
  return list.filter(x =>
    x.label.toLowerCase().includes(q) || x.handle.toLowerCase().includes(q)
  );
}

function openMentionMenu(filterText) {
  const menu = document.getElementById('roomChatMentionMenu');
  if (!menu) return;
  rcMentionCandidates = getMentionCandidates(filterText);
  if (!rcMentionCandidates.length) {
    closeMentionMenu();
    return;
  }
  rcMentionOpen = true;
  rcMentionIndex = Math.min(rcMentionIndex, rcMentionCandidates.length - 1);
  menu.classList.remove('hidden');
  renderMentionMenu();
}

function closeMentionMenu() {
  const menu = document.getElementById('roomChatMentionMenu');
  rcMentionOpen = false;
  rcMentionIndex = 0;
  if (menu) menu.classList.add('hidden');
}

function renderMentionMenu() {
  const menu = document.getElementById('roomChatMentionMenu');
  if (!menu) return;
  menu.innerHTML = rcMentionCandidates.map((item, idx) => `
    <button type="button" data-mention-idx="${idx}" role="option" aria-selected="${idx === rcMentionIndex}" class="w-full flex items-center gap-2.5 px-3 py-2 text-left rounded-xl transition ${
      idx === rcMentionIndex ? 'bg-brand-50 text-brand-900' : 'hover:bg-slate-50 text-slate-800'
    }">
      ${item.isBot
        ? `<span class="w-7 h-7 rounded-lg bg-gradient-to-br from-brand-600 to-indigo-600 text-white flex items-center justify-center shrink-0"><i data-lucide="sparkles" class="w-3.5 h-3.5" aria-hidden="true"></i></span>`
        : `<span class="avatar-badge w-7 h-7 text-[10px] shrink-0">${escapeHtml(getInitials(item.label))}</span>`
      }
      <div class="min-w-0 flex-1">
        <p class="text-xs font-bold truncate">${escapeHtml(item.handle)}</p>
        <p class="text-[11px] text-slate-500 truncate">${escapeHtml(item.sub)}</p>
      </div>
      ${item.isBot ? '<span class="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-700 shrink-0">AI</span>' : ''}
    </button>
  `).join('');

  menu.querySelectorAll('[data-mention-idx]').forEach(btn => {
    btn.onclick = () => applyMentionSelection(Number(btn.dataset.mentionIdx));
  });
  if (window.lucide) lucide.createIcons();
}

function applyMentionSelection(idx) {
  const item = rcMentionCandidates[idx];
  const input = document.getElementById('roomChatInput');
  if (!item || !input) return;
  const val = input.value;
  const pos = input.selectionStart ?? val.length;
  const before = val.slice(0, pos);
  const after = val.slice(pos);
  const replacedBefore = before.replace(/@[^\s@]*$/, `${item.handle} `);
  input.value = replacedBefore + after;
  input.focus();
  closeMentionMenu();
}

function sendRoomChatText(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return;
  const maxLen = typeof MAX_CHAT_LENGTH !== 'undefined' ? MAX_CHAT_LENGTH : 1000;
  if (text.length > maxLen) {
    showToast(`Tin nhắn tối đa ${maxLen.toLocaleString('vi-VN')} ký tự (hiện có ${text.length.toLocaleString('vi-VN')} ký tự).`, 'error');
    return;
  }

  pushRoomChatMessage({
    id: generateUid('rc_msg'),
    kind: 'text',
    senderName: currentUser ? currentUser.name : 'Thành viên',
    senderPhone: currentUser ? normalizePhone(currentUser.phone) : '',
    createdAt: new Date().toISOString(),
    timeLabel: formatTimeNow(),
    dateIso: isoDate(0),
    text
  });

  if (/@(?:RoomMateBot|Bot)\b/i.test(text)) {
    triggerRoomChatBotReply(text);
  }
}

function renderRoomChat() {
  if (state && state.activeTab === 'roomchat') {
    rcUnreadCount = 0;
    updateRoomChatBadge();
  }
  renderRoomChatMessages(true);
  renderRoomChatSidePanel();
}

function initRoomChatEvents() {
  const form = document.getElementById('roomChatForm');
  const input = document.getElementById('roomChatInput');

  if (form && input) {
    form.onsubmit = (e) => {
      e.preventDefault();
      closeMentionMenu();
      const val = input.value.trim();
      if (!val) return;
      input.value = '';
      sendRoomChatText(val);
    };

    input.addEventListener('input', () => {
      const pos = input.selectionStart ?? input.value.length;
      const before = input.value.slice(0, pos);
      const match = before.match(/(?:^|\s)@([^\s@]*)$/);
      if (match) {
        openMentionMenu(match[1]);
      } else {
        closeMentionMenu();
      }
    });

    input.addEventListener('keydown', (e) => {
      if (!rcMentionOpen) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        rcMentionIndex = (rcMentionIndex + 1) % rcMentionCandidates.length;
        renderMentionMenu();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        rcMentionIndex = (rcMentionIndex - 1 + rcMentionCandidates.length) % rcMentionCandidates.length;
        renderMentionMenu();
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        applyMentionSelection(rcMentionIndex);
      } else if (e.key === 'Escape') {
        closeMentionMenu();
      }
    });
  }

  document.addEventListener('click', (e) => {
    if (!rcMentionOpen) return;
    const menu = document.getElementById('roomChatMentionMenu');
    const trigger = document.getElementById('rcMentionBtn');
    if (menu && !menu.contains(e.target) && e.target !== input && (!trigger || !trigger.contains(e.target))) {
      closeMentionMenu();
    }
  });

  const mentionBtn = document.getElementById('rcMentionBtn');
  if (mentionBtn) {
    mentionBtn.onclick = () => {
      if (!input) return;
      const cur = input.value;
      if (!/@RoomMateBot/i.test(cur)) {
        input.value = `@RoomMateBot ${cur}`.trim() + ' ';
      }
      input.focus();
      openMentionMenu('');
    };
  }

  ['rcReportFundBtn', 'rcSideReportFundBtn'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => postFundReportToChat(false);
  });

  ['rcReportChoresBtn', 'rcSideReportChoresBtn'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => postChoresReportToChat(false);
  });

  const clearBtn = document.getElementById('rcClearChatBtn');
  if (clearBtn) {
    clearBtn.onclick = () => {
      if (!window.confirm('Xóa lịch sử đoạn chat phòng trọ hiện tại?')) return;
      if (typeof trackDeletedRoomItem === 'function' && Array.isArray(state.roomChatMessages)) {
        state.roomChatMessages.forEach(m => { if (m && m.id) trackDeletedRoomItem(m.id); });
      }
      state.roomChatMessages = createDefaultRoomChatMessages();
      saveState();
      renderRoomChatMessages(true);
      showToast('Đã làm mới đoạn chat phòng trọ.', 'dark');
    };
  }

  document.querySelectorAll('.rc-quick-chip').forEach(chip => {
    chip.onclick = () => {
      const cmd = chip.dataset.rcCmd || chip.textContent.trim();
      sendRoomChatText(cmd);
    };
  });
}
