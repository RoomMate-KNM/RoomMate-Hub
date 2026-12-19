/* ==========================================================================
   fund.js - Quản lý Quỹ phòng định kỳ, Thanh toán QR & Note chi vặt AI
   ========================================================================== */

function computeMemberStats(monthFilter = 'all') {
  const stats = {};
  state.members.forEach(m => {
    stats[m.id] = { owes: 0, paid: 0, fronted: 0, unpaidItems: [] };
  });
  state.expenses.forEach(exp => {
    if (monthFilter !== 'all' && !exp.date.startsWith(monthFilter)) return;
    const count = exp.participants.length || 1;
    const share = exp.amount / count;
    if (stats[exp.payerId]) stats[exp.payerId].fronted += exp.amount;
    exp.participants.forEach(pid => {
      if (!stats[pid]) return;
      if (exp.paidMap && exp.paidMap[pid]) {
        stats[pid].paid += share;
      } else {
        stats[pid].owes += share;
        stats[pid].unpaidItems.push({ expId: exp.id, title: exp.title, share, payerId: exp.payerId });
      }
    });
  });
  return stats;
}

function computeNoteReport(monthFilter = monthKey(0)) {
  const notes = state.quickNotes.filter(n => monthFilter === 'all' || n.date.startsWith(monthFilter));
  const total = notes.reduce((s, n) => s + n.amount, 0);
  const byBuyer = {};
  notes.forEach(n => {
    byBuyer[n.buyerName] = (byBuyer[n.buyerName] || 0) + n.amount;
  });
  const entries = Object.entries(byBuyer).sort((a, b) => b[1] - a[1]);
  return { notes, total, entries };
}

/**
 * Parser Note chi vặt chuẩn Unicode tiếng Việt:
 * - Không dùng \b (gãy trên ký tự có dấu như "trứng", "trà", "kẹo").
 * - Ưu tiên khớp giá tiền đứng cuối câu để tránh nhầm số lượng ("5 trứng 30k", "mua 1 tr trứng 20k").
 * - Cắt chính xác theo vị trí [index, index + length] để không làm méo tên món.
 */
function parseQuickNote(rawText) {
  const text = (rawText || '').trim();
  if (!text) return null;

  const candidates = [];
  const patterns = [
    {
      re: /(?<![\p{L}\p{N}])(\d+(?:[.,]\d+)?)\s*(tr|triệu|trieu)(?![\p{L}\p{N}])/giu,
      calc: m => Math.round(parseFloat(m[1].replace(',', '.')) * 1000000),
      priority: 3
    },
    {
      re: /(?<![\p{L}\p{N}])(\d+(?:[.,]\d+)?)\s*(k|nghìn|nghin|ngàn|ngan)(?![\p{L}\p{N}])/giu,
      calc: m => Math.round(parseFloat(m[1].replace(',', '.')) * 1000),
      priority: 3
    },
    {
      re: /(?<![\p{L}\p{N}])(\d{1,3}(?:[.,]\d{3})+|\d{4,})\s*(đ|vnđ|vnd)?(?![\p{L}\p{N}])/giu,
      calc: m => parseInt(m[1].replace(/[.,]/g, ''), 10),
      priority: 2
    },
    {
      re: /(?<![\p{L}\p{N}])(\d{1,3})\s*(đ|vnđ|vnd)(?![\p{L}\p{N}])/giu,
      calc: m => parseInt(m[1], 10),
      priority: 1
    }
  ];

  for (const p of patterns) {
    let match;
    while ((match = p.re.exec(text)) !== null) {
      const val = p.calc(match);
      if (val > 0) {
        candidates.push({
          amount: val,
          index: match.index,
          end: match.index + match[0].length,
          length: match[0].length,
          priority: p.priority
        });
      }
    }
  }

  if (!candidates.length) return null;

  // Chọn khớp đứng cuối câu nhất (giá tiền thường nằm ở cuối: "5 trứng 30k", "mua 1 tr trứng 20k")
  candidates.sort((a, b) => (b.end - a.end) || (b.priority - a.priority) || (b.length - a.length));
  const best = candidates[0];
  const amount = best.amount;

  // Cắt chính xác cụm giá tiền ra khỏi chuỗi gốc
  const withoutAmount = (text.slice(0, best.index) + ' ' + text.slice(best.end)).replace(/\s+/g, ' ').trim();

  // Nhận diện người mua bằng ranh giới từ Unicode để không khớp nhầm vào tên món
  let buyerId = '';
  let buyerName = '';
  let matchedBuyerToken = '';
  for (const m of state.members) {
    const fullRe = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(m.name)}(?![\\p{L}\\p{N}])`, 'iu');
    if (fullRe.test(withoutAmount)) {
      buyerId = m.id;
      buyerName = m.name;
      matchedBuyerToken = m.name;
      break;
    }
    const lastWord = m.name.trim().split(/\s+/).slice(-1)[0];
    if (lastWord && lastWord.length >= 2) {
      const wordRe = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(lastWord)}(?![\\p{L}\\p{N}])`, 'iu');
      if (wordRe.test(withoutAmount)) {
        buyerId = m.id;
        buyerName = m.name;
        matchedBuyerToken = lastWord;
        break;
      }
    }
  }

  if (!buyerName) {
    if (currentUser) {
      const matched = state.members.find(m =>
        (currentUser.id && m.userId === currentUser.id) ||
        m.name.toLowerCase() === currentUser.name.toLowerCase()
      );
      buyerId = matched ? matched.id : '';
      buyerName = matched ? matched.name : currentUser.name;
    } else if (state.members[0]) {
      buyerId = state.members[0].id;
      buyerName = state.members[0].name;
    } else {
      buyerName = 'Thành viên';
    }
  }

  let item = withoutAmount;
  if (matchedBuyerToken) {
    item = item.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(matchedBuyerToken)}(?![\\p{L}\\p{N}])`, 'giu'), '');
  }
  item = item
    .replace(/(?<![\p{L}\p{N}])(hôm nay|hom nay|giá|gia|hết|het|tổng|tong)(?![\p{L}\p{N}])/giu, '')
    .replace(/\s+/g, ' ')
    .trim();
  item = item.replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, '');
  if (!item) item = 'Chi vặt sinh hoạt';
  else item = item.charAt(0).toUpperCase() + item.slice(1);

  return { buyerId, buyerName, item, amount, date: isoDate(0), raw: text };
}

function handleAddSmartNote(inputEl) {
  const parsed = parseQuickNote(inputEl.value);
  if (!parsed) {
    showToast('Chưa nhận diện được số tiền. VD: "5 trứng 30k" hoặc "Mua rau 15k"', 'error');
    if (typeof triggerShake === 'function') triggerShake(inputEl);
    return;
  }
  const newNote = { id: 'n_' + Date.now(), ...parsed };
  state.quickNotes.unshift(newNote);
  logHistory(`Note chi vặt: ${parsed.buyerName} — ${parsed.item} (${fmtVND(parsed.amount)}).`);
  if (!saveState()) {
    state.quickNotes.shift();
    return;
  }
  inputEl.value = '';
  renderAll();
  showToast(`AI đã lưu: ${parsed.buyerName} — ${parsed.item} (${fmtVND(parsed.amount)})`, 'success');
  if (typeof triggerPop === 'function') triggerPop(document.getElementById('kpiCards'));
}

function setFundSubTab(sub) {
  state.fundSubTab = sub;
  saveState();
  document.getElementById('fundExpensesPanel').classList.toggle('hidden', sub !== 'expenses');
  document.getElementById('fundNotesPanel').classList.toggle('hidden', sub !== 'notes');
  document.querySelectorAll('.fund-sub-btn').forEach(btn => {
    const active = btn.dataset.fundSub === sub;
    btn.className = `fund-sub-btn px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
      active ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
    }`;
  });
}

function populateMonthFilter() {
  const sel = document.getElementById('fundMonthFilter');
  const current = sel.value || monthKey(0);
  const months = Array.from(new Set(state.expenses.map(e => e.date.slice(0, 7)))).sort().reverse();
  if (!months.includes(monthKey(0))) months.unshift(monthKey(0));
  sel.innerHTML = `<option value="all">Tất cả các tháng</option>` + months.map(m => {
    const [y, mm] = m.split('-');
    return `<option value="${m}">Tháng ${mm}/${y}</option>`;
  }).join('');
  sel.value = months.includes(current) || current === 'all' ? current : monthKey(0);
}

function renderFund() {
  setFundSubTab(state.fundSubTab || 'expenses');
  document.getElementById('notesCountBadge').textContent = String(state.quickNotes.length);
  populateMonthFilter();
  const monthVal = document.getElementById('fundMonthFilter').value;
  const catVal = document.getElementById('fundCategoryFilter').value;
  const statusVal = document.getElementById('fundStatusFilter').value;

  const stats = computeMemberStats(monthVal);
  const balanceWrap = document.getElementById('memberBalanceCards');
  if (!state.members.length) {
    balanceWrap.innerHTML = `
      <div class="col-span-2 lg:col-span-4 card p-4 text-center text-xs text-slate-500">
        Chưa có thành viên nào trong phòng. Bấm <strong>Thành viên</strong> để thêm hoặc mời người cùng phòng.
      </div>
    `;
  } else {
    balanceWrap.innerHTML = state.members.map(m => {
      const st = stats[m.id] || { owes: 0, paid: 0 };
      return `
        <div class="card card-interactive p-3.5">
          <p class="text-xs font-bold text-slate-800 truncate">${escapeHtml(m.name)}</p>
          <p class="text-sm font-extrabold mt-1 ${st.owes > 0 ? 'text-rose-600' : 'text-brand-700'}">
            ${st.owes > 0 ? `Cần đóng ${fmtVND(st.owes)}` : 'Đã đóng đủ'}
          </p>
          <p class="text-[11px] text-slate-500 mt-0.5">Đã đóng: ${fmtVND(st.paid)}</p>
        </div>
      `;
    }).join('');
  }

  const filtered = state.expenses
    .filter(e => {
      if (monthVal !== 'all' && !e.date.startsWith(monthVal)) return false;
      if (catVal !== 'all' && e.category !== catVal) return false;
      const allPaid = e.participants.every(pid => e.paidMap?.[pid]);
      if (statusVal === 'unpaid' && allPaid) return false;
      if (statusVal === 'paid' && !allPaid) return false;
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const listEl = document.getElementById('expenseList');
  if (!filtered.length) {
    listEl.innerHTML = `<div class="card p-8 text-center text-xs text-slate-500">${
      state.expenses.length
        ? 'Không có khoản chi nào phù hợp bộ lọc.'
        : 'Chưa có khoản chi chung nào. Bấm <strong>"Ghi khoản chi mới"</strong> để bắt đầu!'
    }</div>`;
  } else {
    listEl.innerHTML = filtered.map(exp => {
      const payer = getMember(exp.payerId);
      const share = exp.amount / (exp.participants.length || 1);
      const paidCount = exp.participants.filter(pid => exp.paidMap?.[pid]).length;
      const allPaid = paidCount === exp.participants.length;
      return `
        <div class="card card-interactive p-4 space-y-3">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-sm font-bold text-slate-900">${escapeHtml(exp.title)}</span>
                <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${escapeHtml(exp.category)}</span>
                <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full ${allPaid ? 'bg-brand-50 text-brand-700' : 'bg-amber-50 text-amber-700'}">${paidCount}/${exp.participants.length} đã đóng</span>
              </div>
              <p class="text-xs text-slate-500 mt-1">${fmtDateVN(exp.date)} • ${escapeHtml(payer.name)} ứng trước • ${fmtVND(share)} / người</p>
            </div>
            <div class="text-right shrink-0 flex flex-col items-end gap-1">
              <p class="text-sm font-extrabold text-slate-900">${fmtVND(exp.amount)}</p>
              <button data-delete-exp="${exp.id}" class="rmh-touch-danger text-xs text-rose-500 hover:bg-rose-50 px-2.5 py-1.5 rounded-lg font-medium transition">Xóa</button>
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            ${exp.participants.map(pid => {
              const pm = getMember(pid);
              const paid = !!exp.paidMap?.[pid];
              return `
                <div class="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs transition ${
                  paid ? 'bg-brand-50 border-brand-200 text-brand-800' : 'bg-white border-slate-200 text-slate-700'
                }">
                  <button data-toggle-paid="${exp.id}|${pid}" class="flex-1 min-h-[38px] sm:min-h-[28px] text-left truncate font-medium py-1">
                    ${paid ? '✓' : '○'} ${escapeHtml(pm.name)}
                  </button>
                  ${!paid
                    ? `<button data-pay-qr="${exp.id}|${pid}" class="shrink-0 min-h-[36px] sm:min-h-0 px-2.5 py-1.5 rounded-lg bg-brand-600 text-white text-[11px] font-bold hover:bg-brand-700 inline-flex items-center gap-1"><i data-lucide="qr-code" class="w-3.5 h-3.5"></i> Trả</button>`
                    : `<span class="text-[11px] font-bold text-brand-700 shrink-0 px-1">Xong</span>`
                  }
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-toggle-paid]').forEach(btn => {
      btn.onclick = () => {
        const [expId, pid] = btn.dataset.togglePaid.split('|');
        const exp = state.expenses.find(e => e.id === expId);
        if (!exp) return;
        if (!exp.paidMap) exp.paidMap = {};
        exp.paidMap[pid] = !exp.paidMap[pid];
        if (exp.paidMap[pid] && exp.participants.every(id => exp.paidMap[id]) && typeof triggerConfetti === 'function') {
          triggerConfetti(btn);
        }
        logHistory(`${getMember(pid).name} ${exp.paidMap[pid] ? 'đã đóng' : 'mở lại'} khoản "${exp.title}".`);
        saveState();
        renderAll();
      };
    });

    listEl.querySelectorAll('[data-pay-qr]').forEach(btn => {
      btn.onclick = () => {
        const [expId, pid] = btn.dataset.payQr.split('|');
        openPayQrModal(expId, pid);
      };
    });

    listEl.querySelectorAll('[data-delete-exp]').forEach(btn => {
      btn.onclick = () => {
        const expId = btn.dataset.deleteExp;
        const exp = state.expenses.find(e => e.id === expId);
        if (!exp) return;
        if (!window.confirm(`Bạn có chắc muốn xóa khoản chi "${exp.title}" (${fmtVND(exp.amount)})?`)) return;
        state.expenses = state.expenses.filter(e => e.id !== expId);
        logHistory(`Đã xóa khoản chi "${exp.title}".`);
        saveState();
        renderAll();
        showToast('Đã xóa khoản chi.', 'dark');
      };
    });
  }

  renderNotes();
}

function renderNotes() {
  const buyerSel = document.getElementById('noteBuyerSelect');
  if (state.members.length) {
    buyerSel.innerHTML = state.members
      .map(m => `<option value="${m.id}">${escapeHtml(m.name)}</option>`)
      .join('');
  } else {
    const fallbackName = currentUser ? currentUser.name : 'Bạn';
    buyerSel.innerHTML = `<option value="">${escapeHtml(fallbackName)}</option>`;
  }

  const report = computeNoteReport('all');
  document.getElementById('notesTotalBadge').textContent = `Tổng: ${fmtVND(report.total)}`;

  const sumEl = document.getElementById('noteBuyerSummary');
  if (!report.entries.length) {
    sumEl.innerHTML = '';
  } else {
    sumEl.innerHTML = report.entries.map(([name, total]) => `
      <div class="card card-interactive p-3">
        <p class="text-xs font-bold text-slate-800 truncate">${escapeHtml(name)}</p>
        <p class="text-sm font-extrabold text-brand-700 mt-0.5">${fmtVND(total)}</p>
        <p class="text-[11px] text-slate-500">Đã chi vặt</p>
      </div>
    `).join('');
  }

  const listEl = document.getElementById('notesList');
  if (!state.quickNotes.length) {
    listEl.innerHTML = `<p class="p-6 text-center text-xs text-slate-500">Chưa có ghi chú chi vặt nào.</p>`;
    return;
  }
  listEl.innerHTML = state.quickNotes.map(n => `
    <div class="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition">
      <div class="min-w-0">
        <p class="text-xs font-bold text-slate-900 truncate">${escapeHtml(n.buyerName)} — ${escapeHtml(n.item)}</p>
        <p class="text-[11px] text-slate-500 mt-0.5">${fmtDateVN(n.date)}${n.raw ? ` • "${escapeHtml(n.raw)}"` : ''}</p>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <span class="text-xs font-extrabold text-brand-700">${fmtVND(n.amount)}</span>
        <button data-del-note="${n.id}" class="rmh-touch-danger text-xs text-rose-500 hover:bg-rose-50 px-2.5 py-1.5 rounded-lg font-medium transition">Xóa</button>
      </div>
    </div>
  `).join('');

  listEl.querySelectorAll('[data-del-note]').forEach(btn => {
    btn.onclick = () => {
      const note = state.quickNotes.find(x => x.id === btn.dataset.delNote);
      if (!note) return;
      if (!window.confirm(`Xóa ghi chú chi vặt "${note.item}" (${fmtVND(note.amount)})?`)) return;
      state.quickNotes = state.quickNotes.filter(x => x.id !== btn.dataset.delNote);
      saveState();
      renderAll();
      showToast('Đã xóa ghi chú chi vặt.', 'dark');
    };
  });
}

function openPayQrModal(expId, debtorId) {
  const exp = state.expenses.find(e => e.id === expId);
  if (!exp) return;
  const receiver = getMember(exp.payerId);
  const debtor = getMember(debtorId);
  const share = Math.round(exp.amount / (exp.participants.length || 1));
  const paid = !!exp.paidMap?.[debtorId];

  const body = document.getElementById('payQrModalBody');
  body.innerHTML = `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
      <div class="flex flex-col items-center justify-center p-4 rounded-2xl bg-slate-50 border border-slate-200 min-h-[220px]">
        ${receiver.qrImage
          ? `<img src="${receiver.qrImage}" alt="QR ${escapeHtml(receiver.name)}" class="w-44 h-44 sm:w-48 sm:h-48 max-w-full object-contain rounded-xl bg-white border border-slate-200 p-1" />`
          : `<div class="text-center space-y-2">
              <div class="w-16 h-16 mx-auto rounded-2xl bg-slate-200/70 flex items-center justify-center text-slate-500">
                <i data-lucide="qr-code" class="w-8 h-8"></i>
              </div>
              <p class="text-xs font-semibold text-slate-600">${escapeHtml(receiver.name)} chưa tải ảnh QR</p>
              <p class="text-[11px] text-slate-400">Hãy tải ảnh mã QR ngân hàng / MoMo của người nhận lên ngay.</p>
            </div>`
        }
        <button id="uploadReceiverQrBtn" class="mt-3 px-3 py-2 rounded-lg border border-brand-200 bg-brand-50 text-brand-700 text-xs font-semibold hover:bg-brand-100 inline-flex items-center gap-1">
          <i data-lucide="upload" class="w-3.5 h-3.5"></i> ${receiver.qrImage ? 'Đổi ảnh QR' : 'Tải ảnh QR của ' + escapeHtml(receiver.name)}
        </button>
      </div>

      <div class="space-y-3">
        <div>
          <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Số tiền phải trả</p>
          <p class="text-3xl font-extrabold text-brand-700 mt-0.5">${fmtVND(share)}</p>
          <button id="copyPayAmountBtn" class="mt-1 text-xs font-semibold text-slate-600 hover:text-brand-700 inline-flex items-center gap-1 py-1">
            <i data-lucide="copy" class="w-3.5 h-3.5"></i> Sao chép số tiền (${share})
          </button>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1 text-xs">
          <p><span class="text-slate-500">Người trả:</span> <strong>${escapeHtml(debtor.name)}</strong></p>
          <p><span class="text-slate-500">Người nhận:</span> <strong>${escapeHtml(receiver.name)}</strong></p>
          <p><span class="text-slate-500">SĐT/Zalo:</span> <strong>${escapeHtml(receiver.phone || 'Chưa có')}</strong></p>
          <p><span class="text-slate-500">Khoản chi:</span> <strong>${escapeHtml(exp.title)}</strong></p>
          <p><span class="text-slate-500">Nội dung CK:</span> <strong>${escapeHtml(debtor.name)} tra ${escapeHtml(exp.title)}</strong></p>
        </div>
        <button id="confirmQrPaidBtn" class="w-full py-2.5 rounded-xl text-xs font-semibold ${paid ? 'bg-slate-200 text-slate-700' : 'btn-primary'}">
          ${paid ? 'Đã thanh toán (bấm để hoàn tác)' : '✓ Xác nhận đã chuyển khoản'}
        </button>
      </div>
    </div>
  `;

  document.getElementById('copyPayAmountBtn').onclick = () => copyText(String(share), `Đã copy số tiền ${share}!`);
  document.getElementById('uploadReceiverQrBtn').onclick = () => {
    pendingQrMemberId = receiver.id;
    window.__reopenPayQr = { expId, debtorId };
    document.getElementById('qrFileInput').click();
  };
  document.getElementById('confirmQrPaidBtn').onclick = () => {
    if (!exp.paidMap) exp.paidMap = {};
    exp.paidMap[debtorId] = !exp.paidMap[debtorId];
    if (exp.paidMap[debtorId] && typeof triggerConfetti === 'function') triggerConfetti();
    logHistory(`${debtor.name} ${exp.paidMap[debtorId] ? 'đã thanh toán QR' : 'hoàn tác'} ${fmtVND(share)} cho ${receiver.name} (${exp.title}).`);
    saveState();
    closeModal('payQrModal');
    renderAll();
    showToast(exp.paidMap[debtorId] ? `Đã đánh dấu ${debtor.name} đã thanh toán!` : 'Đã chuyển về Chưa đóng.', 'success');
  };

  openModal('payQrModal');
}

function initFundEvents() {
  document.querySelectorAll('.fund-sub-btn').forEach(btn => {
    btn.onclick = () => setFundSubTab(btn.dataset.fundSub);
  });

  document.getElementById('fundMonthFilter').onchange = renderFund;
  document.getElementById('fundCategoryFilter').onchange = renderFund;
  document.getElementById('fundStatusFilter').onchange = renderFund;

  document.getElementById('noteSmartForm').onsubmit = (e) => {
    e.preventDefault();
    handleAddSmartNote(document.getElementById('noteSmartInput'));
  };

  document.getElementById('noteManualForm').onsubmit = (e) => {
    e.preventDefault();
    const buyerId = document.getElementById('noteBuyerSelect').value;
    const buyerName = buyerId ? getMember(buyerId).name : (currentUser ? currentUser.name : 'Thành viên');
    const item = document.getElementById('noteItemInput').value.trim();
    const amount = Math.round(Number(document.getElementById('noteAmountInput').value));
    if (!item) {
      showToast('Vui lòng nhập tên món chi vặt.', 'error');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('Số tiền phải lớn hơn 0đ.', 'error');
      return;
    }
    state.quickNotes.unshift({ id: 'n_' + Date.now(), buyerId, buyerName, item, amount, date: isoDate(0), raw: '' });
    logHistory(`Note chi vặt: ${buyerName} — ${item} (${fmtVND(amount)}).`);
    if (!saveState()) {
      state.quickNotes.shift();
      return;
    }
    e.target.reset();
    renderAll();
    showToast('Đã thêm ghi chú chi vặt!', 'success');
  };
}
