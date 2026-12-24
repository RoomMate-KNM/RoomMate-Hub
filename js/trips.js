/* ==========================================================================
   trips.js - Chia tiền đi chơi & Nhóm bạn ngoài (Độc lập với quỹ phòng)
   ========================================================================== */

function migrateLegacyTripPayments(trip) {
  if (!Array.isArray(trip.payments)) trip.payments = [];
  if (Array.isArray(trip.settledIds) && trip.settledIds.length && trip.payments.length === 0) {
    trip.settledIds.forEach((raw, idx) => {
      const m = String(raw).match(/^(.+)->(.+):(\d+)$/);
      if (m) {
        trip.payments.push({
          id: 'tp_mig_' + idx + '_' + Date.now(),
          from: m[1],
          to: m[2],
          amount: Number(m[3]),
          date: isoDate(0)
        });
      }
    });
    trip.settledIds = [];
  }
}

function computeTripSettlements(trip) {
  migrateLegacyTripPayments(trip);
  const balances = {};
  const paidTotals = {};
  const oweTotals = {};
  trip.people.forEach(p => {
    balances[p] = 0;
    paidTotals[p] = 0;
    oweTotals[p] = 0;
  });

  let grandTotal = 0;
  (trip.expenses || []).forEach(exp => {
    grandTotal += exp.amount;
    if (balances[exp.payer] === undefined) balances[exp.payer] = 0;
    balances[exp.payer] += exp.amount;
    paidTotals[exp.payer] = (paidTotals[exp.payer] || 0) + exp.amount;

    const parts = (exp.participants && exp.participants.length) ? exp.participants : trip.people;
    const share = exp.amount / (parts.length || 1);
    parts.forEach(p => {
      if (balances[p] === undefined) balances[p] = 0;
      balances[p] -= share;
      oweTotals[p] = (oweTotals[p] || 0) + share;
    });
  });

  // Trừ các giao dịch đã thanh toán thực tế (trip.payments) TRƯỚC khi tối ưu công nợ còn lại
  // -> Thêm/xóa khoản chi mới KHÔNG làm mất lịch sử đã trả trước đó!
  const remainingBalances = { ...balances };
  (trip.payments || []).forEach(pmt => {
    if (remainingBalances[pmt.from] === undefined) remainingBalances[pmt.from] = 0;
    if (remainingBalances[pmt.to] === undefined) remainingBalances[pmt.to] = 0;
    remainingBalances[pmt.from] += Number(pmt.amount || 0);
    remainingBalances[pmt.to] -= Number(pmt.amount || 0);
  });
  Object.keys(remainingBalances).forEach(p => {
    if (Math.abs(remainingBalances[p]) < 1) remainingBalances[p] = 0;
  });

  const debtors = [];
  const creditors = [];
  Object.entries(remainingBalances).forEach(([person, bal]) => {
    if (bal < -1) debtors.push({ person, amount: -bal });
    else if (bal > 1) creditors.push({ person, amount: bal });
  });
  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const transfers = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amount, creditors[j].amount);
    if (pay >= 1) {
      const rounded = Math.round(pay);
      transfers.push({
        id: `${debtors[i].person}->${creditors[j].person}:${rounded}`,
        from: debtors[i].person,
        to: creditors[j].person,
        amount: rounded
      });
    }
    debtors[i].amount -= pay;
    creditors[j].amount -= pay;
    if (debtors[i].amount < 1) i++;
    if (creditors[j].amount < 1) j++;
  }

  return { grandTotal, paidTotals, oweTotals, balances, remainingBalances, transfers, payments: trip.payments || [] };
}

function renderTrips() {
  const tabsEl = document.getElementById('tripTabs');
  const container = document.getElementById('activeTripContainer');
  if (!state.trips.length) {
    tabsEl.innerHTML = '';
    container.innerHTML = `<div class="card p-8 text-center text-xs text-slate-500">Chưa có chuyến đi nào. Bấm <strong>"Tạo chuyến đi mới"</strong> để bắt đầu chia tiền nhóm ngoài!</div>`;
    return;
  }
  if (!state.trips.find(t => t.id === state.activeTripId)) state.activeTripId = state.trips[0].id;

  tabsEl.innerHTML = state.trips.map(t => {
    const active = t.id === state.activeTripId;
    return `<button data-select-trip="${t.id}" class="shrink-0 px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
      active ? 'bg-slate-900 text-white border-slate-900 shadow-sm' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
    }">${escapeHtml(t.name)} (${t.people.length})</button>`;
  }).join('');

  tabsEl.querySelectorAll('[data-select-trip]').forEach(btn => {
    btn.onclick = () => {
      state.activeTripId = btn.dataset.selectTrip;
      saveState();
      renderTrips();
    };
  });

  const trip = state.trips.find(t => t.id === state.activeTripId);
  const calc = computeTripSettlements(trip);

  const transferText = calc.transfers.length
    ? calc.transfers.map(tr => `• ${tr.from} trả ${tr.to}: ${fmtVND(tr.amount)}`).join('\n')
    : 'Tất cả đã thanh toán xong, không ai nợ ai!';

  container.innerHTML = `
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div class="lg:col-span-2 space-y-4">
        <div class="card p-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 class="text-sm font-bold text-slate-900">${escapeHtml(trip.name)}</h4>
            <p class="text-xs text-slate-500 mt-0.5">Nhóm: ${escapeHtml(trip.people.join(', '))} • Tổng chi: <strong class="text-slate-900">${fmtVND(calc.grandTotal)}</strong></p>
          </div>
          <div class="flex gap-2">
            <button id="deleteTripBtn" class="px-3 py-2 rounded-xl border border-rose-200 text-rose-600 text-xs font-semibold hover:bg-rose-50 transition">Xóa nhóm</button>
            <button id="openAddTripExpBtn" class="btn-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5">
              <i data-lucide="plus" class="w-4 h-4"></i> Thêm khoản chi
            </button>
          </div>
        </div>

        <div class="card overflow-hidden">
          <div class="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <h5 class="text-xs font-bold uppercase tracking-wide text-slate-500">Các khoản đã chi (${trip.expenses.length})</h5>
          </div>
          <div class="divide-y divide-slate-100">
            ${trip.expenses.length ? trip.expenses.map(e => `
              <div class="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition">
                <div class="min-w-0">
                  <p class="text-xs font-bold text-slate-900 truncate">${escapeHtml(e.title)}</p>
                  <p class="text-[11px] text-slate-500 mt-0.5"><strong>${escapeHtml(e.payer)}</strong> trả • Chia cho: ${escapeHtml(e.participants.join(', '))}</p>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <span class="text-xs font-extrabold text-slate-900">${fmtVND(e.amount)}</span>
                  <button data-del-trip-exp="${e.id}" class="rmh-touch-danger text-xs text-rose-500 hover:bg-rose-50 px-2.5 py-1.5 rounded-lg font-medium transition">Xóa</button>
                </div>
              </div>
            `).join('') : `<p class="p-6 text-center text-xs text-slate-500">Chưa có khoản chi nào trong chuyến đi này.</p>`}
          </div>
        </div>
      </div>

      <div class="card p-4 lg:p-5 space-y-4 border-sky-200 bg-sky-50/40 h-fit">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2 text-sky-900">
            <i data-lucide="sparkles" class="w-4 h-4"></i>
            <h5 class="text-sm font-bold">AI Tối ưu ai trả ai</h5>
          </div>
          <button id="copyTripResultBtn" class="text-xs font-semibold text-sky-700 hover:underline py-1">Copy Zalo</button>
        </div>
        <div class="space-y-2">
          ${calc.transfers.length ? calc.transfers.map((tr, idx) => `
              <div class="p-3 rounded-xl bg-white border border-sky-200 flex items-center justify-between gap-2 transition">
                <div class="text-xs">
                  <p class="font-semibold text-slate-800">${escapeHtml(tr.from)} <span class="text-slate-400">→</span> ${escapeHtml(tr.to)}</p>
                  <p class="text-sm font-extrabold text-sky-700 mt-0.5">${fmtVND(tr.amount)}</p>
                </div>
                <button data-record-payment="${idx}" class="min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-lg text-[11px] font-bold transition bg-sky-600 text-white hover:bg-sky-700">
                  Đánh dấu trả
                </button>
              </div>
          `).join('') : `<p class="text-xs text-slate-600 py-3 text-center">Mọi người đã cân bằng, không ai nợ ai!</p>`}
        </div>
        ${calc.payments.length ? `
          <div class="pt-3 border-t border-sky-200/70 space-y-1.5">
            <p class="text-[11px] font-bold text-slate-600 uppercase">Đã thanh toán (${calc.payments.length})</p>
            ${calc.payments.map(pmt => `
              <div class="p-2.5 rounded-xl bg-white/80 border border-brand-200 flex items-center justify-between gap-2 text-xs">
                <div class="min-w-0">
                  <p class="font-semibold text-slate-700 truncate">${escapeHtml(pmt.from)} → ${escapeHtml(pmt.to)}</p>
                  <p class="text-[11px] font-bold text-brand-700 line-through">${fmtVND(pmt.amount)}</p>
                </div>
                <button data-undo-payment="${pmt.id}" class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 hover:bg-rose-50 hover:text-rose-600 text-[11px] font-semibold shrink-0 transition">Hoàn tác</button>
              </div>
            `).join('')}
          </div>
        ` : ''}
        <div class="pt-3 border-t border-sky-200/70 space-y-1.5">
          <p class="text-[11px] font-bold text-slate-600 uppercase">Tổng kết từng người (còn lại)</p>
          ${trip.people.map(p => {
            const bal = Math.round(calc.remainingBalances[p] || 0);
            return `<div class="flex justify-between text-xs"><span>${escapeHtml(p)}</span><span class="font-semibold ${bal > 0 ? 'text-brand-700' : bal < 0 ? 'text-rose-600' : 'text-slate-500'}">${bal > 0 ? 'Còn nhận +' + fmtVND(bal) : bal < 0 ? 'Còn trả ' + fmtVND(Math.abs(bal)) : 'Đã đều ✓'}</span></div>`;
          }).join('')}
        </div>
      </div>
    </div>
  `;

  document.getElementById('openAddTripExpBtn').onclick = () => {
    document.getElementById('tripExpPayer').innerHTML = trip.people.map(p => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
    document.getElementById('tripExpParticipants').innerHTML = trip.people.map(p => `
      <label class="flex items-center gap-2 px-2.5 py-2 rounded-xl border border-slate-200 text-xs cursor-pointer hover:bg-slate-50">
        <input type="checkbox" class="trip-part-chk accent-emerald-600" value="${escapeHtml(p)}" checked />
        <span class="truncate">${escapeHtml(p)}</span>
      </label>
    `).join('');
    openModal('tripExpenseModal');
  };

  document.getElementById('deleteTripBtn').onclick = () => {
    if (!window.confirm(`Bạn có chắc muốn xóa toàn bộ chuyến đi "${trip.name}" và các khoản chi bên trong?`)) return;
    if (typeof trackDeletedRoomItem === 'function') trackDeletedRoomItem(trip.id);
    state.trips = state.trips.filter(t => t.id !== trip.id);
    state.activeTripId = state.trips[0]?.id || '';
    saveState();
    renderTrips();
    showToast('Đã xóa nhóm đi chơi.', 'dark');
  };

  document.getElementById('copyTripResultBtn').onclick = () => {
    copyText(
      `💸 CHIA TIỀN: ${trip.name.toUpperCase()}\nTổng chi: ${fmtVND(calc.grandTotal)}\n\nKết quả tối ưu từ AI:\n${transferText}`,
      'Đã sao chép kết quả chia tiền đi chơi!'
    );
  };

  container.querySelectorAll('[data-del-trip-exp]').forEach(btn => {
    btn.onclick = () => {
      const exp = trip.expenses.find(x => x.id === btn.dataset.delTripExp);
      if (!exp) return;
      if (!window.confirm(`Xóa khoản chi "${exp.title}" (${fmtVND(exp.amount)})?`)) return;
      trip.expenses = trip.expenses.filter(x => x.id !== btn.dataset.delTripExp);
      saveState();
      renderTrips();
      showToast('Đã xóa khoản chi đi chơi.', 'dark');
    };
  });

  container.querySelectorAll('[data-record-payment]').forEach(btn => {
    btn.onclick = () => {
      const tr = calc.transfers[Number(btn.dataset.recordPayment)];
      if (!tr) return;
      if (!Array.isArray(trip.payments)) trip.payments = [];
      trip.payments.push({
        id: 'tp_' + Date.now() + '_' + Math.random().toString(16).slice(2, 6),
        from: tr.from,
        to: tr.to,
        amount: tr.amount,
        date: isoDate(0)
      });
      if (typeof triggerConfetti === 'function') triggerConfetti(btn);
      saveState();
      renderTrips();
      showToast(`Đã ghi nhận ${tr.from} trả ${tr.to} (${fmtVND(tr.amount)})!`, 'success');
    };
  });

  container.querySelectorAll('[data-undo-payment]').forEach(btn => {
    btn.onclick = () => {
      const pid = btn.dataset.undoPayment;
      trip.payments = (trip.payments || []).filter(p => p.id !== pid);
      saveState();
      renderTrips();
      showToast('Đã hoàn tác giao dịch thanh toán.', 'dark');
    };
  });

  if (window.lucide) lucide.createIcons();
}

function initTripsEvents() {
  document.getElementById('openNewTripBtn').onclick = () => openModal('newTripModal');

  document.getElementById('newTripForm').onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById('tripNameInput').value.trim();
    if (!name) {
      showToast('Vui lòng nhập tên chuyến đi.', 'error');
      return;
    }
    const rawPeople = document.getElementById('tripPeopleInput').value
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    // Chống trùng tên không phân biệt hoa/thường ("An, Bình, An, bình" -> ["An", "Bình"])
    const seenLower = new Set();
    const people = [];
    let dupCount = 0;
    rawPeople.forEach(p => {
      const key = p.toLowerCase();
      if (seenLower.has(key)) {
        dupCount++;
      } else {
        seenLower.add(key);
        people.push(p);
      }
    });

    if (people.length < 2) {
      showToast('Cần ít nhất 2 người có tên khác nhau để chia tiền đi chơi.', 'error');
      return;
    }

    const id = generateUid('tr');
    state.trips.unshift({ id, name, createdAt: isoDate(0), people, expenses: [], payments: [] });
    state.activeTripId = id;
    if (!saveState()) {
      state.trips.shift();
      return;
    }
    e.target.reset();
    closeModal('newTripModal');
    renderTrips();
    showToast(
      dupCount > 0
        ? `Đã tạo nhóm "${name}" (đã tự gộp ${dupCount} tên trùng lặp)!`
        : `Đã tạo nhóm đi chơi "${name}"!`,
      'success'
    );
  };

  document.getElementById('tripExpenseForm').onsubmit = (e) => {
    e.preventDefault();
    const trip = state.trips.find(t => t.id === state.activeTripId);
    if (!trip) return;
    const title = document.getElementById('tripExpTitle').value.trim();
    const amount = parseMoneyInput(document.getElementById('tripExpAmount').value);
    const payer = document.getElementById('tripExpPayer').value;
    const participants = Array.from(document.querySelectorAll('.trip-part-chk:checked')).map(c => c.value);
    if (!title) {
      showToast('Vui lòng nhập tên khoản chi.', 'error');
      return;
    }
    if (!isValidMoneyAmount(amount)) {
      showToast(`Số tiền phải từ 1đ đến ${fmtVND(MAX_AMOUNT_VND)} (tối đa 1 tỷ VNĐ).`, 'error');
      return;
    }
    if (!participants.length) {
      showToast('Chọn ít nhất 1 người để chia khoản này.', 'error');
      return;
    }
    trip.expenses.unshift({ id: generateUid('te'), title, amount, payer, participants });
    if (!saveState()) {
      trip.expenses.shift();
      return;
    }
    e.target.reset();
    closeModal('tripExpenseModal');
    renderTrips();
    showToast('Đã thêm khoản chi đi chơi!', 'success');
  };
}
