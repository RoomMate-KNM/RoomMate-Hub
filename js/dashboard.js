/* ==========================================================================
   dashboard.js - Trang Tổng quan (Bento KPIs, Note nhanh, Trực nhật, Empty States)
   ========================================================================== */

function renderDashboard() {
  if (typeof ensureChoreScheduleFresh === 'function') ensureChoreScheduleFresh(false);
  const ai = computeAIAnalysis();
  const todayItemsRaw = state.schedule.filter(s => s.date === isoDate(0));
  const todayItems = todayItemsRaw;
  const allTodayDone = todayItems.length > 0 && todayItems.every(it => it.done);
  const todayItem = todayItems[0] || null;
  const todayMember = todayItem ? getMember(todayItem.memberId) : null;
  const doneChores = state.schedule.filter(s => s.done).length;
  const chorePct = state.schedule.length ? Math.round((doneChores / state.schedule.length) * 100) : 0;
  const clampedBudgetPct = Math.min(100, Math.max(0, ai.budgetPct));

  document.getElementById('kpiCards').innerHTML = `
    <div class="card kpi-card p-4">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <p class="text-[11px] font-semibold text-slate-500">Tổng chi (quỹ + note)</p>
          <p class="text-[15px] sm:text-xl font-extrabold text-slate-900 mt-1 leading-tight break-words num-tabular" data-count-target="${Math.round(ai.curTotal)}" data-count-format="vnd" data-count-key="kpi_total">${fmtVND(ai.curTotal)}</p>
        </div>
        <div class="kpi-icon-badge bg-brand-50 text-brand-600">
          <i data-lucide="wallet" class="w-4 h-4"></i>
        </div>
      </div>
      <div class="mt-2.5 space-y-1">
        <div class="mini-progress-track">
          <div class="mini-progress-fill" style="width: ${clampedBudgetPct}%; ${ai.budgetPct > 90 ? 'background: linear-gradient(90deg, #f43f5e, #e11d48);' : ''}"></div>
        </div>
        <p class="text-[11px] ${ai.budgetPct > 90 ? 'text-rose-600 font-semibold' : 'text-brand-700 font-medium'}">${ai.budgetPct}% ngân sách tháng</p>
      </div>
    </div>

    <div class="card kpi-card p-4">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <p class="text-[11px] font-semibold text-slate-500">Trung bình / người</p>
          <p class="text-[15px] sm:text-xl font-extrabold text-slate-900 mt-1 leading-tight break-words num-tabular" data-count-target="${Math.round(ai.perPersonAvg)}" data-count-format="vnd" data-count-key="kpi_avg">${fmtVND(ai.perPersonAvg)}</p>
        </div>
        <div class="kpi-icon-badge bg-sky-50 text-sky-600">
          <i data-lucide="users" class="w-4 h-4"></i>
        </div>
      </div>
      <p class="text-[11px] text-slate-500 mt-3 flex items-center gap-1">
        <i data-lucide="receipt" class="w-3 h-3 text-slate-400"></i>
        <span>Note vặt: <strong class="text-slate-700 num-tabular">${fmtVND(ai.noteReport.total)}</strong></span>
      </p>
    </div>

    <div class="card kpi-card p-4">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <p class="text-[11px] font-semibold text-slate-500">Còn chưa thu (tháng này)</p>
          <p class="text-[15px] sm:text-xl font-extrabold ${ai.totalUnpaid > 0 ? 'text-amber-600' : 'text-emerald-600'} mt-1 leading-tight break-words num-tabular" data-count-target="${Math.round(ai.totalUnpaid)}" data-count-format="vnd" data-count-key="kpi_unpaid">${fmtVND(ai.totalUnpaid)}</p>
        </div>
        <div class="kpi-icon-badge ${ai.totalUnpaid > 0 ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}">
          <i data-lucide="${ai.totalUnpaid > 0 ? 'clock-4' : 'check-circle-2'}" class="w-4 h-4"></i>
        </div>
      </div>
      <p class="text-[11px] text-slate-500 mt-3">${ai.unpaidList.length > 0 ? `${ai.unpaidList.length} bạn chưa đóng đủ` : 'Không có khoản nợ tồn đọng'}</p>
    </div>

    <div class="card kpi-card p-4">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <p class="text-[11px] font-semibold text-slate-500">Điểm sức khỏe AI</p>
          <p class="text-lg sm:text-xl font-extrabold ${ai.curTotal === 0 ? 'text-slate-400' : ai.score >= 80 ? 'text-brand-700' : ai.score >= 60 ? 'text-amber-600' : 'text-rose-600'} mt-1 truncate num-tabular" data-count-target="${ai.curTotal > 0 ? ai.score : 0}" data-count-format="score" data-count-key="kpi_score">${ai.curTotal > 0 ? `${ai.score}/100` : '--'}</p>
        </div>
        <div class="kpi-icon-badge bg-violet-50 text-violet-600">
          <i data-lucide="sparkles" class="w-4 h-4"></i>
        </div>
      </div>
      <div class="mt-2.5 space-y-1">
        <div class="mini-progress-track">
          <div class="mini-progress-fill" style="width: ${chorePct}%; background: linear-gradient(90deg, #8b5cf6, #6366f1);"></div>
        </div>
        <p class="text-[11px] text-slate-500">Trực nhật: <strong class="text-slate-700">${doneChores}/${state.schedule.length}</strong> xong</p>
      </div>
    </div>
  `;

  if (typeof animateDashboardKPIs === 'function') animateDashboardKPIs();

  if (todayItem && todayMember && todayMember.id) {
    const phone = normalizePhone(todayMember.phone);
    const msg = buildIndividualDutyMessage(todayItem);
    document.getElementById('todayDutySummary').innerHTML = `
      ${todayItems.length <= 1 ? `
      <div class="flex items-center gap-3.5 mt-1">
        <div class="avatar-glass w-12 h-12 text-base">${escapeHtml(getInitials(todayMember.name))}</div>
        <div class="min-w-0">
          <h3 class="text-xl sm:text-2xl font-extrabold leading-tight break-words">${escapeHtml(todayMember.name)}</h3>
          <p class="text-sm text-white/90 font-medium mt-0.5">${escapeHtml(todayItem.taskName)}</p>
        </div>
      </div>` : `
      <div class="space-y-2 mt-1">
        ${todayItems.map(it => {
          const mm = getMember(it.memberId);
          return `<div class="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-white/10 border border-white/15">
            <div class="flex items-center gap-2.5 min-w-0">
              <div class="avatar-glass w-9 h-9 text-xs shrink-0">${escapeHtml(getInitials(mm.name))}</div>
              <div class="min-w-0">
                <p class="text-sm font-extrabold leading-tight break-words">${escapeHtml(mm.name)}</p>
                <p class="text-xs text-white/90">${escapeHtml(it.taskName)}</p>
              </div>
            </div>
            <button type="button" data-dash-toggle-chore="${it.id}" class="shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${it.done ? 'bg-emerald-400/30 text-emerald-50 border border-emerald-300/40' : 'bg-white/20 text-white hover:bg-white/30'}">${it.done ? '✓ Xong' : 'Đánh dấu xong'}</button>
          </div>`;
        }).join('')}
      </div>`}
      <div class="flex flex-wrap items-center gap-2 mt-3 text-xs text-white/85">
        <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 border border-white/15">
          <i data-lucide="calendar" class="w-3.5 h-3.5"></i> ${DAY_FULL[todayItem.dayOfWeek]}, ${fmtDateVN(todayItem.date)}
        </span>
        <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg ${allTodayDone ? 'bg-emerald-400/25 border border-emerald-300/40 text-emerald-100' : 'bg-white/10 border border-white/15'}">
          <i data-lucide="${allTodayDone ? 'check-circle-2' : 'clock'}" class="w-3.5 h-3.5"></i> ${allTodayDone ? 'Đã hoàn thành' : (todayItems.some(it => it.done) ? `Đã xong ${todayItems.filter(it => it.done).length}/${todayItems.length} việc` : 'Chưa hoàn thành')}
        </span>
      </div>
    `;
    document.getElementById('todayDutyActions').innerHTML = `
      <button id="dashRemindZaloBtn" class="px-4 py-2.5 rounded-xl bg-white text-brand-800 text-xs font-bold hover:bg-brand-50 transition inline-flex items-center justify-center gap-1.5 shadow-md">
        <i data-lucide="send" class="w-3.5 h-3.5"></i> Nhắn Zalo nhắc
      </button>
      <button id="dashToggleDoneBtn" class="px-4 py-2.5 rounded-xl bg-white/15 border border-white/25 text-white text-xs font-semibold hover:bg-white/25 transition inline-flex items-center justify-center gap-1.5 backdrop-blur-sm">
        <i data-lucide="${allTodayDone ? 'rotate-ccw' : 'check-circle-2'}" class="w-3.5 h-3.5"></i> ${allTodayDone ? 'Hoàn tác' : 'Xác nhận xong'}
      </button>
    `;
    document.getElementById('dashRemindZaloBtn').onclick = () => {
      copyText(msg, `Đã sao chép lời nhắc cho ${todayMember.name}!`);
      if (phone) {
        window.open(`https://zalo.me/${phone}`, '_blank', 'noopener');
      } else {
        showToast(`${todayMember.name} chưa có số điện thoại Zalo. Hãy cập nhật trong mục Thành viên.`, 'error');
      }
    };
    document.querySelectorAll('[data-dash-toggle-chore]').forEach(btn => {
      btn.onclick = (ev) => {
        const it = state.schedule.find(s => s.id === btn.dataset.dashToggleChore);
        if (!it) return;
        const mm = getMember(it.memberId);
        it.done = !it.done;
        if (it.done && typeof triggerConfetti === 'function') triggerConfetti(ev.currentTarget);
        logHistory(`${mm.name} ${it.done ? 'đã hoàn thành' : 'mở lại'} trực nhật "${it.taskName}".`);
        saveState();
        renderAll();
      };
    });
    document.getElementById('dashToggleDoneBtn').onclick = (ev) => {
      const targetAllDone = !todayItems.every(it => it.done);
      todayItems.forEach(it => { it.done = targetAllDone; });
      if (targetAllDone && typeof triggerConfetti === 'function') triggerConfetti(ev.currentTarget);
      logHistory(`${todayItems.map(it => getMember(it.memberId).name).join(', ')} ${targetAllDone ? 'đã hoàn thành' : 'mở lại'} trực nhật hôm nay.`);
      saveState();
      renderAll();
    };
  } else {
    const nextShift = (state.schedule || []).find(s => s && s.date > isoDate(0));
    const nextShiftMember = nextShift ? getMember(nextShift.memberId) : null;
    document.getElementById('todayDutySummary').innerHTML = nextShift
      ? `<h3 class="text-lg font-extrabold mt-1">Hôm nay không có lịch trực</h3>
         <p class="text-xs text-white/85 mt-1">Ca gần nhất: <strong>${escapeHtml(nextShiftMember ? nextShiftMember.name : 'Thành viên')}</strong> — ${escapeHtml(nextShift.taskName)} (${DAY_FULL[nextShift.dayOfWeek]}, ${fmtDateVN(nextShift.date)}).</p>`
      : `<h3 class="text-lg font-extrabold mt-1">Chưa có lịch trực nhật</h3>
         <p class="text-xs text-white/85 mt-1">Thêm bạn cùng phòng và bấm xếp lịch để hệ thống tự động chia ca công bằng.</p>`;
    document.getElementById('todayDutyActions').innerHTML = `
      <button id="dashGoChoresBtn" class="px-4 py-2.5 rounded-xl bg-white text-brand-800 text-xs font-bold hover:bg-brand-50 transition inline-flex items-center justify-center gap-1.5 shadow-md">
        <i data-lucide="calendar-plus" class="w-3.5 h-3.5"></i> Tạo lịch trực
      </button>
    `;
    document.getElementById('dashGoChoresBtn').onclick = () => setTab('chores');
  }

  document.getElementById('aiQuickInsight').textContent = ai.curTotal > 0
    ? `${ai.verdict} Dự báo cuối tháng: ${fmtVND(ai.projected)} (gồm ${fmtVND(ai.noteReport.total)} Note chi vặt). Hạng mục lớn nhất là ${ai.topCat} (${ai.topPct}%).`
    : 'Chưa có khoản chi nào trong tháng này. Hãy thêm khoản chi hoặc Note chi vặt để AI bắt đầu phân tích sức khỏe tài chính phòng.';

  // Hiển thị ĐẦY ĐỦ các khoản chưa đóng (cả tháng hiện tại lẫn nợ cũ tháng trước)
  const curMonth = monthKey(0);
  const curMonthExps = state.expenses.filter(e => (e.date || '').startsWith(curMonth));
  const unpaidRows = [];
  (state.expenses || []).forEach(e => {
    const expMonth = String(e.date || '').slice(0, 7);
    const isPrior = !!(expMonth && expMonth < curMonth);
    (e.participants || []).forEach(pid => {
      const st = getPaymentStatus(e, pid);
      if (st !== 'paid') {
        unpaidRows.push({ exp: e, pid, share: getExpenseShare(e, pid), status: st, isPrior, expMonth });
      }
    });
  });
  const uContainer = document.getElementById('dashboardUnpaidList');
  if (!unpaidRows.length) {
    uContainer.innerHTML = `
      <div class="empty-state-box">
        <div class="empty-state-icon">
          <i data-lucide="${curMonthExps.length ? 'party-popper' : 'wallet-cards'}" class="w-5 h-5"></i>
        </div>
        <p class="text-xs font-bold text-slate-800">${curMonthExps.length ? 'Tháng này đã đóng đủ 100%!' : 'Chưa có khoản chi nào tháng này'}</p>
        <p class="text-[11px] text-slate-500 mt-1 max-w-[230px]">${curMonthExps.length ? 'Phòng bạn thanh toán cực kỳ đúng hẹn.' : 'Thêm tiền điện, nước, Wi-Fi để hệ thống chia đều & tạo thanh toán QR.'}</p>
        <button id="dashEmptyAddExpBtn" class="mt-3 px-3.5 py-2 rounded-xl bg-brand-50 border border-brand-200 text-brand-700 text-xs font-semibold hover:bg-brand-100 transition inline-flex items-center gap-1.5">
          <i data-lucide="plus" class="w-3.5 h-3.5"></i> Thêm khoản chi mới
        </button>
      </div>
    `;
    document.getElementById('dashEmptyAddExpBtn').onclick = openExpenseModal;
  } else {
    const visibleRows = unpaidRows.slice(0, 8);
    const hiddenCount = unpaidRows.length - visibleRows.length;
    uContainer.innerHTML = visibleRows.map(row => {
      const e = row.exp;
      const debtor = getMember(row.pid);
      const st = row.status;
      return `
        <div class="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-slate-50/90 border border-slate-100 hover:border-brand-200 hover:bg-white transition">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-9 h-9 rounded-xl ${st === 'pending' ? 'bg-amber-50 text-amber-600' : 'bg-brand-50 text-brand-600'} flex items-center justify-center shrink-0">
              <i data-lucide="${st === 'pending' ? 'clock-4' : 'receipt'}" class="w-4 h-4"></i>
            </div>
            <div class="min-w-0">
              <p class="text-xs font-bold text-slate-800 truncate">${escapeHtml(debtor.name)} <span class="font-normal text-slate-400">•</span> ${escapeHtml(e.title)}${row.isPrior ? ` <span class="ml-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">Nợ cũ T${Number(row.expMonth.split('-')[1] || 0)}</span>` : ''}</p>
              <p class="text-[11px] text-slate-500 num-tabular">${fmtVND(row.share)} • ${escapeHtml(getMember(e.payerId).name)} thu${st === 'pending' ? ' • ⏳ Chờ duyệt CK' : ''}</p>
            </div>
          </div>
          <button data-dash-pay="${e.id}|${row.pid}" class="shrink-0 min-h-[36px] sm:min-h-0 text-[11px] font-semibold px-3 py-1.5 rounded-lg ${st === 'pending' ? 'bg-amber-500 hover:bg-amber-600' : 'bg-brand-600 hover:bg-brand-700'} text-white inline-flex items-center gap-1 transition shadow-sm">
            <i data-lucide="${st === 'pending' ? 'file-check-2' : 'qr-code'}" class="w-3 h-3"></i> ${st === 'pending' ? 'Xem CK' : 'Trả QR'}
          </button>
        </div>
      `;
    }).join('') + (hiddenCount > 0 ? `<button type="button" id="dashShowAllUnpaidBtn" class="w-full py-2 rounded-xl border border-slate-200 text-xs font-semibold text-brand-700 hover:bg-brand-50 transition">Xem thêm ${hiddenCount} lượt chưa đóng khác trong Quỹ phòng →</button>` : '');
    uContainer.querySelectorAll('[data-dash-pay]').forEach(btn => {
      btn.onclick = () => {
        const [expId, pid] = btn.dataset.dashPay.split('|');
        openPayQrModal(expId, pid);
      };
    });
    const moreBtn = document.getElementById('dashShowAllUnpaidBtn');
    if (moreBtn) moreBtn.onclick = () => setTab('fund');
  }

  const choresBox = document.getElementById('dashboardChoresList');
  if (!state.schedule.length) {
    choresBox.innerHTML = `
      <div class="empty-state-box">
        <div class="empty-state-icon">
          <i data-lucide="calendar-check-2" class="w-5 h-5"></i>
        </div>
        <p class="text-xs font-bold text-slate-800">Chưa có lịch trực nhật nào</p>
        <p class="text-[11px] text-slate-500 mt-1 max-w-[230px]">AI sẽ tự xoay vòng lịch trực công bằng và né ngày bận của từng bạn.</p>
        <button id="dashEmptyChoresBtn" class="mt-3 px-3.5 py-2 rounded-xl bg-brand-50 border border-brand-200 text-brand-700 text-xs font-semibold hover:bg-brand-100 transition inline-flex items-center gap-1.5">
          <i data-lucide="sparkles" class="w-3.5 h-3.5"></i> Xếp lịch ngay
        </button>
      </div>
    `;
    document.getElementById('dashEmptyChoresBtn').onclick = () => setTab('chores');
  } else {
    choresBox.innerHTML = state.schedule.slice(0, 4).map(s => {
      const m = getMember(s.memberId);
      const isToday = s.date === isoDate(0);
      return `
        <div class="flex items-center justify-between gap-2.5 p-2.5 rounded-xl transition ${isToday ? 'bg-brand-50/90 border border-brand-200' : 'bg-slate-50/85 border border-slate-100 hover:bg-white'}">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-10 h-10 rounded-xl flex flex-col items-center justify-center shrink-0 ${isToday ? 'bg-brand-600 text-white shadow-sm' : 'bg-white border border-slate-200 text-slate-700'}">
              <span class="text-[9px] font-bold uppercase leading-none">${DAY_LABELS[s.dayOfWeek]}</span>
              <span class="text-[11px] font-extrabold leading-tight mt-0.5">${s.date.slice(8, 10)}/${s.date.slice(5, 7)}</span>
            </div>
            <div class="min-w-0">
              <p class="text-xs font-bold text-slate-800 truncate">${escapeHtml(m.name)} <span class="font-normal text-slate-400">•</span> <span class="font-medium text-slate-600">${escapeHtml(s.taskName)}</span></p>
              <p class="text-[11px] text-slate-500">${isToday ? 'Hôm nay' : DAY_FULL[s.dayOfWeek]} (${fmtDateVN(s.date)})</p>
            </div>
          </div>
          <span class="shrink-0 text-[11px] font-semibold px-2.5 py-1 rounded-lg ${s.done ? 'bg-emerald-100 text-emerald-800' : 'bg-white border border-slate-200 text-slate-600'}">${s.done ? '✓ Xong' : 'Chờ'}</span>
        </div>
      `;
    }).join('');
  }
}

function initDashboardEvents() {
  document.getElementById('dashboardNoteForm').onsubmit = (e) => {
    e.preventDefault();
    handleAddSmartNote(document.getElementById('dashNoteInput'));
  };
}
