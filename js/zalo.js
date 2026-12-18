/* ==========================================================================
   zalo.js - Nhắc việc Zalo / SMS / Email, Mẫu thông báo nhóm & Bot Webhook
   ========================================================================== */

function buildIndividualDutyMessage(item) {
  const m = getMember(item.memberId);
  const isToday = item.date === isoDate(0);
  const whenLabel = isToday ? 'hôm nay' : `${DAY_FULL[item.dayOfWeek]} (${fmtDateVN(item.date)})`;
  return `Chào ${m.name} ơi! Nhắc nhẹ từ RoomMate Hub: ${whenLabel} đến lượt bạn trực nhật "${item.taskName}" nhé. Xong việc nhớ tick hoàn thành trên Web App nha!`;
}

async function sendWebhookPayload(payload, successMsg) {
  if (!state.webhookUrl) {
    showToast('Chưa cấu hình Webhook. Vui lòng dán URL Apps Script trong Cài đặt.', 'error');
    return false;
  }
  try {
    await fetch(state.webhookUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    showToast(successMsg, 'success');
    return true;
  } catch (e) {
    showToast('Không thể gửi dữ liệu tới Webhook.', 'error');
    return false;
  }
}

async function triggerWebhook(item) {
  const m = getMember(item.memberId);
  const ok = await sendWebhookPayload({
    event: 'duty_reminder',
    room: state.roomName,
    date: item.date,
    memberName: m.name,
    memberPhone: m.phone,
    memberEmail: m.email || '',
    task: item.taskName,
    message: buildIndividualDutyMessage(item)
  }, `Đã gửi nhắc trực nhật qua Bot cho ${m.name}!`);
  if (ok) {
    item.reminded = true;
    logHistory(`Đã gửi Bot (Webhook) nhắc trực nhật cho ${m.name}.`);
    saveState();
    renderAll();
  }
}

async function syncScheduleToBot() {
  const scheduleRows = state.schedule.map(s => {
    const m = getMember(s.memberId);
    return {
      date: s.date,
      dayLabel: DAY_FULL[s.dayOfWeek],
      memberName: m.name,
      memberPhone: m.phone,
      memberEmail: m.email || '',
      taskName: s.taskName,
      done: !!s.done
    };
  });
  const membersRows = state.members.map(m => ({
    name: m.name,
    phone: m.phone,
    email: m.email || ''
  }));
  const ok = await sendWebhookPayload({
    event: 'sync_schedule',
    room: state.roomName,
    members: membersRows,
    schedule: scheduleRows
  }, 'Đã đồng bộ danh sách thành viên & lịch trực 7 ngày sang Google Sheets!');
  if (ok) {
    logHistory('Đã đồng bộ lịch trực 7 ngày & thành viên sang Bot Google Apps Script.');
    saveState();
    renderStatsHistory();
  }
}

async function sendMonthlyReportToBot() {
  const ai = computeAIAnalysis();
  const curM = monthKey(0);
  const debts = ai.unpaidList.map(x => ({
    memberName: x.member.name,
    memberPhone: x.member.phone,
    memberEmail: x.member.email || '',
    amountOwed: Math.round(x.owes),
    itemCount: x.count
  }));
  const noteItems = ai.noteReport.entries.map(([buyerName, total]) => ({
    buyerName,
    total: Math.round(total)
  }));
  const ok = await sendWebhookPayload({
    event: 'monthly_fund_report',
    room: state.roomName,
    month: curM,
    totalFund: Math.round(ai.curFundTotal),
    totalNote: Math.round(ai.noteReport.total),
    grandTotal: Math.round(ai.curTotal),
    perPersonAvg: Math.round(ai.perPersonAvg),
    debts,
    noteItems
  }, debts.length ? `Đã gửi báo cáo tiền cần đóng cho ${debts.length} bạn qua Bot!` : 'Cả phòng đã đóng đủ, đã gửi báo cáo tổng kết sang Bot!');
  if (ok) {
    logHistory(`Đã gửi báo cáo tiền tháng ${curM} sang Bot nhắc riêng.`);
    saveState();
    renderStatsHistory();
  }
}

function renderZaloSection() {
  const upcoming = state.schedule.slice(0, 2);
  const remindWrap = document.getElementById('directRemindCards');
  if (!upcoming.length) {
    remindWrap.innerHTML = `<div class="md:col-span-2 p-4 rounded-xl bg-white border border-brand-100 text-xs text-slate-500 text-center">Chưa có lịch trực nhật nào. Hãy thêm thành viên và tạo lịch ở mục <strong>Lịch trực nhật</strong>.</div>`;
  } else {
  remindWrap.innerHTML = upcoming.map(item => {
    const m = getMember(item.memberId);
    const phone = normalizePhone(m.phone);
    const isToday = item.date === isoDate(0);
    const msg = buildIndividualDutyMessage(item);
    const smsHref = phone ? `sms:${phone}?body=${encodeURIComponent(msg)}` : '';
    const mailHref = m.email
      ? `mailto:${m.email}?subject=${encodeURIComponent(`[RoomMate Hub] Nhắc trực nhật: ${item.taskName}`)}&body=${encodeURIComponent(msg)}`
      : '';

    return `
      <div class="p-3.5 rounded-xl bg-white border border-brand-100 space-y-2.5 shadow-sm">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${isToday ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600'}">${isToday ? 'Hôm nay' : 'Ngày mai'}</span>
            <h4 class="text-sm font-bold text-slate-900 mt-1">${escapeHtml(m.name)}</h4>
            <p class="text-xs text-slate-600">${escapeHtml(item.taskName)} • ${fmtDateVN(item.date)}</p>
            <p class="text-[11px] text-slate-400 mt-0.5">${phone ? `Zalo/SĐT: ${escapeHtml(phone)}` : 'Chưa có SĐT'}</p>
          </div>
          ${item.reminded ? '<span class="text-[10px] font-semibold text-brand-700 bg-brand-50 px-2 py-0.5 rounded-full">Đã nhắc</span>' : ''}
        </div>
        <div class="flex flex-wrap gap-1.5">
          <button data-send-zalo="${item.id}" class="flex-1 min-w-[90px] py-2 px-2.5 rounded-lg bg-brand-600 text-white text-[11px] font-semibold hover:bg-brand-700 inline-flex items-center justify-center gap-1"><i data-lucide="send" class="w-3 h-3"></i> Mở Zalo</button>
          ${phone ? `<a href="${smsHref}" class="py-2 px-2.5 rounded-lg border border-slate-200 text-slate-700 text-[11px] font-semibold hover:bg-slate-50 inline-flex items-center gap-1"><i data-lucide="message-square" class="w-3 h-3"></i> SMS</a>` : ''}
          ${m.email ? `<a href="${mailHref}" class="py-2 px-2.5 rounded-lg border border-slate-200 text-slate-700 text-[11px] font-semibold hover:bg-slate-50 inline-flex items-center gap-1"><i data-lucide="mail" class="w-3 h-3"></i> Email</a>` : ''}
          <button data-copy-item="${item.id}" class="py-2 px-2.5 rounded-lg border border-slate-200 text-slate-700 text-[11px] font-semibold hover:bg-slate-50">Copy</button>
          ${state.webhookUrl ? `<button data-webhook-item="${item.id}" class="py-2 px-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">Webhook</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
  }

  document.querySelectorAll('[data-send-zalo]').forEach(btn => {
    btn.onclick = () => {
      const item = state.schedule.find(s => s.id === btn.dataset.sendZalo);
      if (!item) return;
      const m = getMember(item.memberId);
      copyText(buildIndividualDutyMessage(item), `Đã copy tin nhắn nhắc ${m.name}!`);
      item.reminded = true;
      saveState();
      const phone = normalizePhone(m.phone);
      if (phone) window.open(`https://zalo.me/${phone}`, '_blank', 'noopener');
      renderZaloSection();
    };
  });

  document.querySelectorAll('[data-copy-item]').forEach(btn => {
    btn.onclick = () => {
      const item = state.schedule.find(s => s.id === btn.dataset.copyItem);
      if (item) copyText(buildIndividualDutyMessage(item), 'Đã sao chép lời nhắc!');
    };
  });

  document.querySelectorAll('[data-webhook-item]').forEach(btn => {
    btn.onclick = () => {
      const item = state.schedule.find(s => s.id === btn.dataset.webhookItem);
      if (item) triggerWebhook(item);
    };
  });

  const badge = document.getElementById('botStatusBadge');
  if (badge) {
    if (state.webhookUrl) {
      badge.textContent = 'Đã kết nối Bot';
      badge.className = 'self-start sm:self-auto text-[11px] font-semibold px-2.5 py-1 rounded-full bg-brand-50 border border-brand-200 text-brand-700 shrink-0';
    } else {
      badge.textContent = 'Chưa gắn URL';
      badge.className = 'self-start sm:self-auto text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-600 shrink-0';
    }
  }
  renderZaloPreview();
}

function renderZaloPreview() {
  const type = document.getElementById('zaloTemplateType').value;
  const tone = document.getElementById('zaloTone').value;
  const ai = computeAIAnalysis();
  const todayItem = state.schedule.find(s => s.date === isoDate(0)) || state.schedule[0];
  const nextItem = state.schedule.find(s => s.date === isoDate(1));
  const lines = [];

  if (tone === 'friendly') lines.push(`📢 CẬP NHẬT ${state.roomName.toUpperCase()} (${fmtDateVN(isoDate(0))})`);
  else if (tone === 'polite') lines.push(`Thông báo ${state.roomName} ngày ${fmtDateVN(isoDate(0))}`);
  else lines.push(`[${state.roomName}] ${fmtDateVN(isoDate(0))}`);

  if (type === 'all' || type === 'fund') {
    lines.push('', `💰 Quỹ phòng: ${fmtVND(ai.curFundTotal)} | Note chi vặt: ${fmtVND(ai.noteReport.total)} (Tổng: ${fmtVND(ai.curTotal)})`);
    if (ai.unpaidList.length) {
      lines.push('Chưa đóng đủ:');
      ai.unpaidList.forEach(x => lines.push(`- ${x.member.name}: ${fmtVND(x.owes)}`));
    } else {
      lines.push('✅ Đã đóng đủ 100%!');
    }
  }
  if (type === 'all' || type === 'chore') {
    lines.push('');
    if (todayItem) lines.push(`🧹 Trực nhật hôm nay: ${getMember(todayItem.memberId).name} (${todayItem.taskName})`);
    if (nextItem) lines.push(`📅 Ngày mai: ${getMember(nextItem.memberId).name} (${nextItem.taskName})`);
  }
  lines.push('', tone === 'friendly' ? 'Cả nhà check trên RoomMate Hub nhé! ❤️' : 'Mong mọi người phối hợp hoàn thành đúng lịch.');
  document.getElementById('zaloMessagePreview').value = lines.join('\n');
}

function initZaloEvents() {
  document.getElementById('zaloTemplateType').onchange = renderZaloPreview;
  document.getElementById('zaloTone').onchange = renderZaloPreview;
  document.getElementById('regenerateZaloBtn').onclick = () => renderZaloPreview();
  document.getElementById('copyZaloBtn').onclick = () =>
    copyText(document.getElementById('zaloMessagePreview').value, 'Đã sao chép thông báo Zalo!');
  document.getElementById('syncScheduleBotBtn').onclick = syncScheduleToBot;
  document.getElementById('sendMonthlyBotBtn').onclick = sendMonthlyReportToBot;

  document.getElementById('browserNotifyTestBtn').onclick = async () => {
    const todayItem = state.schedule.find(s => s.date === isoDate(0)) || state.schedule[0];
    const msg = todayItem ? buildIndividualDutyMessage(todayItem) : 'Hôm nay đến lượt trực nhật phòng!';
    if (!('Notification' in window)) {
      showToast('Trình duyệt không hỗ trợ thông báo đẩy.', 'error');
      return;
    }
    try {
      let perm = Notification.permission;
      if (perm === 'default') perm = await Notification.requestPermission();
      if (perm === 'granted') {
        new Notification('RoomMate Hub – Nhắc trực nhật', { body: msg });
        showToast('Đã gửi thông báo thử!', 'success');
      } else {
        showToast('Bạn chưa cấp quyền thông báo.', 'error');
      }
    } catch (e) {
      showToast('Không thể kích hoạt thông báo ở chế độ xem này.', 'dark');
    }
  };
}
