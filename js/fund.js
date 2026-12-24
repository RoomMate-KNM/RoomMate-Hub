/* ==========================================================================
   fund.js - Quản lý Quỹ phòng định kỳ, Quỹ chủ phòng, Thanh toán QR kèm biên lai & Note chi vặt AI
   ========================================================================== */

function computeMemberStats(monthFilter = 'all') {
  const stats = {};
  state.members.forEach(m => {
    stats[m.id] = { owes: 0, paid: 0, fronted: 0, pendingCount: 0, pendingAmount: 0, unpaidItems: [] };
  });
  state.expenses.forEach(exp => {
    if (monthFilter !== 'all' && !(exp.date || '').startsWith(monthFilter)) return;
    if (stats[exp.payerId]) stats[exp.payerId].fronted += exp.amount;
    exp.participants.forEach(pid => {
      if (!stats[pid]) return;
      const share = getExpenseShare(exp, pid);
      const status = getPaymentStatus(exp, pid);
      if (status === 'paid') {
        stats[pid].paid += share;
      } else {
        stats[pid].owes += share;
        if (status === 'pending') {
          stats[pid].pendingCount += 1;
          stats[pid].pendingAmount += share;
        }
        stats[pid].unpaidItems.push({ expId: exp.id, title: exp.title, share, payerId: exp.payerId, status });
      }
    });
  });
  return stats;
}

function resolveNoteBuyerName(note) {
  if (note && note.buyerId && state && Array.isArray(state.members)) {
    const live = state.members.find(m => m.id === note.buyerId);
    if (live && live.name) return live.name;
  }
  return (note && note.buyerName) || 'Thành viên';
}

function computeNoteReport(monthFilter = monthKey(0)) {
  const notes = state.quickNotes.filter(n => monthFilter === 'all' || (n.date || '').startsWith(monthFilter));
  const total = notes.reduce((s, n) => s + n.amount, 0);
  const byBuyer = {};
  notes.forEach(n => {
    const name = resolveNoteBuyerName(n);
    byBuyer[name] = (byBuyer[name] || 0) + n.amount;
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
      re: /(?<![\p{L}\p{N}])(nửa|nua)\s*(tr|triệu|trieu)(?![\p{L}\p{N}])/giu,
      calc: () => 500000,
      priority: 4
    },
    {
      re: /(?<![\p{L}\p{N}])(\d+)\s*(tr|triệu|trieu)(\d{1,3})(?![\p{L}\p{N}])/giu,
      calc: m => {
        const major = parseInt(m[1], 10) * 1000000;
        const fracStr = m[3];
        const mult = fracStr.length === 1 ? 100000 : fracStr.length === 2 ? 10000 : 1000;
        return major + parseInt(fracStr, 10) * mult;
      },
      priority: 4
    },
    {
      re: /(?<![\p{L}\p{N}])(\d+)\s*(k|nghìn|nghin|ngàn|ngan)(\d{1,2})(?![\p{L}\p{N}])/giu,
      calc: m => {
        const major = parseInt(m[1], 10) * 1000;
        const fracStr = m[3];
        const mult = fracStr.length === 1 ? 100 : 10;
        return major + parseInt(fracStr, 10) * mult;
      },
      priority: 4
    },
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

  candidates.sort((a, b) => (b.priority - a.priority) || (b.length - a.length) || (b.end - a.end));
  const nonOverlapping = [];
  for (const c of candidates) {
    if (!nonOverlapping.some(x => !(c.end <= x.index || c.index >= x.end))) {
      nonOverlapping.push(c);
    }
  }

  const explicitUnitCands = nonOverlapping.filter(c => c.priority >= 3 || c.priority === 1);
  const multiMoneyCands = nonOverlapping.filter(c => c.priority >= 3 || c.priority === 1 || (c.priority === 2 && c.amount >= 1000));
  let chosenCands;
  if (explicitUnitCands.length >= 2) {
    chosenCands = explicitUnitCands;
  } else if (explicitUnitCands.length >= 1 && multiMoneyCands.length >= 2) {
    chosenCands = multiMoneyCands;
  } else {
    nonOverlapping.sort((a, b) => (b.end - a.end) || (b.priority - a.priority) || (b.length - a.length));
    chosenCands = [nonOverlapping[0]];
  }
  const amount = chosenCands.reduce((sum, c) => sum + c.amount, 0);
  if (!isValidMoneyAmount(amount)) {
    return { error: 'amount_limit', amount };
  }

  let withoutAmount = text;
  [...chosenCands].sort((a, b) => b.index - a.index).forEach(c => {
    withoutAmount = withoutAmount.slice(0, c.index) + ' ' + withoutAmount.slice(c.end);
  });
  withoutAmount = withoutAmount.replace(/\s+/g, ' ').trim();

  // Tránh nhận nhầm cụm từ ăn uống ("dầu ăn", "đồ ăn", "thức ăn", "quán ăn"...) là tên thành viên "An"
  const buyerScanText = withoutAmount.replace(
    /(?<![\p{L}\p{N}])(?:dầu|dau|đồ|do|thức|thuc|quán|quan|bàn|ban|nhà|nha|cơm|com|bữa|bua|món|mon|tiền|tien)\s+ăn(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])ăn\s+(?:uống|uong|sáng|sang|trưa|trua|tối|toi|vặt|vat|nhậu|nhau|lẩu|lau|nướng|nuong)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])(?:bình|binh)\s+(?:gas|ga|nước|nuoc|lọc|loc|điện|dien|nóng|nong|sữa|sua|giữ|giu|chữa|chua|hoa)(?![\p{L}\p{N}])/giu,
    ' '
  ).replace(/\s+/g, ' ').trim();

  let buyerId = '';
  let buyerName = '';
  let matchedBuyerToken = '';
  let matchedBuyerPos = ''; // 'full' | 'start' | 'end'
  for (const m of state.members) {
    const fullRe = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(m.name)}(?![\\p{L}\\p{N}])`, 'iu');
    if (fullRe.test(buyerScanText)) {
      buyerId = m.id;
      buyerName = m.name;
      matchedBuyerToken = m.name;
      matchedBuyerPos = 'full';
      break;
    }
    const lastWord = m.name.trim().split(/\s+/).slice(-1)[0];
    if (lastWord && lastWord.length >= 2) {
      const startRe = new RegExp(`^(?:(?:anh|chị|chi|bạn|ban|em)\\s+)?(${escapeRegex(lastWord)})(?=[\\s,.:;-]|$)`, 'iu');
      if (startRe.test(buyerScanText)) {
        buyerId = m.id;
        buyerName = m.name;
        matchedBuyerToken = lastWord;
        matchedBuyerPos = 'start';
        break;
      }
      const endRe = new RegExp(`(?:(?:của|cua|bởi|boi|anh|chị|chi|bạn|ban|em)\\s+|[-,:]\\s*|\\s+)(${escapeRegex(lastWord)})\\s*$`, 'iu');
      if (endRe.test(buyerScanText)) {
        buyerId = m.id;
        buyerName = m.name;
        matchedBuyerToken = lastWord;
        matchedBuyerPos = 'end';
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
    if (matchedBuyerPos === 'start') {
      item = item.replace(new RegExp(`^(?:(?:anh|chị|chi|bạn|ban|em)\\s+)?${escapeRegex(matchedBuyerToken)}(?=[\\s,.:;-]|$)`, 'iu'), '');
    } else if (matchedBuyerPos === 'end') {
      item = item.replace(new RegExp(`(?:(?:của|cua|bởi|boi|anh|chị|chi|bạn|ban|em)\\s+|[-,:]\\s*|\\s+)${escapeRegex(matchedBuyerToken)}\\s*$`, 'iu'), '');
    } else {
      item = item.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(matchedBuyerToken)}(?![\\p{L}\\p{N}])`, 'giu'), '');
    }
  }
  let noteDate = isoDate(0);
  if (/(?<![\p{L}\p{N}])(hôm qua|hom qua)(?![\p{L}\p{N}])/iu.test(text)) {
    noteDate = isoDate(-1);
  } else if (/(?<![\p{L}\p{N}])(hôm kia|hom kia)(?![\p{L}\p{N}])/iu.test(text)) {
    noteDate = isoDate(-2);
  } else if (/(?<![\p{L}\p{N}])(tuần trước|tuan truoc)(?![\p{L}\p{N}])/iu.test(text)) {
    noteDate = isoDate(-7);
  }
  item = item
    .replace(/(?<![\p{L}\p{N}])(hôm nay|hom nay|hôm qua|hom qua|hôm kia|hom kia|tuần trước|tuan truoc|giá|gia(?!\s*(?:vị|vi)(?![\p{L}\p{N}]))|hết|het|tổng|tong)(?![\p{L}\p{N}])/giu, '')
    .replace(/\s+/g, ' ')
    .trim();
  item = item.replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, '');
  if (!item) item = 'Chi vặt sinh hoạt';
  else item = item.charAt(0).toUpperCase() + item.slice(1);

  return { buyerId, buyerName, item, amount, date: noteDate, raw: text };
}

function handleAddSmartNote(inputEl) {
  const parsed = parseQuickNote(inputEl.value);
  if (!parsed || parsed.error === 'amount_limit') {
    showToast(
      parsed && parsed.error === 'amount_limit'
        ? `Số tiền quá lớn! Chỉ hỗ trợ tối đa ${fmtVND(MAX_AMOUNT_VND)} (1 tỷ VNĐ).`
        : 'Chưa nhận diện được số tiền. VD: "5 trứng 30k" hoặc "Mua rau 15k"',
      'error'
    );
    if (typeof triggerShake === 'function') triggerShake(inputEl);
    return;
  }
  const newNote = { id: generateUid('n'), ...parsed };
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
  if (state) state.fundSubTab = sub;
  document.getElementById('fundExpensesPanel').classList.toggle('hidden', sub !== 'expenses');
  document.getElementById('fundNotesPanel').classList.toggle('hidden', sub !== 'notes');
  document.querySelectorAll('.fund-sub-btn').forEach(btn => {
    const active = btn.dataset.fundSub === sub;
    btn.className = `fund-sub-btn min-h-[34px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
      active ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
    }`;
  });
}

function populateMonthFilter() {
  const sel = document.getElementById('fundMonthFilter');
  const current = sel.value || monthKey(0);
  const months = Array.from(new Set([
    ...state.expenses.map(e => (e.date || '').slice(0, 7)),
    ...state.quickNotes.map(n => (n.date || '').slice(0, 7))
  ].filter(Boolean))).sort().reverse();
  if (!months.includes(monthKey(0))) months.unshift(monthKey(0));
  sel.innerHTML = `<option value="all">Tất cả các tháng</option>` + months.map(m => {
    const [y, mm] = m.split('-');
    return `<option value="${m}">Tháng ${mm}/${y}</option>`;
  }).join('');
  sel.value = months.includes(current) || current === 'all' ? current : monthKey(0);
}

function renderOwnerFundCard(monthVal, stats) {
  const wrap = document.getElementById('ownerFundCard');
  if (!wrap) return;
  const owner = getRoomOwnerMember();
  const memberCount = state.members.length || 1;
  const budget = Number(state.monthlyBudget) || 0;
  const perMemberNorm = Math.round(budget / memberCount);

  let totalPaid = 0;
  let totalOwes = 0;
  let totalPending = 0;
  let pendingItemsCount = 0;
  Object.values(stats || {}).forEach(st => {
    totalPaid += st.paid || 0;
    totalOwes += st.owes || 0;
    totalPending += st.pendingAmount || 0;
    pendingItemsCount += st.pendingCount || 0;
  });

  const isOwner = isCurrentUserRoomOwner();
  wrap.innerHTML = `
    <div class="card p-4 border-brand-200/80 bg-gradient-to-r from-brand-50/60 via-white to-slate-50/60">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="space-y-1 min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-brand-600 text-white">
              <i data-lucide="shield-check" class="w-3 h-3"></i> Quỹ chủ phòng
            </span>
            <span class="text-xs font-bold text-slate-900 truncate">
              ${owner ? escapeHtml(owner.name) : 'Chưa có chủ phòng'}
            </span>
            ${pendingItemsCount > 0
              ? `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">⏳ ${pendingItemsCount} CK chờ duyệt</span>`
              : ''}
          </div>
          <p class="text-xs text-slate-600">
            Ngân sách quỹ tháng: <strong class="text-slate-900 num-tabular">${fmtVND(budget)}</strong>
            • Định mức chia đều: <strong class="text-brand-700 num-tabular">${fmtVND(perMemberNorm)}/người</strong> (${memberCount} thành viên)
          </p>
          <p class="text-[11px] text-slate-500">
            Đã duyệt thu: <strong class="text-emerald-700 num-tabular">${fmtVND(totalPaid)}</strong>
            • Chờ duyệt CK: <strong class="text-amber-700 num-tabular">${fmtVND(totalPending)}</strong>
            • Còn thiếu: <strong class="text-rose-600 num-tabular">${fmtVND(Math.max(0, totalOwes - totalPending))}</strong>
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2 shrink-0">
          <button type="button" id="createOwnerFundRoundBtn" class="btn-primary min-h-[36px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5">
            <i data-lucide="split" class="w-3.5 h-3.5"></i> Chia quỹ chủ phòng
          </button>
          ${isOwner ? `<button type="button" id="editOwnerBudgetBtn" class="min-h-[36px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-1">
            <i data-lucide="sliders-horizontal" class="w-3.5 h-3.5"></i> Sửa định mức
          </button>` : ''}
        </div>
      </div>
    </div>
  `;

  const createBtn = document.getElementById('createOwnerFundRoundBtn');
  if (createBtn) {
    createBtn.onclick = () => {
      if (typeof openExpenseModal === 'function') {
        openExpenseModal({ presetOwnerFund: true });
      }
    };
  }
  const editBudgetBtn = document.getElementById('editOwnerBudgetBtn');
  if (editBudgetBtn) {
    editBudgetBtn.onclick = () => {
      if (typeof openSettingsModal === 'function') openSettingsModal();
    };
  }
}


function canCurrentUserDeleteExpense(exp) {
  if (!exp || !currentUser) return false;
  if (typeof isCurrentUserRoomOwner === 'function' && isCurrentUserRoomOwner()) return true;
  if (typeof isCurrentUserRoomDeputy === 'function' && isCurrentUserRoomDeputy()) return true;
  const myPhone = normalizePhone(currentUser.phone);
  const myMember = (state && Array.isArray(state.members))
    ? state.members.find(m => (currentUser.id && m.userId === currentUser.id) || (myPhone && normalizePhone(m.phone) === myPhone))
    : null;
  return !!(myMember && (exp.payerId === myMember.id || exp.createdBy === myMember.id));
}

function renderFund() {
  setFundSubTab(state.fundSubTab || 'expenses');
  document.getElementById('notesCountBadge').textContent = String(state.quickNotes.length);
  populateMonthFilter();
  const monthVal = document.getElementById('fundMonthFilter').value;
  const catVal = document.getElementById('fundCategoryFilter').value;
  const statusVal = document.getElementById('fundStatusFilter').value;

  const stats = computeMemberStats(monthVal);
  renderOwnerFundCard(monthVal, stats);

  const balanceWrap = document.getElementById('memberBalanceCards');
  if (!state.members.length) {
    balanceWrap.innerHTML = `
      <div class="col-span-2 lg:col-span-4 card p-4 text-center text-xs text-slate-500">
        Chưa có thành viên nào trong phòng. Bấm <strong>Thành viên</strong> để thêm hoặc mời người cùng phòng.
      </div>
    `;
  } else {
    balanceWrap.innerHTML = state.members.map(m => {
      const st = stats[m.id] || { owes: 0, paid: 0, pendingCount: 0, pendingAmount: 0 };
      const isOwner = isMemberRoomOwner(m);
      return `
        <div class="card card-interactive p-3.5">
          <div class="flex items-center justify-between gap-1.5">
            <p class="text-xs font-bold text-slate-800 truncate">${escapeHtml(m.name)}</p>
            ${isOwner ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-brand-50 text-brand-700 shrink-0">Chủ phòng</span>' : (typeof isMemberRoomDeputy === 'function' && isMemberRoomDeputy(m) ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-800 shrink-0">Phó phòng</span>' : '')}
          </div>
          <p class="text-sm font-extrabold mt-1 ${st.owes > 0 ? 'text-rose-600' : 'text-brand-700'}">
            ${st.owes > 0 ? `Cần đóng ${fmtVND(st.owes)}` : 'Đã đóng đủ'}
          </p>
          <p class="text-[11px] text-slate-500 mt-0.5">Đã duyệt: ${fmtVND(st.paid)}</p>
          ${st.pendingCount > 0
            ? `<p class="text-[11px] font-semibold text-amber-700 mt-0.5">⏳ ${st.pendingCount} khoản chờ duyệt (${fmtVND(st.pendingAmount)})</p>`
            : ''}
        </div>
      `;
    }).join('');
  }

  const filtered = state.expenses
    .filter(e => {
      if (monthVal !== 'all' && !(e.date || '').startsWith(monthVal)) return false;
      if (catVal !== 'all' && e.category !== catVal) return false;
      const allPaid = e.participants.every(pid => getPaymentStatus(e, pid) === 'paid');
      const hasPending = e.participants.some(pid => getPaymentStatus(e, pid) === 'pending');
      if (statusVal === 'unpaid' && allPaid) return false;
      if (statusVal === 'paid' && !allPaid) return false;
      if (statusVal === 'pending' && !hasPending) return false;
      return true;
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const listEl = document.getElementById('expenseList');
  if (!filtered.length) {
    listEl.innerHTML = `<div class="card p-8 text-center text-xs text-slate-500">${
      state.expenses.length
        ? 'Không có khoản chi nào phù hợp bộ lọc.'
        : 'Chưa có khoản chi chung nào. Bấm <strong>"Ghi khoản chi mới"</strong> hoặc <strong>"Chia quỹ chủ phòng"</strong> để bắt đầu!'
    }</div>`;
  } else {
    listEl.innerHTML = filtered.map(exp => {
      const payer = getMember(exp.payerId);
      const isCustomSplit = exp.splitMode === 'owner_fund' || exp.splitMode === 'custom';
      const defaultShare = exp.amount / (exp.participants.length || 1);
      const paidCount = exp.participants.filter(pid => getPaymentStatus(exp, pid) === 'paid').length;
      const pendingCount = exp.participants.filter(pid => getPaymentStatus(exp, pid) === 'pending').length;
      const allPaid = paidCount === exp.participants.length;
      const splitLabel = exp.splitMode === 'owner_fund'
        ? 'Chia theo phần quỹ chủ phòng'
        : exp.splitMode === 'custom'
          ? 'Chia số tiền tùy chỉnh'
          : `${fmtVND(defaultShare)} / người`;
      const canVerify = canCurrentUserVerifyExpense(exp);

      return `
        <div class="card card-interactive p-4 space-y-3">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-sm font-bold text-slate-900">${escapeHtml(exp.title)}</span>
                <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${escapeHtml(exp.category)}</span>
                <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full ${allPaid ? 'bg-brand-50 text-brand-700' : 'bg-amber-50 text-amber-700'}">${paidCount}/${exp.participants.length} đã đóng</span>
                ${pendingCount > 0 ? `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">⏳ ${pendingCount} chờ duyệt</span>` : ''}
              </div>
              <p class="text-xs text-slate-500 mt-1">${fmtDateVN(exp.date)} • ${escapeHtml(payer.name)}${isMemberRoomOwner(payer) ? ' (Chủ phòng)' : ''} thu/ứng • ${splitLabel}</p>
            </div>
            <div class="text-right shrink-0 flex flex-col items-end gap-1">
              <p class="text-sm font-extrabold text-slate-900">${fmtVND(exp.amount)}</p>
              ${canCurrentUserDeleteExpense(exp) ? `<button data-delete-exp="${exp.id}" class="rmh-touch-danger text-xs text-rose-500 hover:bg-rose-50 px-2.5 py-1.5 rounded-lg font-medium transition">Xóa</button>` : ''}
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            ${exp.participants.map(pid => {
              const pm = getMember(pid);
              const status = getPaymentStatus(exp, pid);
              const share = getExpenseShare(exp, pid);
              const proof = exp.paymentProofs && exp.paymentProofs[pid];
              const weightVal = exp.splitWeights && exp.splitWeights[pid];

              let boxCls = 'bg-white border-slate-200 text-slate-700';
              let iconTxt = '○';
              if (status === 'paid') {
                boxCls = 'bg-brand-50 border-brand-200 text-brand-800';
                iconTxt = '✓';
              } else if (status === 'pending') {
                boxCls = 'bg-amber-50 border-amber-300 text-amber-900';
                iconTxt = '⏳';
              } else if (status === 'rejected') {
                boxCls = 'bg-rose-50 border-rose-200 text-rose-800';
                iconTxt = '!';
              }

              let actionHtml = '';
              if (status === 'paid') {
                actionHtml = proof && (proof.proofImage || proof.note || proof.proofFileName)
                  ? `<button data-pay-qr="${exp.id}|${pid}" class="shrink-0 min-h-[32px] px-2 py-1 rounded-lg bg-brand-100 text-brand-800 text-[11px] font-bold hover:bg-brand-200 inline-flex items-center gap-1" title="Xem biên lai đã duyệt"><i data-lucide="file-check-2" class="w-3 h-3"></i> Đã đóng</button>`
                  : `<span class="text-[11px] font-bold text-brand-700 shrink-0 px-1">Đã đóng</span>`;
              } else if (status === 'pending') {
                actionHtml = `<button data-pay-qr="${exp.id}|${pid}" class="shrink-0 min-h-[34px] sm:min-h-0 px-2.5 py-1.5 rounded-lg bg-amber-500 text-white text-[11px] font-bold hover:bg-amber-600 inline-flex items-center gap-1"><i data-lucide="${canVerify ? 'check-circle-2' : 'clock'}" class="w-3.5 h-3.5"></i> ${canVerify ? 'Duyệt CK' : 'Chờ duyệt'}</button>`;
              } else if (status === 'rejected') {
                actionHtml = `<button data-pay-qr="${exp.id}|${pid}" class="shrink-0 min-h-[34px] sm:min-h-0 px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold hover:bg-rose-700 inline-flex items-center gap-1"><i data-lucide="upload" class="w-3.5 h-3.5"></i> Gửi lại</button>`;
              } else {
                actionHtml = `<button data-pay-qr="${exp.id}|${pid}" class="shrink-0 min-h-[34px] sm:min-h-0 px-2.5 py-1.5 rounded-lg bg-brand-600 text-white text-[11px] font-bold hover:bg-brand-700 inline-flex items-center gap-1"><i data-lucide="qr-code" class="w-3.5 h-3.5"></i> Trả</button>`;
              }

              return `
                <div class="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs transition ${boxCls}">
                  <button data-toggle-paid="${exp.id}|${pid}" class="flex-1 min-h-[38px] sm:min-h-[28px] text-left min-w-0 py-1">
                    <span class="block truncate font-medium">${iconTxt} ${escapeHtml(pm.name)}</span>
                    ${isCustomSplit ? `<span class="block text-[10px] opacity-80 truncate num-tabular">${fmtVND(share)}${weightVal ? ` (${weightVal} phần)` : ''}</span>` : ''}
                  </button>
                  ${actionHtml}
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
        const canVerify = canCurrentUserVerifyExpense(exp);
        const status = getPaymentStatus(exp, pid);

        // Không cho phép tự đánh dấu "Đã đóng" khi chưa phải chủ phòng / người nhận tiền
        if (!canVerify) {
          openPayQrModal(expId, pid);
          showToast('Hãy gửi ảnh chụp biên lai & ghi chú chuyển khoản để chủ phòng xác nhận.', 'dark');
          return;
        }
        // Nếu đang có biên lai chờ duyệt, mở modal để chủ phòng xem biên lai trước khi duyệt
        if (status === 'pending') {
          openPayQrModal(expId, pid);
          return;
        }

        if (!exp.paidMap) exp.paidMap = {};
        exp.paidMap[pid] = !exp.paidMap[pid];
        if (!exp.paidMap[pid] && exp.paymentProofs && exp.paymentProofs[pid]) {
          exp.paymentProofs[pid].status = 'reverted';
        }
        if (exp.paidMap[pid] && exp.participants.every(id => exp.paidMap[id]) && typeof triggerConfetti === 'function') {
          triggerConfetti(btn);
        }
        logHistory(`Chủ phòng ${exp.paidMap[pid] ? 'xác nhận đã đóng' : 'mở lại'} cho ${getMember(pid).name} — khoản "${exp.title}".`);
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
        if (!canCurrentUserDeleteExpense(exp)) {
          showToast('Chỉ Chủ phòng, Phó phòng hoặc người tạo khoản chi mới có quyền xóa.', 'error');
          return;
        }
        if (!window.confirm(`Bạn có chắc muốn xóa khoản chi "${exp.title}" (${fmtVND(exp.amount)})?`)) return;
        if (typeof trackDeletedRoomItem === 'function') trackDeletedRoomItem(expId);
        state.expenses = state.expenses.filter(e => e.id !== expId);
        logHistory(`Đã xóa khoản chi "${exp.title}".`);
        saveState();
        renderAll();
        showToast('Đã xóa khoản chi.', 'dark');
      };
    });
  }

  renderNotes();
  if (window.lucide) lucide.createIcons();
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

  const monthSel = document.getElementById('fundMonthFilter');
  const activeMonth = monthSel && monthSel.value ? monthSel.value : monthKey(0);
  const report = computeNoteReport(activeMonth);
  const monthLabel = activeMonth === 'all' ? 'Tất cả' : `T${Number(activeMonth.split('-')[1])}/${activeMonth.split('-')[0]}`;
  document.getElementById('notesTotalBadge').textContent = `Tổng (${monthLabel}): ${fmtVND(report.total)}`;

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
  const visibleNotes = report.notes;
  if (!visibleNotes.length) {
    listEl.innerHTML = `<p class="p-6 text-center text-xs text-slate-500">${
      state.quickNotes.length
        ? 'Không có ghi chú chi vặt nào trong tháng đang chọn (đổi bộ lọc tháng để xem thêm).'
        : 'Chưa có ghi chú chi vặt nào.'
    }</p>`;
    return;
  }
  listEl.innerHTML = visibleNotes.map(n => `
    <div class="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition">
      <div class="min-w-0">
        <p class="text-xs font-bold text-slate-900 truncate">${escapeHtml(resolveNoteBuyerName(n))} — ${escapeHtml(n.item)}</p>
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
      if (typeof trackDeletedRoomItem === 'function') trackDeletedRoomItem(btn.dataset.delNote);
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
  const share = Math.round(getExpenseShare(exp, debtorId));
  const status = getPaymentStatus(exp, debtorId);
  const existingProof = (exp.paymentProofs && exp.paymentProofs[debtorId]) ? exp.paymentProofs[debtorId] : null;
  const canVerify = canCurrentUserVerifyExpense(exp);

  // Draft attachment state for this modal session
  let draftProofImage = existingProof ? (existingProof.proofImage || '') : '';
  let draftProofFileName = existingProof ? (existingProof.proofFileName || '') : '';
  let draftProofFileSize = existingProof ? (existingProof.proofFileSize || 0) : 0;

  let statusBannerHtml = '';
  if (status === 'paid') {
    statusBannerHtml = `
      <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2">
        <i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"></i>
        <div>
          <p class="font-bold">Đã được xác nhận Đã đóng</p>
          ${existingProof && existingProof.reviewedAt ? `<p class="text-[11px] text-emerald-700 mt-0.5">Xác nhận bởi ${escapeHtml(existingProof.reviewedBy || receiver.name)} lúc ${escapeHtml(existingProof.reviewedAt)}</p>` : ''}
        </div>
      </div>`;
  } else if (status === 'pending') {
    statusBannerHtml = `
      <div class="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-start gap-2">
        <i data-lucide="clock-4" class="w-4 h-4 text-amber-600 shrink-0 mt-0.5"></i>
        <div>
          <p class="font-bold">⏳ Đã gửi thông báo chuyển khoản — Đang chờ chủ phòng xác nhận</p>
          <p class="text-[11px] text-amber-800 mt-0.5">Khoản này <strong>chưa</strong> được tính là Đã đóng cho tới khi chủ phòng / người nhận kiểm tra biên lai và bấm xác nhận.</p>
        </div>
      </div>`;
  } else if (status === 'rejected') {
    statusBannerHtml = `
      <div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-2">
        <i data-lucide="alert-circle" class="w-4 h-4 text-rose-600 shrink-0 mt-0.5"></i>
        <div>
          <p class="font-bold">Chủ phòng báo chưa nhận được chuyển khoản</p>
          ${existingProof && existingProof.rejectReason ? `<p class="text-[11px] text-rose-800 mt-0.5">Lý do: ${escapeHtml(existingProof.rejectReason)}</p>` : ''}
          <p class="text-[11px] text-rose-700 mt-0.5">Vui lòng kiểm tra lại giao dịch và gửi lại ảnh chụp biên lai / ghi chú bên dưới.</p>
        </div>
      </div>`;
  }

  const submittedProofCard = existingProof && (existingProof.note || existingProof.proofImage || existingProof.proofFileName)
    ? `
      <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
        <div class="flex items-center justify-between gap-2">
          <p class="font-bold text-slate-800 inline-flex items-center gap-1.5">
            <i data-lucide="paperclip" class="w-3.5 h-3.5 text-brand-600"></i> Biên lai & Ghi chú đã gửi
          </p>
          <span class="text-[10px] text-slate-500">${escapeHtml(existingProof.submittedAt || '')}</span>
        </div>
        ${existingProof.note ? `<p class="text-slate-700 bg-white px-3 py-2 rounded-lg border border-slate-100">${escapeHtml(existingProof.note)}</p>` : ''}
        ${existingProof.proofImage
          ? `<div class="space-y-1">
              <img id="submittedProofImgPreview" src="${sanitizeSafeImageSrc(existingProof.proofImage)}" alt="Ảnh biên lai chuyển khoản" class="w-full max-h-56 object-contain rounded-xl bg-white border border-slate-200 cursor-zoom-in" />
              <p class="text-[10px] text-slate-400 text-center">Bấm vào ảnh để phóng to xem rõ biên lai</p>
            </div>`
          : existingProof.proofFileName
            ? `<div class="flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-700">
                <i data-lucide="file-text" class="w-4 h-4 text-brand-600 shrink-0"></i>
                <span class="truncate font-medium">${escapeHtml(existingProof.proofFileName)}</span>
                ${existingProof.proofFileSize ? `<span class="text-[10px] text-slate-400 shrink-0">(${Math.max(1, Math.round(existingProof.proofFileSize / 1024))} KB)</span>` : ''}
              </div>`
            : ''}
      </div>
    `
    : '';

  const ownerReviewControls = (status === 'pending' && canVerify)
    ? `
      <div class="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200 space-y-2.5">
        <p class="text-xs font-bold text-amber-900">Xác nhận của chủ phòng / người nhận tiền</p>
        <input id="rejectReasonInput" type="text" placeholder="Ghi chú nếu từ chối (VD: Chưa thấy tiền vào TK...)" class="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-400" />
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button type="button" id="approveTransferBtn" class="btn-primary py-2.5 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5">
            <i data-lucide="check-circle-2" class="w-4 h-4"></i> Xác nhận đã nhận tiền
          </button>
          <button type="button" id="rejectTransferBtn" class="py-2.5 px-3 rounded-xl bg-rose-600 text-white hover:bg-rose-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition">
            <i data-lucide="x-circle" class="w-4 h-4"></i> Chưa nhận được
          </button>
        </div>
      </div>
    `
    : '';

  const showSubmitForm = status === 'unpaid' || status === 'rejected' || (status === 'pending' && !canVerify);

  const body = document.getElementById('payQrModalBody');
  body.innerHTML = `
    <div class="space-y-4">
      ${statusBannerHtml}

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
        <div class="flex flex-col items-center justify-center p-4 rounded-2xl bg-slate-50 border border-slate-200 min-h-[210px]">
          ${receiver.qrImage
            ? `<img src="${sanitizeSafeImageSrc(receiver.qrImage)}" alt="QR ${escapeHtml(receiver.name)}" class="w-44 h-44 sm:w-48 sm:h-48 max-w-full object-contain rounded-xl bg-white border border-slate-200 p-1" />`
            : `<div class="text-center space-y-2">
                <div class="w-16 h-16 mx-auto rounded-2xl bg-slate-200/70 flex items-center justify-center text-slate-500">
                  <i data-lucide="qr-code" class="w-8 h-8"></i>
                </div>
                <p class="text-xs font-semibold text-slate-600">${escapeHtml(receiver.name)} chưa tải ảnh QR</p>
                <p class="text-[11px] text-slate-400">${typeof isMemberCurrentUser === 'function' && isMemberCurrentUser(receiver) ? 'Hãy tải ảnh mã QR ngân hàng / MoMo của bạn lên để mọi người quét.' : 'Nhắc ' + escapeHtml(receiver.name) + ' tải ảnh mã QR trong mục Thành viên để cả phòng cùng thấy.'}</p>
              </div>`
          }
          ${receiver.id && typeof isMemberCurrentUser === 'function' && isMemberCurrentUser(receiver) ? `<button type="button" id="uploadReceiverQrBtn" class="mt-3 px-3 py-2 rounded-lg border border-brand-200 bg-brand-50 text-brand-700 text-xs font-semibold hover:bg-brand-100 inline-flex items-center gap-1">
            <i data-lucide="upload" class="w-3.5 h-3.5"></i> ${receiver.qrImage ? 'Đổi ảnh QR của bạn' : 'Tải ảnh QR của bạn'}
          </button>` : ''}
        </div>

        <div class="space-y-3">
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Số tiền phải trả</p>
            <p class="text-3xl font-extrabold text-brand-700 mt-0.5 num-tabular">${fmtVND(share)}</p>
            <button type="button" id="copyPayAmountBtn" class="mt-1 text-xs font-semibold text-slate-600 hover:text-brand-700 inline-flex items-center gap-1 py-1">
              <i data-lucide="copy" class="w-3.5 h-3.5"></i> Sao chép số tiền (${share})
            </button>
          </div>
          <div class="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1 text-xs">
            <p><span class="text-slate-500">Người trả:</span> <strong>${escapeHtml(debtor.name)}</strong></p>
            <p><span class="text-slate-500">Người nhận:</span> <strong>${escapeHtml(receiver.name)}</strong>${isMemberRoomOwner(receiver) ? ' <span class="text-[10px] font-bold text-brand-700">(Chủ phòng)</span>' : ''}</p>
            <p><span class="text-slate-500">SĐT/Zalo:</span> <strong>${escapeHtml(receiver.phone || 'Chưa có')}</strong></p>
            <p><span class="text-slate-500">Khoản chi:</span> <strong>${escapeHtml(exp.title)}</strong></p>
            <p><span class="text-slate-500">Nội dung CK:</span> <strong>${escapeHtml(debtor.name)} tra ${escapeHtml(exp.title)}</strong></p>
          </div>
        </div>
      </div>

      ${submittedProofCard}
      ${ownerReviewControls}

      ${showSubmitForm ? `
        <div class="p-4 rounded-2xl bg-slate-50/90 border border-slate-200 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <p class="text-xs font-bold text-slate-900">Thông báo đã chuyển khoản cho chủ phòng</p>
            <span class="text-[10px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">Chờ duyệt sau khi gửi</span>
          </div>
          <div>
            <label class="block text-[11px] font-semibold text-slate-600 mb-1">Ghi chú chuyển khoản (Note)</label>
            <textarea id="payTransferNote" rows="2" placeholder="VD: Em vừa CK Vietcombank lúc 18:30, mã GD 123456..." class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-brand-500">${escapeHtml(existingProof && existingProof.note ? existingProof.note : '')}</textarea>
          </div>
          <div>
            <label class="block text-[11px] font-semibold text-slate-600 mb-1">Đính kèm ảnh chụp biên lai hoặc tệp (JPG/PNG/PDF)</label>
            <input id="payProofFileInput" type="file" accept="image/*,.pdf,.doc,.docx" class="hidden" />
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" id="pickPayProofBtn" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 inline-flex items-center gap-1.5">
                <i data-lucide="image-plus" class="w-3.5 h-3.5"></i> Chọn ảnh chụp / tệp biên lai
              </button>
              <button type="button" id="clearPayProofBtn" class="${draftProofImage || draftProofFileName ? '' : 'hidden'} px-2.5 py-2 rounded-xl text-rose-600 hover:bg-rose-50 text-xs font-semibold">Xóa tệp</button>
            </div>
            <div id="payProofPreviewBox" class="mt-2"></div>
          </div>
          <button type="button" id="submitTransferProofBtn" class="w-full py-2.5 rounded-xl btn-primary text-xs font-semibold inline-flex items-center justify-center gap-1.5">
            <i data-lucide="send" class="w-3.5 h-3.5"></i> ${status === 'pending' ? 'Cập nhật lại thông báo chuyển khoản' : 'Gửi thông báo chuyển khoản (Chờ chủ phòng duyệt)'}
          </button>
          ${status === 'pending' ? `<button type="button" id="cancelPendingProofBtn" class="w-full py-2 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs font-semibold hover:bg-slate-100">Hủy thông báo chuyển khoản</button>` : ''}
        </div>
      ` : ''}

      ${canVerify && status !== 'paid' ? `
        <button type="button" id="ownerDirectMarkPaidBtn" class="w-full py-2.5 rounded-xl border border-brand-200 bg-brand-50 text-brand-800 hover:bg-brand-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition">
          <i data-lucide="shield-check" class="w-3.5 h-3.5"></i> Chủ phòng xác nhận đã đóng trực tiếp (tiền mặt / đã thấy TK)
        </button>
      ` : ''}

      ${canVerify && status === 'paid' ? `
        <button type="button" id="ownerRevertPaidBtn" class="w-full py-2.5 rounded-xl bg-slate-200 text-slate-700 hover:bg-slate-300 text-xs font-semibold transition">
          Hoàn tác về Chưa đóng
        </button>
      ` : ''}
    </div>
  `;

  function renderProofDraftPreview() {
    const box = document.getElementById('payProofPreviewBox');
    const clrBtn = document.getElementById('clearPayProofBtn');
    if (!box) return;
    if (clrBtn) clrBtn.classList.toggle('hidden', !(draftProofImage || draftProofFileName));
    if (draftProofImage) {
      box.innerHTML = `
        <div class="flex items-center gap-3 p-2 rounded-xl bg-white border border-slate-200">
          <img src="${draftProofImage}" alt="Xem trước biên lai" class="w-16 h-16 object-cover rounded-lg border border-slate-100 shrink-0" />
          <div class="min-w-0">
            <p class="text-xs font-semibold text-slate-800 truncate">${escapeHtml(draftProofFileName || 'anh-bien-lai.jpg')}</p>
            <p class="text-[11px] text-emerald-700">Đã nén & sẵn sàng gửi chủ phòng</p>
          </div>
        </div>`;
    } else if (draftProofFileName) {
      box.innerHTML = `
        <div class="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-slate-200 text-xs">
          <i data-lucide="file-text" class="w-4 h-4 text-brand-600 shrink-0"></i>
          <span class="truncate font-medium text-slate-800">${escapeHtml(draftProofFileName)}</span>
          ${draftProofFileSize ? `<span class="text-[10px] text-slate-400 shrink-0">(${Math.max(1, Math.round(draftProofFileSize / 1024))} KB)</span>` : ''}
        </div>`;
    } else {
      box.innerHTML = '';
    }
    if (window.lucide) lucide.createIcons();
  }
  renderProofDraftPreview();

  document.getElementById('copyPayAmountBtn').onclick = () => copyText(String(share), `Đã copy số tiền ${share}!`);

  const zoomImg = document.getElementById('submittedProofImgPreview');
  if (zoomImg && existingProof && existingProof.proofImage) {
    zoomImg.onclick = () => {
      openImageLightbox(existingProof.proofImage, `Biên lai chuyển khoản — ${debtor.name} (${exp.title})`);
    };
  }

  const uploadQrBtn = document.getElementById('uploadReceiverQrBtn');
  if (uploadQrBtn && receiver.id) {
    uploadQrBtn.onclick = () => {
      pendingQrMemberId = receiver.id;
      window.__reopenPayQr = { expId, debtorId };
      document.getElementById('qrFileInput').click();
    };
  }

  const pickProofBtn = document.getElementById('pickPayProofBtn');
  const proofInput = document.getElementById('payProofFileInput');
  const clearProofBtn = document.getElementById('clearPayProofBtn');

  if (pickProofBtn && proofInput) {
    pickProofBtn.onclick = () => proofInput.click();
    proofInput.onchange = async (ev) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      if (file.type && file.type.startsWith('image/')) {
        try {
          const compressed = typeof compressImageFile === 'function'
            ? await compressImageFile(file, { maxDim: 720, maxOutputKB: 180, maxInputMB: 12 })
            : null;
          if (!compressed) throw new Error('Không thể nén ảnh biên lai.');
          draftProofImage = compressed;
          draftProofFileName = file.name || 'bien-lai.jpg';
          draftProofFileSize = file.size || 0;
          renderProofDraftPreview();
          showToast('Đã đính kèm ảnh chụp biên lai!', 'success');
        } catch (err) {
          showToast(err && err.message ? err.message : 'Không đọc được ảnh biên lai.', 'error');
        }
      } else {
        if (file.size > 15 * 1024 * 1024) {
          showToast('Tệp đính kèm vượt quá 15MB.', 'error');
          ev.target.value = '';
          return;
        }
        draftProofImage = '';
        draftProofFileName = file.name || 'bien-lai.pdf';
        draftProofFileSize = file.size || 0;
        renderProofDraftPreview();
        showToast(`Đã đính kèm tệp "${draftProofFileName}".`, 'success');
      }
      ev.target.value = '';
    };
  }

  if (clearProofBtn) {
    clearProofBtn.onclick = () => {
      draftProofImage = '';
      draftProofFileName = '';
      draftProofFileSize = 0;
      renderProofDraftPreview();
    };
  }

  const getLiveExp = () => (state && Array.isArray(state.expenses) ? state.expenses.find(e => e.id === expId) : null);

  const submitProofBtn = document.getElementById('submitTransferProofBtn');
  if (submitProofBtn) {
    submitProofBtn.onclick = () => {
      const liveExp = getLiveExp();
      if (!liveExp) {
        showToast('Khoản chi này vừa bị xóa hoặc không còn tồn tại.', 'error');
        closeModal('payQrModal');
        return;
      }
      const noteText = (document.getElementById('payTransferNote')?.value || '').trim();
      if (!noteText && !draftProofImage && !draftProofFileName) {
        showToast('Hãy đính kèm ảnh chụp biên lai/file hoặc ghi chú chuyển khoản trước khi gửi.', 'error');
        return;
      }
      if (!liveExp.paidMap) liveExp.paidMap = {};
      if (!liveExp.paymentProofs) liveExp.paymentProofs = {};
      const now = new Date();
      const stamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} • ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
      const prevProof = liveExp.paymentProofs[debtorId];
      // Quan trọng: KHÔNG tự đánh dấu paidMap = true; giữ false để chờ chủ phòng duyệt
      liveExp.paidMap[debtorId] = false;
      liveExp.paymentProofs[debtorId] = {
        status: 'pending',
        note: noteText,
        proofImage: draftProofImage,
        proofFileName: draftProofFileName,
        proofFileSize: draftProofFileSize,
        submittedAt: stamp,
        submittedBy: currentUser ? currentUser.name : debtor.name,
        amount: share,
        rejectReason: ''
      };
      if (!saveState()) {
        if (prevProof) liveExp.paymentProofs[debtorId] = prevProof;
        else delete liveExp.paymentProofs[debtorId];
        return;
      }
      logHistory(`${debtor.name} gửi thông báo chuyển khoản ${fmtVND(share)} (${liveExp.title})${draftProofFileName ? ` kèm ${draftProofFileName}` : ''} — chờ chủ phòng duyệt.`);
      saveState();
      if (typeof flushCloudRoomSync === 'function') flushCloudRoomSync();
      closeModal('payQrModal');
      renderAll();
      showToast('Đã gửi thông báo chuyển khoản kèm biên lai! Đang chờ chủ phòng xác nhận.', 'success');
    };
  }

  const cancelPendingBtn = document.getElementById('cancelPendingProofBtn');
  if (cancelPendingBtn) {
    cancelPendingBtn.onclick = () => {
      const liveExp = getLiveExp();
      if (!liveExp) { closeModal('payQrModal'); return; }
      if (liveExp.paymentProofs) delete liveExp.paymentProofs[debtorId];
      if (!liveExp.paidMap) liveExp.paidMap = {};
      liveExp.paidMap[debtorId] = false;
      logHistory(`${debtor.name} đã hủy thông báo chuyển khoản cho "${liveExp.title}".`);
      saveState();
      if (typeof flushCloudRoomSync === 'function') flushCloudRoomSync();
      closeModal('payQrModal');
      renderAll();
      showToast('Đã hủy thông báo chuyển khoản.', 'dark');
    };
  }

  const approveBtn = document.getElementById('approveTransferBtn');
  if (approveBtn) {
    approveBtn.onclick = () => {
      const liveExp = getLiveExp();
      if (!liveExp) { closeModal('payQrModal'); return; }
      if (!liveExp.paidMap) liveExp.paidMap = {};
      liveExp.paidMap[debtorId] = true;
      const now = new Date();
      const stamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} • ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
      if (liveExp.paymentProofs && liveExp.paymentProofs[debtorId]) {
        liveExp.paymentProofs[debtorId].status = 'approved';
        liveExp.paymentProofs[debtorId].reviewedAt = stamp;
        liveExp.paymentProofs[debtorId].reviewedBy = currentUser ? currentUser.name : receiver.name;
        liveExp.paymentProofs[debtorId].rejectReason = '';
      }
      if (typeof triggerConfetti === 'function') triggerConfetti();
      logHistory(`Chủ phòng xác nhận đã nhận ${fmtVND(share)} từ ${debtor.name} (${liveExp.title}).`);
      saveState();
      if (typeof flushCloudRoomSync === 'function') flushCloudRoomSync();
      closeModal('payQrModal');
      renderAll();
      showToast(`Đã xác nhận ${debtor.name} hoàn tất đóng tiền!`, 'success');
    };
  }

  const rejectBtn = document.getElementById('rejectTransferBtn');
  if (rejectBtn) {
    rejectBtn.onclick = () => {
      const liveExp = getLiveExp();
      if (!liveExp) { closeModal('payQrModal'); return; }
      const reason = (document.getElementById('rejectReasonInput')?.value || '').trim() || 'Chưa nhận được tiền trong tài khoản.';
      if (!liveExp.paidMap) liveExp.paidMap = {};
      liveExp.paidMap[debtorId] = false;
      if (!liveExp.paymentProofs) liveExp.paymentProofs = {};
      if (!liveExp.paymentProofs[debtorId]) liveExp.paymentProofs[debtorId] = {};
      liveExp.paymentProofs[debtorId].status = 'rejected';
      liveExp.paymentProofs[debtorId].rejectReason = reason;
      logHistory(`Chủ phòng từ chối thông báo CK của ${debtor.name} (${liveExp.title}): ${reason}`);
      saveState();
      if (typeof flushCloudRoomSync === 'function') flushCloudRoomSync();
      closeModal('payQrModal');
      renderAll();
      showToast(`Đã báo chưa nhận được tiền cho ${debtor.name}.`, 'dark');
    };
  }

  const directPaidBtn = document.getElementById('ownerDirectMarkPaidBtn');
  if (directPaidBtn) {
    directPaidBtn.onclick = () => {
      const liveExp = getLiveExp();
      if (!liveExp) { closeModal('payQrModal'); return; }
      if (!liveExp.paidMap) liveExp.paidMap = {};
      liveExp.paidMap[debtorId] = true;
      const now = new Date();
      const stamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} • ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
      if (!liveExp.paymentProofs) liveExp.paymentProofs = {};
      if (liveExp.paymentProofs[debtorId]) {
        liveExp.paymentProofs[debtorId].status = 'approved';
        liveExp.paymentProofs[debtorId].reviewedAt = stamp;
        liveExp.paymentProofs[debtorId].reviewedBy = currentUser ? currentUser.name : receiver.name;
      }
      if (typeof triggerConfetti === 'function') triggerConfetti();
      logHistory(`Chủ phòng xác nhận trực tiếp ${debtor.name} đã đóng ${fmtVND(share)} (${liveExp.title}).`);
      saveState();
      if (typeof flushCloudRoomSync === 'function') flushCloudRoomSync();
      closeModal('payQrModal');
      renderAll();
      showToast(`Đã đánh dấu ${debtor.name} đã đóng tiền!`, 'success');
    };
  }

  const revertPaidBtn = document.getElementById('ownerRevertPaidBtn');
  if (revertPaidBtn) {
    revertPaidBtn.onclick = () => {
      const liveExp = getLiveExp();
      if (!liveExp) { closeModal('payQrModal'); return; }
      if (!liveExp.paidMap) liveExp.paidMap = {};
      liveExp.paidMap[debtorId] = false;
      if (liveExp.paymentProofs && liveExp.paymentProofs[debtorId]) {
        liveExp.paymentProofs[debtorId].status = 'reverted';
      }
      logHistory(`Chủ phòng chuyển khoản "${liveExp.title}" của ${debtor.name} về Chưa đóng.`);
      saveState();
      if (typeof flushCloudRoomSync === 'function') flushCloudRoomSync();
      closeModal('payQrModal');
      renderAll();
      showToast('Đã chuyển về Chưa đóng.', 'dark');
    };
  }

  openModal('payQrModal');
  if (window.lucide) lucide.createIcons();
}

function openImageLightbox(src, caption = 'Ảnh biên lai chuyển khoản') {
  const modal = document.getElementById('imageLightboxModal');
  const img = document.getElementById('lightboxImg');
  const cap = document.getElementById('lightboxCaption');
  if (!modal || !img || !src) return;
  img.src = src;
  if (cap) cap.textContent = caption;
  openModal('imageLightboxModal');
  if (window.lucide) lucide.createIcons();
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
    const amount = parseMoneyInput(document.getElementById('noteAmountInput').value);
    if (!item) {
      showToast('Vui lòng nhập tên món chi vặt.', 'error');
      return;
    }
    if (!isValidMoneyAmount(amount)) {
      showToast(`Số tiền phải từ 1đ đến ${fmtVND(MAX_AMOUNT_VND)} (tối đa 1 tỷ VNĐ).`, 'error');
      return;
    }
    state.quickNotes.unshift({ id: generateUid('n'), buyerId, buyerName, item, amount, date: isoDate(0), raw: '' });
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
