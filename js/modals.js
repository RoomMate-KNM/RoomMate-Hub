/* ==========================================================================
   modals.js - Quản lý các Modal: Mời QR, Thêm chi, Thành viên (Thêm/Sửa/Xóa), Cài đặt
   ========================================================================== */

let editingMemberId = null;
let verifiedNewMemberEmail = '';
let pendingRoleConfirmAction = null;

function openRoleConfirmModal({ type, target, currentDeputyName, onConfirm }) {
  const modal = document.getElementById('roleConfirmModal');
  if (!modal) {
    if (typeof onConfirm === 'function') onConfirm();
    return;
  }
  const iconBox = document.getElementById('roleConfirmIconBox');
  const titleEl = document.getElementById('roleConfirmTitle');
  const descEl = document.getElementById('roleConfirmDesc');
  const noticeEl = document.getElementById('roleConfirmNotice');
  const checkWrap = document.getElementById('roleConfirmCheckWrap');
  const checkbox = document.getElementById('roleConfirmCheckbox');
  const checkLabel = document.getElementById('roleConfirmCheckLabel');
  const submitBtn = document.getElementById('roleConfirmSubmitBtn');

  pendingRoleConfirmAction = typeof onConfirm === 'function' ? onConfirm : null;
  const targetNameHtml = escapeHtml(target?.name || 'thành viên này');

  if (type === 'owner') {
    iconBox.className = 'w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0';
    iconBox.innerHTML = '<i data-lucide="shield-alert" class="w-5 h-5"></i>';
    titleEl.textContent = 'Xác nhận nhượng quyền Chủ phòng';
    descEl.innerHTML = `Bạn đang chuyển nhượng toàn bộ quyền <strong>Chủ phòng</strong> cho <strong>${targetNameHtml}</strong>.`;
    noticeEl.className = 'p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 leading-relaxed space-y-1';
    noticeEl.innerHTML = `
      <div>• Bạn sẽ <strong>mất quyền Chủ phòng</strong> ngay sau khi xác nhận và trở thành thành viên thường.</div>
      <div>• <strong>${targetNameHtml}</strong> sẽ có toàn quyền quản lý phòng, duyệt thành viên mới, bổ nhiệm Phó phòng và quản lý quỹ.</div>
    `;
    checkWrap.classList.remove('hidden');
    checkbox.checked = false;
    checkLabel.textContent = `Tôi chắc chắn muốn chuyển quyền Chủ phòng cho ${target?.name || 'thành viên này'} (không thể tự hoàn tác).`;
    submitBtn.textContent = 'Xác nhận nhượng quyền';
    submitBtn.className = 'px-4 py-2.5 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 disabled:opacity-45 disabled:cursor-not-allowed transition';
    submitBtn.disabled = true;
    checkbox.onchange = () => {
      submitBtn.disabled = !checkbox.checked;
    };
  } else if (type === 'deputy_assign') {
    iconBox.className = 'w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0';
    iconBox.innerHTML = '<i data-lucide="user-check" class="w-5 h-5"></i>';
    titleEl.textContent = 'Xác nhận bổ nhiệm Phó phòng';
    descEl.innerHTML = `Bạn có chắc muốn chọn <strong>${targetNameHtml}</strong> làm <strong>Phó phòng</strong> không?`;
    noticeEl.className = 'p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-800 leading-relaxed space-y-1';
    noticeEl.innerHTML = `
      <div>• Phó phòng có quyền <strong>duyệt thành viên mới</strong>, <strong>duyệt biên lai đóng quỹ</strong> và <strong>xóa thành viên thường</strong>.</div>
      ${currentDeputyName ? `<div>• Lưu ý: Chức Phó phòng hiện tại của <strong>${escapeHtml(currentDeputyName)}</strong> sẽ được chuyển sang cho <strong>${targetNameHtml}</strong>.</div>` : ''}
    `;
    checkWrap.classList.add('hidden');
    checkbox.checked = false;
    checkbox.onchange = null;
    submitBtn.textContent = 'Xác nhận bổ nhiệm';
    submitBtn.className = 'px-4 py-2.5 rounded-xl bg-sky-600 text-white text-xs font-bold hover:bg-sky-700 disabled:opacity-45 disabled:cursor-not-allowed transition';
    submitBtn.disabled = false;
  } else {
    iconBox.className = 'w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0';
    iconBox.innerHTML = '<i data-lucide="user-minus" class="w-5 h-5"></i>';
    titleEl.textContent = 'Xác nhận gỡ chức Phó phòng';
    descEl.innerHTML = `Bạn có chắc muốn gỡ chức <strong>Phó phòng</strong> của <strong>${targetNameHtml}</strong> không?`;
    noticeEl.className = 'p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed space-y-1';
    noticeEl.innerHTML = `
      <div>• <strong>${targetNameHtml}</strong> sẽ trở lại làm thành viên thường và không còn quyền duyệt thành viên mới hay xóa thành viên.</div>
    `;
    checkWrap.classList.add('hidden');
    checkbox.checked = false;
    checkbox.onchange = null;
    submitBtn.textContent = 'Xác nhận gỡ chức';
    submitBtn.className = 'px-4 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-45 disabled:cursor-not-allowed transition';
    submitBtn.disabled = false;
  }

  submitBtn.onclick = () => {
    if (type === 'owner' && !checkbox.checked) return;
    const action = pendingRoleConfirmAction;
    pendingRoleConfirmAction = null;
    closeModal('roleConfirmModal');
    if (typeof action === 'function') action();
  };

  openModal('roleConfirmModal');
}


function isMemberCurrentUser(m) {
  if (!m || !currentUser) return false;
  if (currentUser.id && m.userId && m.userId === currentUser.id) return true;
  const myPhone = normalizePhone(currentUser.phone);
  return !!(myPhone && normalizePhone(m.phone) === myPhone);
}

function memberHasUnsettledExpenses(memberId) {
  return (state.expenses || []).some(exp => {
    const participants = exp.participants || [];
    const hasUnpaidAny = participants.some(pid => !exp.paidMap?.[pid]);
    if (!hasUnpaidAny) return false;
    // Đang nợ khoản này hoặc đang là người ứng trước mà người khác chưa trả hết
    const owesThis = participants.includes(memberId) && !exp.paidMap?.[memberId];
    const isPayerWithUnpaid = exp.payerId === memberId && hasUnpaidAny;
    return owesThis || isPayerWithUnpaid;
  });
}

function openInviteModal() {
  document.getElementById('inviteRoomLabel').textContent = state.roomName;
  document.getElementById('inviteRoomCodeText').textContent = state.roomCode;
  const baseUrl = window.location.href.split('?')[0];
  const inviteLink = `${baseUrl}?invite=${encodeURIComponent(state.roomCode)}&room=${encodeURIComponent(state.roomName)}`;
  document.getElementById('inviteLinkInput').value = inviteLink;

  const qrBox = document.getElementById('inviteQrCanvas');
  qrBox.innerHTML = '';
  if (typeof QRCode !== 'undefined') {
    new QRCode(qrBox, {
      text: inviteLink,
      width: 156,
      height: 156,
      colorDark: '#064e3b',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.M
    });
  } else {
    qrBox.innerHTML = `<p class="text-xs text-slate-500 p-4">Mã phòng: ${escapeHtml(state.roomCode)}</p>`;
  }
  openModal('inviteModal');
  if (typeof saveRoomToCloud === 'function' && state) {
    saveRoomToCloud(state);
  }
}

function computeExpenseModalShares() {
  const amt = parseMoneyInput(document.getElementById('expAmount')?.value);
  const mode = document.getElementById('expSplitMode')?.value || 'equal';
  const checked = Array.from(document.querySelectorAll('.exp-part-chk:checked')).map(c => c.value);
  const shares = {};
  const weights = {};
  if (!checked.length || amt <= 0) {
    return { amt, mode, checked, shares, weights, valid: false, sum: 0 };
  }
  if (mode === 'equal') {
    const each = Math.round(amt / checked.length);
    let assigned = 0;
    checked.forEach((pid, idx) => {
      const val = idx === checked.length - 1 ? Math.max(0, amt - assigned) : each;
      shares[pid] = val;
      assigned += val;
    });
    return { amt, mode, checked, shares, weights, valid: true, sum: amt };
  }
  if (mode === 'owner_fund') {
    let totalW = 0;
    checked.forEach(pid => {
      const inp = document.querySelector(`.exp-weight-input[data-pid="${pid}"]`);
      const w = Math.max(0, Number(inp ? inp.value : 1) || 0);
      weights[pid] = w;
      totalW += w;
    });
    if (totalW <= 0) return { amt, mode, checked, shares, weights, valid: false, sum: 0 };
    let assigned = 0;
    checked.forEach((pid, idx) => {
      const val = idx === checked.length - 1
        ? Math.max(0, amt - assigned)
        : Math.round((amt * weights[pid]) / totalW);
      shares[pid] = val;
      assigned += val;
    });
    return { amt, mode, checked, shares, weights, valid: true, sum: amt };
  }
  // mode === 'custom'
  let sum = 0;
  checked.forEach(pid => {
    const inp = document.querySelector(`.exp-custom-input[data-pid="${pid}"]`);
    const v = Math.max(0, Math.round(Number(inp ? inp.value : 0) || 0));
    shares[pid] = v;
    sum += v;
  });
  return { amt, mode, checked, shares, weights, valid: sum === amt, sum };
}

function renderExpenseParticipantsInputs() {
  const wrap = document.getElementById('expParticipants');
  const mode = document.getElementById('expSplitMode')?.value || 'equal';
  const prevChecked = new Set(Array.from(document.querySelectorAll('.exp-part-chk:checked')).map(c => c.value));
  const hasPrev = document.querySelectorAll('.exp-part-chk').length > 0;
  const amt = parseMoneyInput(document.getElementById('expAmount')?.value);
  const checkedMembers = state.members.filter(m => (hasPrev ? prevChecked.has(m.id) : true));
  const activeCount = Math.max(1, checkedMembers.length);
  const customDefaults = {};
  if (amt > 0 && checkedMembers.length) {
    const base = Math.floor(amt / activeCount);
    const rem = amt - base * activeCount;
    checkedMembers.forEach((cm, idx) => {
      customDefaults[cm.id] = base + (idx < rem ? 1 : 0);
    });
  }

  wrap.className = mode === 'equal' ? 'grid grid-cols-2 gap-2' : 'space-y-2';
  wrap.innerHTML = state.members.map(m => {
    const isChecked = hasPrev ? prevChecked.has(m.id) : true;
    const ownerTag = isMemberRoomOwner(m) ? ' (Chủ phòng)' : '';
    if (mode === 'owner_fund') {
      return `
        <div class="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white">
          <label class="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
            <input type="checkbox" class="exp-part-chk accent-emerald-600" value="${m.id}" ${isChecked ? 'checked' : ''} />
            <span class="truncate font-medium">${escapeHtml(m.name)}${ownerTag}</span>
          </label>
          <div class="flex items-center gap-1 shrink-0">
            <input type="number" min="0" step="0.5" value="1" data-pid="${m.id}" class="exp-weight-input w-16 px-2 py-1 rounded-lg border border-slate-200 text-xs text-right font-semibold" />
            <span class="text-[11px] text-slate-500">phần</span>
          </div>
        </div>`;
    }
    if (mode === 'custom') {
      return `
        <div class="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white">
          <label class="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
            <input type="checkbox" class="exp-part-chk accent-emerald-600" value="${m.id}" ${isChecked ? 'checked' : ''} />
            <span class="truncate font-medium">${escapeHtml(m.name)}${ownerTag}</span>
          </label>
          <div class="flex items-center gap-1 shrink-0">
            <input type="number" min="0" step="1000" value="${isChecked ? (customDefaults[m.id] ?? '') : 0}" data-pid="${m.id}" class="exp-custom-input w-24 px-2 py-1 rounded-lg border border-slate-200 text-xs text-right font-semibold" placeholder="VNĐ" />
            <span class="text-[11px] text-slate-500">đ</span>
          </div>
        </div>`;
    }
    return `
      <label class="flex items-center gap-2 px-2.5 py-2 rounded-xl border border-slate-200 text-xs cursor-pointer hover:bg-slate-50">
        <input type="checkbox" class="exp-part-chk accent-emerald-600" value="${m.id}" ${isChecked ? 'checked' : ''} />
        <span class="truncate">${escapeHtml(m.name)}${ownerTag}</span>
      </label>`;
  }).join('');

  wrap.querySelectorAll('.exp-part-chk, .exp-weight-input, .exp-custom-input').forEach(el => {
    el.oninput = updateSplitPreview;
    el.onchange = updateSplitPreview;
  });
  updateSplitPreview();
}

function updateSplitPreview() {
  const preview = document.getElementById('expSplitPreview');
  if (!preview) return;
  const res = computeExpenseModalShares();
  if (!res.checked.length) {
    preview.textContent = 'Chọn ít nhất 1 người để chia tiền.';
    return;
  }
  if (res.amt <= 0) {
    preview.textContent = 'Nhập số tiền (> 0đ) để xem chi tiết phần chia.';
    return;
  }
  if (res.mode === 'equal') {
    const vals = res.checked.map(pid => res.shares[pid]);
    const allSame = vals.every(v => v === vals[0]);
    preview.textContent = allSame
      ? `Chia đều cho ${res.checked.length} bạn: ${fmtVND(vals[0])} / người (tổng khớp ${fmtVND(res.amt)}).`
      : `Chia đều ${fmtVND(res.amt)} cho ${res.checked.length} bạn: ${vals.slice(0, -1).map(v => fmtVND(v)).join(', ')} và ${fmtVND(vals[vals.length - 1])} (tổng khớp 100%).`;
    return;
  }
  if (res.mode === 'owner_fund') {
    if (!res.valid) {
      preview.textContent = 'Tổng hệ số phần phải lớn hơn 0.';
      return;
    }
    const parts = res.checked.map(pid => `${getMember(pid).name}: ${fmtVND(res.shares[pid])}`);
    preview.textContent = `Chia theo quỹ chủ phòng — ${parts.join(' • ')}`;
    return;
  }
  const diff = res.amt - res.sum;
  if (diff === 0) {
    preview.textContent = `Tổng khớp 100% (${fmtVND(res.sum)}) cho ${res.checked.length} bạn.`;
  } else if (diff > 0) {
    preview.textContent = `Chưa đủ tổng quỹ: còn thiếu ${fmtVND(diff)} (đã phân bổ ${fmtVND(res.sum)} / ${fmtVND(res.amt)}).`;
  } else {
    preview.textContent = `Vượt tổng quỹ ${fmtVND(Math.abs(diff))} (đã phân bổ ${fmtVND(res.sum)} / ${fmtVND(res.amt)}).`;
  }
}

function openExpenseModal(options = {}) {
  const opts = (options && typeof options === 'object' && !(options instanceof Event)) ? options : {};
  if (!state.members.length) {
    showToast('Hãy thêm ít nhất 1 thành viên trước khi ghi khoản chi.', 'error');
    renderMembersModal();
    openModal('membersModal');
    return;
  }
  const owner = getRoomOwnerMember();
  document.getElementById('expDate').value = isoDate(0);
  document.getElementById('expPayer').innerHTML = state.members
    .map(m => `<option value="${m.id}">${escapeHtml(m.name)}${isMemberRoomOwner(m) ? ' (Chủ phòng)' : ''}</option>`)
    .join('');
  if (owner) document.getElementById('expPayer').value = owner.id;

  const splitModeEl = document.getElementById('expSplitMode');
  const titleEl = document.getElementById('expTitle');
  const amtEl = document.getElementById('expAmount');
  const catEl = document.getElementById('expCategory');
  const autoPaidEl = document.getElementById('expPayerAutoPaid');

  if (opts.presetOwnerFund) {
    const [y, mm] = monthKey(0).split('-');
    if (titleEl) titleEl.value = `Thu quỹ phòng tháng ${Number(mm)}/${y}`;
    if (amtEl) amtEl.value = String(state.monthlyBudget || 1500000);
    if (catEl) catEl.value = 'Quỹ phòng';
    if (splitModeEl) splitModeEl.value = 'owner_fund';
    if (autoPaidEl) autoPaidEl.checked = true;
  } else {
    if (splitModeEl) splitModeEl.value = 'equal';
    if (autoPaidEl) autoPaidEl.checked = true;
  }

  // Clear old checkboxes before rendering fresh
  document.getElementById('expParticipants').innerHTML = '';
  renderExpenseParticipantsInputs();
  if (splitModeEl) splitModeEl.onchange = renderExpenseParticipantsInputs;
  document.getElementById('expAmount').oninput = updateSplitPreview;
  openModal('expenseModal');
}

function renderJoinRequestsPanel() {
  const box = document.getElementById('joinRequestsSection');
  if (!box) return;
  const reqs = Array.isArray(state && state.joinRequests) ? state.joinRequests : [];
  const canApprove = typeof canCurrentUserApproveMembers === 'function' && canCurrentUserApproveMembers();
  if (!canApprove || !reqs.length) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <p class="text-xs font-bold text-amber-900 flex items-center gap-1.5">
          <i data-lucide="user-check" class="w-4 h-4 text-amber-600"></i>
          Yêu cầu chờ duyệt (${reqs.length})
        </p>
        <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-900">Chủ / Phó phòng</span>
      </div>
      <div class="space-y-2">
        ${reqs.map(r => `
          <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-amber-200/80">
            <div class="min-w-0">
              <p class="text-xs font-bold text-slate-900 truncate">${escapeHtml(r.name || 'Người dùng mới')}</p>
              <p class="text-[11px] text-slate-500 truncate">${escapeHtml(r.phone || '')}${r.email ? ` • ${escapeHtml(r.email)}` : ''}${r.requestedAt ? ` • ${escapeHtml(r.requestedAt)}` : ''}</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" data-approve-join="${escapeHtml(r.id)}" class="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold hover:bg-emerald-700 transition">Duyệt</button>
              <button type="button" data-reject-join="${escapeHtml(r.id)}" class="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-600 text-[11px] font-semibold hover:bg-rose-100 transition">Từ chối</button>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  const bindReview = (selector, action) => {
    box.querySelectorAll(selector).forEach(btn => {
      btn.onclick = async () => {
        const reqId = btn.getAttribute(action === 'approve' ? 'data-approve-join' : 'data-reject-join');
        btn.disabled = true;
        btn.textContent = action === 'approve' ? 'Đang duyệt...' : 'Đang hủy...';
        const res = await reviewJoinRequestOnCloud(reqId, action);
        if (res && res.ok) {
          showToast(
            action === 'approve'
              ? `Đã duyệt ${(res.approvedUser && res.approvedUser.name) || 'thành viên mới'} gia nhập phòng!`
              : 'Đã từ chối yêu cầu tham gia.',
            action === 'approve' ? 'success' : 'dark'
          );
        } else if (res && res.offline) {
          // Fallback cục bộ khi offline
          const idx = (state.joinRequests || []).findIndex(x => x.id === reqId);
          if (idx !== -1) {
            const [item] = state.joinRequests.splice(idx, 1);
            if (action === 'approve') {
              state.members.push({ id: generateUid('m'), userId: item.userId, name: item.name, phone: item.phone, email: item.email || '', busyDays: [], qrImage: '' });
            }
            if (typeof trackDeletedRoomItem === 'function') trackDeletedRoomItem(reqId);
            saveState();
            renderAll();
            renderMembersModal();
            showToast(action === 'approve' ? `Đã duyệt ${item.name}!` : 'Đã từ chối yêu cầu.', 'success');
          }
        } else {
          btn.disabled = false;
          btn.textContent = action === 'approve' ? 'Duyệt' : 'Từ chối';
          showToast((res && res.error) || 'Không thể xử lý yêu cầu duyệt.', 'error');
        }
      };
    });
  };
  bindReview('[data-approve-join]', 'approve');
  bindReview('[data-reject-join]', 'reject');
  if (window.lucide) lucide.createIcons();
}

function renderMembersModal() {
  renderJoinRequestsPanel();
  const container = document.getElementById('membersListModal');
  if (!state.members.length) {
    container.innerHTML = `<p class="text-xs text-slate-500 text-center py-4 bg-slate-50 rounded-xl border border-slate-100">Chưa có thành viên nào. Hãy thêm bạn cùng phòng bên dưới hoặc mời qua link/QR.</p>`;
  } else {
    container.innerHTML = state.members.map(m => {
      const isMe = isMemberCurrentUser(m);
      const canRemove = !isMe && !isMemberRoomOwner(m) && state.members.length > 1 && (typeof canCurrentUserApproveMembers === 'function' && canCurrentUserApproveMembers());
      if (editingMemberId === m.id && isMe) {
        const currentGmail = (m.email || (currentUser && currentUser.email) || '').trim().toLowerCase();
        return `
          <form data-edit-member-form="${m.id}" novalidate class="p-3.5 rounded-xl bg-brand-50/70 border border-brand-200 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <p class="text-[11px] font-bold text-brand-800">Chỉnh sửa thông tin tài khoản của bạn</p>
              <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">Cần xác thực Gmail</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input name="name" required type="text" value="${escapeHtml(m.name)}" placeholder="Họ và tên" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-brand-500" />
              <input name="phone" type="tel" required value="${escapeHtml(m.phone || '')}" placeholder="Số điện thoại (bắt buộc)" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-brand-500" />
            </div>
            <input name="email" type="email" required value="${escapeHtml(m.email || '')}" placeholder="Gmail của bạn (bắt buộc để nhận mã OTP)" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-brand-500" />
            <div class="p-2.5 rounded-xl bg-white border border-brand-200/80 space-y-2">
              <p class="text-[11px] text-slate-600 leading-relaxed">
                ${currentGmail
                  ? `Mã OTP 6 số sẽ gửi về Gmail hiện tại của bạn: <strong class="text-slate-900">${escapeHtml(currentGmail)}</strong>`
                  : 'Tài khoản chưa có Gmail — hãy nhập Gmail của bạn ở trên rồi bấm <strong>Gửi mã OTP</strong> để xác thực.'}
              </p>
              <div class="flex gap-2">
                <input name="otpCode" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="Nhập mã OTP 6 số từ Gmail" class="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-brand-500" />
                <button type="button" data-send-edit-otp="${m.id}" class="shrink-0 px-3 py-1.5 rounded-lg border border-brand-200 bg-brand-50 text-brand-700 text-[11px] font-semibold hover:bg-brand-100 transition">Gửi mã OTP</button>
              </div>
            </div>
            <div class="flex justify-end gap-2 pt-1">
              <button type="button" data-cancel-edit-member class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-semibold hover:bg-slate-50">Hủy</button>
              <button type="submit" class="btn-primary px-3.5 py-1.5 rounded-lg text-xs font-semibold">Xác thực & Lưu</button>
            </div>
          </form>
        `;
      }
      return `
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="flex items-center gap-3 min-w-0 flex-1">
            <div class="w-12 h-12 rounded-xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
              ${m.qrImage
                ? `<img src="${sanitizeSafeImageSrc(m.qrImage)}" alt="QR" class="w-full h-full object-cover" />`
                : `<span class="avatar-badge w-9 h-9 text-xs">${escapeHtml(getInitials(m.name))}</span>`}
            </div>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <p class="text-xs font-bold text-slate-900 break-words leading-snug" title="${escapeHtml(m.name)}">${escapeHtml(m.name)}</p>
                ${isMemberRoomOwner(m) ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 shrink-0">Chủ phòng</span>' : ''}
                ${!isMemberRoomOwner(m) && typeof isMemberRoomDeputy === 'function' && isMemberRoomDeputy(m) ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-800 shrink-0">Phó phòng</span>' : ''}
                ${isMe ? '<span class="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-50 text-brand-700 shrink-0">Bạn</span>' : ''}
              </div>
              <p class="text-[11px] text-slate-500 break-all leading-snug" title="${escapeHtml((m.phone || '') + (m.email ? ' • ' + m.email : ''))}">${escapeHtml(m.phone || 'Chưa có SĐT')}${m.email ? ` • ${escapeHtml(m.email)}` : ''}</p>
              ${isMe ? `<button data-upload-qr="${m.id}" class="text-[11px] font-semibold text-brand-700 hover:underline mt-0.5 py-0.5">${m.qrImage ? 'Đổi ảnh QR nhận tiền' : '+ Tải ảnh QR nhận tiền'}</button>` : ''}
            </div>
          </div>
          <div class="flex flex-wrap items-center justify-end gap-1.5 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200/70">
            ${isCurrentUserRoomOwner() && !isMemberRoomOwner(m) ? `<button data-set-deputy="${m.id}" class="px-2 py-1.5 rounded-lg text-[11px] font-semibold text-sky-700 hover:bg-sky-50 transition" title="${typeof isMemberRoomDeputy === 'function' && isMemberRoomDeputy(m) ? 'Gỡ chức Phó phòng' : 'Chọn làm Phó phòng'}">${typeof isMemberRoomDeputy === 'function' && isMemberRoomDeputy(m) ? 'Gỡ Phó phòng' : 'Phó phòng'}</button>` : ''}
            ${isCurrentUserRoomOwner() && !isMemberRoomOwner(m) ? `<button data-set-owner="${m.id}" class="px-2 py-1.5 rounded-lg text-[11px] font-semibold text-amber-700 hover:bg-amber-50 transition" title="Chuyển nhượng quyền Chủ phòng">Nhượng quyền</button>` : ''}
            ${isMe ? `<button data-edit-member="${m.id}" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-brand-700 hover:bg-brand-50 transition">Sửa</button>` : ''}
            ${canRemove
              ? `<button data-remove-member="${m.id}" class="rmh-touch-danger px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 transition">Xóa</button>`
              : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  container.querySelectorAll('[data-set-owner]').forEach(btn => {
    btn.onclick = () => {
      if (!isCurrentUserRoomOwner()) {
        showToast('Chỉ Chủ phòng mới có quyền chuyển nhượng chức Chủ phòng.', 'error');
        return;
      }
      const mid = btn.dataset.setOwner;
      const target = state.members.find(x => x.id === mid);
      if (!target || isMemberRoomOwner(target)) return;
      openRoleConfirmModal({
        type: 'owner',
        target,
        onConfirm: () => {
          state.ownerMemberId = target.id;
          if (state.deputyMemberId === target.id) state.deputyMemberId = '';
          if (!state.feedbackAdmin) state.feedbackAdmin = { ownerPhone: '', ownerEmail: '', webhookUrl: '', pinHash: '' };
          if (target.phone) state.feedbackAdmin.ownerPhone = normalizePhone(target.phone);
          if (target.email) state.feedbackAdmin.ownerEmail = target.email;
          logHistory(`Đã chuyển quyền Chủ phòng cho ${target.name}.`);
          saveState();
          renderMembersModal();
          renderAll();
          showToast(`Đã chuyển nhượng quyền Chủ phòng cho ${target.name}!`, 'success');
        }
      });
    };
  });

  container.querySelectorAll('[data-set-deputy]').forEach(btn => {
    btn.onclick = () => {
      if (!isCurrentUserRoomOwner()) {
        showToast('Chỉ Chủ phòng mới có quyền bổ nhiệm Phó phòng.', 'error');
        return;
      }
      const mid = btn.dataset.setDeputy;
      const target = state.members.find(x => x.id === mid);
      if (!target || isMemberRoomOwner(target)) return;
      const isRemoving = state.deputyMemberId === target.id;
      const currentDeputy = !isRemoving && state.deputyMemberId
        ? state.members.find(x => x.id === state.deputyMemberId)
        : null;
      openRoleConfirmModal({
        type: isRemoving ? 'deputy_remove' : 'deputy_assign',
        target,
        currentDeputyName: currentDeputy ? currentDeputy.name : '',
        onConfirm: () => {
          if (isRemoving) {
            state.deputyMemberId = '';
            logHistory(`Chủ phòng đã gỡ chức Phó phòng của ${target.name}.`);
            saveState();
            renderMembersModal();
            renderAll();
            showToast(`Đã gỡ chức Phó phòng của ${target.name}.`, 'dark');
          } else {
            state.deputyMemberId = target.id;
            logHistory(`Chủ phòng đã bổ nhiệm ${target.name} làm Phó phòng.`);
            saveState();
            renderMembersModal();
            renderAll();
            showToast(`Đã chọn ${target.name} làm Phó phòng!`, 'success');
          }
        }
      });
    };
  });

  container.querySelectorAll('[data-edit-member]').forEach(btn => {
    btn.onclick = () => {
      const target = state.members.find(x => x.id === btn.dataset.editMember);
      if (!target || !isMemberCurrentUser(target)) {
        showToast('Chỉ chủ tài khoản mới có quyền chỉnh sửa thông tin của chính mình.', 'error');
        return;
      }
      editingMemberId = target.id;
      renderMembersModal();
    };
  });

  container.querySelectorAll('[data-cancel-edit-member]').forEach(btn => {
    btn.onclick = () => {
      editingMemberId = null;
      renderMembersModal();
    };
  });

  container.querySelectorAll('[data-send-edit-otp]').forEach(btn => {
    btn.onclick = async () => {
      const mid = btn.dataset.sendEditOtp;
      const m = state.members.find(x => x.id === mid);
      if (!m || !isMemberCurrentUser(m)) {
        showToast('Bạn chỉ có thể gửi mã xác thực cho tài khoản của chính mình.', 'error');
        return;
      }
      const form = btn.closest('form');
      const existingEmail = (m.email || (currentUser && currentUser.email) || '').trim().toLowerCase();
      const typedEmail = form && form.elements.email ? form.elements.email.value.trim().toLowerCase() : '';
      const targetEmail = existingEmail || typedEmail;
      if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(targetEmail)) {
        showToast('Vui lòng nhập đúng địa chỉ Gmail để nhận mã xác thực 6 số.', 'error');
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Đang gửi...';
      const resp = await callEmailOtpApi({
        event: 'send_email_otp',
        email: targetEmail,
        name: m.name || (currentUser && currentUser.name) || 'bạn',
        purpose: 'Xác thực chỉnh sửa thông tin tài khoản RoomMate Hub'
      });
      btn.disabled = false;
      btn.textContent = 'Gửi lại mã';
      if (resp && resp.ok) {
        if (form) form.dataset.otpTargetEmail = targetEmail;
        showToast(`Đã gửi mã OTP 6 số tới ${targetEmail}. Vui lòng kiểm tra Gmail!`, 'success');
      } else {
        showToast((resp && resp.error) || 'Không gửi được mã OTP qua Gmail.', 'error');
      }
    };
  });

  container.querySelectorAll('[data-edit-member-form]').forEach(form => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const mid = form.dataset.editMemberForm;
      const m = state.members.find(x => x.id === mid);
      if (!m) return;
      const isMe = isMemberCurrentUser(m);
      if (!isMe) {
        showToast('Chỉ chủ tài khoản mới được phép chỉnh sửa thông tin này.', 'error');
        return;
      }
      const oldPhone = normalizePhone(m.phone);
      const oldEmail = (m.email || '').trim().toLowerCase();
      const newName = form.elements.name.value.trim();
      const newPhoneRaw = form.elements.phone.value.trim();
      const newEmail = form.elements.email.value.trim();

      if (!newName) {
        showToast('Vui lòng nhập họ và tên thành viên.', 'error');
        return;
      }
      if (isMe && !newPhoneRaw) {
        showToast('Không thể để trống số điện thoại của tài khoản đang đăng nhập.', 'error');
        return;
      }
      const otherMembers = state.members.filter(x => x.id !== mid);
      let newPhone = '';
      if (newPhoneRaw) {
        const phoneCheck = inspectVietnamPhone(newPhoneRaw, {
          existingPhones: otherMembers.map(x => x.phone).filter(Boolean),
          duplicateMessage: 'Số điện thoại này đã tồn tại ở một thành viên khác trong phòng.'
        });
        if (!phoneCheck.valid) {
          showToast(phoneCheck.message || 'Số điện thoại không hợp lệ.', 'error');
          return;
        }
        newPhone = phoneCheck.normalized;
      }
      let normalizedNewEmail = '';
      if (newEmail) {
        const emailCheck = inspectEmailAddress(newEmail, {
          existingEmails: otherMembers.map(x => x.email).filter(Boolean),
          duplicateMessage: 'Email này đã được dùng cho thành viên khác trong phòng.'
        });
        if (!emailCheck.valid) {
          showToast(emailCheck.suggestion ? `${emailCheck.message} Ý bạn là ${emailCheck.suggestion}?` : emailCheck.message, 'error');
          return;
        }
        normalizedNewEmail = emailCheck.normalized;
      }

      const otpCode = form.elements.otpCode ? form.elements.otpCode.value.trim() : '';
      const otpTargetEmail = form.dataset.otpTargetEmail || oldEmail || normalizedNewEmail;
      if (!otpTargetEmail) {
        showToast('Tài khoản cần có Gmail để nhận mã OTP xác thực trước khi lưu.', 'error');
        return;
      }
      if (!/^\d{6}$/.test(otpCode)) {
        showToast('Vui lòng bấm "Gửi mã OTP" và nhập đủ 6 chữ số gửi về Gmail.', 'error');
        if (form.elements.otpCode) form.elements.otpCode.focus();
        return;
      }

      const submitBtn = form.querySelector('button[type="submit"]');
      const origBtn = submitBtn ? submitBtn.textContent : '';
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Đang xác thực...'; }
      try {
        const cloudUpd = await callCloudAuthApi({
          event: 'update_user_profile',
          userId: (currentUser && currentUser.id) || m.userId || '',
          oldPhone: oldPhone,
          name: newName,
          phone: newPhone,
          email: normalizedNewEmail,
          otpEmail: otpTargetEmail,
          otpCode: otpCode
        });
        if (!cloudUpd || !cloudUpd.ok) {
          showToast((cloudUpd && cloudUpd.error) || 'Mã OTP không đúng hoặc không thể xác thực.', 'error');
          return;
        }
      } finally {
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = origBtn || 'Xác thực & Lưu'; }
      }

      if (isMe && currentUser) {
        if (newPhone !== oldPhone) {
          const dupAcc = accounts.find(a => normalizePhone(a.phone) === newPhone && a.id !== currentUser.id);
          if (dupAcc) {
            showToast('Số điện thoại mới đã được tài khoản khác sử dụng.', 'error');
            return;
          }
        }
        m.userId = currentUser.id || m.userId || '';
        currentUser.name = newName;
        currentUser.phone = newPhone;
        currentUser.email = normalizedNewEmail;
        saveSession(currentUser);
        const acc = accounts.find(a => (currentUser.id && a.id === currentUser.id) || normalizePhone(a.phone) === oldPhone);
        if (acc) {
          acc.name = newName;
          acc.phone = newPhone;
          acc.email = normalizedNewEmail;
          saveAccounts(accounts);
        }
        if (state.feedbackAdmin) {
          if (!state.feedbackAdmin.ownerPhone || normalizePhone(state.feedbackAdmin.ownerPhone) === oldPhone) {
            state.feedbackAdmin.ownerPhone = newPhone;
          }
          if (oldEmail && (state.feedbackAdmin.ownerEmail || '').trim().toLowerCase() === oldEmail) {
            state.feedbackAdmin.ownerEmail = normalizedNewEmail;
          }
        }
      }

      m.name = newName;
      m.phone = newPhone;
      m.email = normalizedNewEmail;
      (state.quickNotes || []).forEach(n => {
        if (n.buyerId === mid) n.buyerName = newName;
      });

      editingMemberId = null;
      logHistory(`Đã cập nhật thông tin thành viên: ${newName}.`);
      saveState();
      renderMembersModal();
      renderAll();
      showToast(`Đã cập nhật thông tin "${newName}"!`, 'success');
    };
  });

  container.querySelectorAll('[data-upload-qr]').forEach(btn => {
    btn.onclick = () => {
      const target = state.members.find(x => x.id === btn.dataset.uploadQr);
      if (!target || !isMemberCurrentUser(target)) {
        showToast('Chỉ chủ tài khoản mới có thể đổi ảnh QR nhận tiền của chính mình.', 'error');
        return;
      }
      pendingQrMemberId = btn.dataset.uploadQr;
      window.__reopenPayQr = null;
      document.getElementById('qrFileInput').click();
    };
  });

  container.querySelectorAll('[data-remove-member]').forEach(btn => {
    btn.onclick = () => {
      const mid = btn.dataset.removeMember;
      const removed = state.members.find(x => x.id === mid);
      if (!removed) return;

      if (typeof canCurrentUserApproveMembers === 'function' && !canCurrentUserApproveMembers()) {
        showToast('Chỉ Chủ phòng hoặc Phó phòng mới có quyền xóa thành viên khỏi phòng.', 'error');
        return;
      }
      if (isMemberRoomOwner(removed)) {
        showToast('Không thể xóa Chủ phòng khỏi danh sách.', 'error');
        return;
      }
      if (isMemberCurrentUser(removed)) {
        showToast('Không thể tự xóa tài khoản của chính bạn khỏi phòng.', 'error');
        return;
      }
      if (state.members.length <= 1) {
        showToast('Phòng cần giữ ít nhất 1 thành viên.', 'error');
        return;
      }
      if (memberHasUnsettledExpenses(mid)) {
        showToast(`Không thể xóa ${removed.name} vì còn khoản chi chưa tất toán. Hãy đánh dấu đã đóng hoặc xóa khoản chi trước.`, 'error');
        return;
      }
      if (!window.confirm(`Bạn có chắc muốn xóa thành viên "${removed.name}" khỏi phòng?`)) return;

      if (typeof trackDeletedRoomItem === 'function') trackDeletedRoomItem(mid);
      state.members = state.members.filter(x => x.id !== mid);
      if (state.deputyMemberId === mid) state.deputyMemberId = '';
      if (typeof syncScheduleAfterChange === 'function') syncScheduleAfterChange();
      logHistory(`Đã xóa thành viên ${removed.name} khỏi phòng.`);
      saveState();
      renderMembersModal();
      renderAll();
      showToast(`Đã xóa ${removed.name}.`, 'dark');
    };
  });

  if (window.lucide) lucide.createIcons();
}

function renderTasksModal() {
  const orderedDays = [1, 2, 3, 4, 5, 6, 0];
  document.getElementById('tasksListModal').innerHTML = state.tasks.map(t => {
    const days = Array.isArray(t.daysOfWeek) ? t.daysOfWeek : [0, 1, 2, 3, 4, 5, 6];
    return `
      <div class="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="text-xs font-bold text-slate-900 truncate">${escapeHtml(t.name)}</p>
            <p class="text-[11px] text-slate-500">Độ nặng: ${t.weight >= 3 ? 'Nặng' : t.weight === 2 ? 'Trung bình' : 'Nhẹ'}</p>
          </div>
          ${state.tasks.length > 1 ? `<button type="button" data-remove-task="${t.id}" class="rmh-touch-danger px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 shrink-0 transition">Xóa</button>` : ''}
        </div>
        <div class="flex flex-wrap items-center gap-1">
          ${orderedDays.map(d => {
            const active = days.includes(d);
            return `<button type="button" data-task-day="${t.id}|${d}" class="px-2 py-1 rounded-lg text-[11px] font-semibold border transition ${
              active ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
            }">${DAY_LABELS[d]}</button>`;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');

  document.querySelectorAll('[data-task-day]').forEach(btn => {
    btn.onclick = () => {
      const [tid, dayStr] = btn.dataset.taskDay.split('|');
      const d = Number(dayStr);
      const task = state.tasks.find(t => t.id === tid);
      if (!task) return;
      const cur = Array.isArray(task.daysOfWeek) ? [...task.daysOfWeek] : [0, 1, 2, 3, 4, 5, 6];
      if (cur.includes(d)) {
        if (cur.length <= 1) {
          showToast('Mỗi công việc cần được chọn ít nhất 1 thứ trong tuần.', 'error');
          return;
        }
        task.daysOfWeek = cur.filter(x => x !== d);
      } else {
        task.daysOfWeek = [...cur, d];
      }
      if (typeof syncScheduleAfterChange === 'function') syncScheduleAfterChange(true);
      saveState();
      renderTasksModal();
      renderAll();
    };
  });

  document.querySelectorAll('[data-remove-task]').forEach(btn => {
    btn.onclick = () => {
      const task = state.tasks.find(t => t.id === btn.dataset.removeTask);
      if (!task) return;
      if (!window.confirm(`Xóa công việc trực nhật "${task.name}"? (Các ngày đã hoàn thành vẫn được giữ nguyên)`)) return;
      if (typeof trackDeletedRoomItem === 'function') trackDeletedRoomItem(task.id);
      state.tasks = state.tasks.filter(t => t.id !== btn.dataset.removeTask);
      if (typeof syncScheduleAfterChange === 'function') syncScheduleAfterChange(true);
      saveState();
      renderTasksModal();
      renderAll();
      showToast(`Đã xóa việc "${task.name}".`, 'dark');
    };
  });
}

function openSettingsModal() {
  document.getElementById('setRoomName').value = state.roomName;
  document.getElementById('setBudget').value = state.monthlyBudget;
  const dueEl = document.getElementById('setPaymentDueDay');
  if (dueEl) dueEl.value = state.paymentDueDay || 5;
  const reqAppEl = document.getElementById('setRequireJoinApproval');
  const reqWrap = document.getElementById('setRequireJoinApprovalWrap');
  if (reqAppEl) {
    const canManage = typeof canCurrentUserApproveMembers === 'function' && canCurrentUserApproveMembers();
    reqAppEl.checked = state.requireJoinApproval !== false;
    reqAppEl.disabled = !canManage;
    if (reqWrap) reqWrap.classList.toggle('opacity-60', !canManage);
  }
  const canEditRoomSettings = (typeof canCurrentUserApproveMembers === 'function') ? canCurrentUserApproveMembers() : isCurrentUserRoomOwner();
  ['setRoomName', 'setBudget', 'setPaymentDueDay'].forEach(fid => {
    const el = document.getElementById(fid);
    if (el) el.disabled = !canEditRoomSettings;
  });
  const saveSetBtn = document.querySelector('#settingsForm button[type="submit"]');
  if (saveSetBtn) saveSetBtn.classList.toggle('hidden', !canEditRoomSettings);
  const resetBtn = document.getElementById('resetDataBtn');
  if (resetBtn) resetBtn.classList.toggle('hidden', !isCurrentUserRoomOwner());
  syncThemeControls();
  openModal('settingsModal');
}

function initModalEvents() {
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.onclick = () => {
      if (btn.dataset.close === 'roleConfirmModal') {
        pendingRoleConfirmAction = null;
      } else {
        editingMemberId = null;
      }
      closeModal(btn.dataset.close);
    };
  });
  document.querySelectorAll('.modal-backdrop').forEach(bd => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) {
        if (bd.id === 'roleConfirmModal') {
          pendingRoleConfirmAction = null;
        } else {
          editingMemberId = null;
        }
        closeModal(bd.id);
      }
    });
  });

  document.getElementById('quickAddExpenseBtn').onclick = openExpenseModal;
  document.getElementById('addExpenseBtnTab').onclick = openExpenseModal;
  document.getElementById('openMembersBtnDesktop').onclick = () => { editingMemberId = null; renderMembersModal(); openModal('membersModal'); };
  document.getElementById('openMembersBtnMobile').onclick = () => { editingMemberId = null; renderMembersModal(); openModal('membersModal'); };
  document.getElementById('openInviteBtnDesktop').onclick = openInviteModal;
  const inviteMobileBtn = document.getElementById('openInviteBtnMobile');
  if (inviteMobileBtn) inviteMobileBtn.onclick = openInviteModal;
  const inviteInMembersBtn = document.getElementById('openInviteBtnInMembers');
  if (inviteInMembersBtn) {
    inviteInMembersBtn.onclick = () => {
      closeModal('membersModal');
      openInviteModal();
    };
  }
  document.getElementById('manageTasksBtn').onclick = () => { renderTasksModal(); openModal('tasksModal'); };
  document.getElementById('openSettingsBtn').onclick = openSettingsModal;

  document.getElementById('copyInviteLinkBtn').onclick = () =>
    copyText(document.getElementById('inviteLinkInput').value, 'Đã sao chép link mời tham gia phòng!');

  document.getElementById('joinWithCurrentAccountBtn').onclick = () => {
    if (joinCurrentUserToRoom(state.roomCode, true)) {
      closeModal('inviteModal');
    }
  };

  document.getElementById('joinByCodeBtn').onclick = () => {
    const code = document.getElementById('joinCodeInput').value.trim().toUpperCase();
    if (!code) {
      showToast('Vui lòng nhập mã phòng.', 'error');
      return;
    }
    if (joinCurrentUserToRoom(code, true)) {
      document.getElementById('joinCodeInput').value = '';
      closeModal('inviteModal');
    }
  };

  // Nén & giới hạn dung lượng ảnh QR tự động trước khi lưu localStorage
  document.getElementById('qrFileInput').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !pendingQrMemberId) return;
    const m = state.members.find(x => x.id === pendingQrMemberId);
    if (!m || !isMemberCurrentUser(m)) {
      if (m) showToast('Chỉ chủ tài khoản mới có thể đổi ảnh QR của chính mình.', 'error');
      e.target.value = '';
      return;
    }
    try {
      const compressed = typeof compressImageFile === 'function'
        ? await compressImageFile(file, { maxDim: 480, maxOutputKB: 95, maxInputMB: 12 })
        : null;
      if (!compressed) throw new Error('Không thể xử lý ảnh QR.');
      const prevQr = m.qrImage || '';
      m.qrImage = compressed;
      if (!saveState()) {
        m.qrImage = prevQr;
        e.target.value = '';
        return;
      }
      logHistory(`Đã cập nhật ảnh QR nhận tiền cho ${m.name}.`);
      saveState();
      if (typeof flushCloudRoomSync === 'function') {
        flushCloudRoomSync();
      }
      renderMembersModal();
      renderAll();
      if (window.__reopenPayQr) {
        openPayQrModal(window.__reopenPayQr.expId, window.__reopenPayQr.debtorId);
        window.__reopenPayQr = null;
      }
      showToast(`Đã lưu & đồng bộ ảnh QR của ${m.name} lên đám mây!`, 'success');
    } catch (err) {
      showToast(err && err.message ? err.message : 'Không thể đọc ảnh QR. Hãy chọn ảnh nhỏ hơn.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  document.getElementById('expenseForm').onsubmit = (e) => {
    e.preventDefault();
    const title = document.getElementById('expTitle').value.trim();
    const amount = parseMoneyInput(document.getElementById('expAmount').value);
    const category = document.getElementById('expCategory').value;
    const date = document.getElementById('expDate').value || isoDate(0);
    const payerId = document.getElementById('expPayer').value;
    const participants = Array.from(document.querySelectorAll('.exp-part-chk:checked')).map(c => c.value);

    if (!title) {
      showToast('Vui lòng nhập tên khoản chi.', 'error');
      return;
    }
    if (!isValidMoneyAmount(amount)) {
      showToast(`Số tiền phải từ 1đ đến ${fmtVND(MAX_AMOUNT_VND)} (tối đa 1 tỷ VNĐ).`, 'error');
      return;
    }
    if (!participants.length) {
      showToast('Vui lòng chọn ít nhất 1 người chia tiền.', 'error');
      return;
    }
    const splitRes = computeExpenseModalShares();
    if (splitRes.mode === 'owner_fund' && !splitRes.valid) {
      showToast('Tổng hệ số phần phải lớn hơn 0.', 'error');
      return;
    }
    if (splitRes.mode === 'custom' && !splitRes.valid) {
      showToast(`Tổng số tiền chia (${fmtVND(splitRes.sum)}) chưa khớp với tổng khoản chi (${fmtVND(amount)}).`, 'error');
      return;
    }
    const autoPaidEl = document.getElementById('expPayerAutoPaid');
    const autoPaidPayer = autoPaidEl ? !!autoPaidEl.checked : true;
    const paidMap = {};
    participants.forEach(pid => { paidMap[pid] = autoPaidPayer && (pid === payerId); });
    const newExp = {
      id: generateUid('e'),
      title,
      amount,
      category,
      date,
      payerId,
      participants,
      paidMap,
      paymentProofs: {},
      splitMode: splitRes.mode,
      customShares: splitRes.shares,
      splitWeights: splitRes.mode === 'owner_fund' ? splitRes.weights : null
    };
    state.expenses.unshift(newExp);
    logHistory(`Thêm khoản chi "${title}" (${fmtVND(amount)}), ${getMember(payerId).name} ứng trước.`);
    if (!saveState()) {
      state.expenses.shift();
      return;
    }
    e.target.reset();
    closeModal('expenseModal');
    renderAll();
    showToast('Đã lưu khoản chi mới!', 'success');
    if (typeof triggerPop === 'function') triggerPop(document.getElementById('kpiCards'));
  };

  const newMemberPhoneEl = document.getElementById('newMemberPhone');
  const newMemberEmailEl = document.getElementById('newMemberEmail');
  const memberSendOtpBtn = document.getElementById('memberSendEmailOtpBtn');
  const memberOtpRow = document.getElementById('memberEmailOtpRow');
  const memberOtpInput = document.getElementById('memberEmailOtpInput');
  const memberConfirmOtpBtn = document.getElementById('memberConfirmEmailOtpBtn');

  const updateNewMemberPhoneLive = () => {
    if (!newMemberPhoneEl) return;
    const res = inspectVietnamPhone(newMemberPhoneEl.value, {
      existingPhones: state.members.map(m => m.phone).filter(Boolean),
      duplicateMessage: 'Số điện thoại này đã có trong phòng.'
    });
    const zaloLink = res.valid
      ? `<a href="https://zalo.me/${escapeHtml(res.normalized)}" target="_blank" rel="noopener" class="underline font-semibold text-brand-700">Kiểm tra Zalo</a>`
      : '';
    renderFieldFeedback('newMemberPhoneFeedback', res, {
      baseClass: 'mt-1 text-[11px] min-h-[14px]',
      okText: res.carrier ? `Đầu số ${res.carrier} hợp lệ.` : 'Số điện thoại hợp lệ.',
      extraHtml: zaloLink
    });
  };

  const updateNewMemberEmailLive = () => {
    if (!newMemberEmailEl) return;
    const res = inspectEmailAddress(newMemberEmailEl.value, {
      existingEmails: state.members.map(m => m.email).filter(Boolean),
      duplicateMessage: 'Email này đã có trong phòng.'
    });
    if (verifiedNewMemberEmail && verifiedNewMemberEmail !== res.normalized) {
      verifiedNewMemberEmail = '';
    }
    const isVerified = res.valid && verifiedNewMemberEmail && verifiedNewMemberEmail === res.normalized;
    const hasAppsScript = typeof getActiveAppsScriptUrl === 'function' && !!getActiveAppsScriptUrl();
    if (memberSendOtpBtn) {
      memberSendOtpBtn.classList.toggle('hidden', !res.valid || isVerified || !hasAppsScript);
    }
    if (isVerified && memberOtpRow) memberOtpRow.classList.add('hidden');
    renderFieldFeedback('newMemberEmailFeedback', res, {
      baseClass: 'mt-1 text-[11px] min-h-[14px]',
      okText: isVerified ? 'Đã xác minh Gmail thành viên!' : res.message,
      onApplySuggestion: (fixed) => {
        newMemberEmailEl.value = fixed;
        updateNewMemberEmailLive();
      }
    });
  };

  if (newMemberPhoneEl) newMemberPhoneEl.oninput = updateNewMemberPhoneLive;
  if (newMemberEmailEl) newMemberEmailEl.oninput = updateNewMemberEmailLive;

  if (memberSendOtpBtn) {
    memberSendOtpBtn.onclick = async () => {
      const email = newMemberEmailEl.value.trim().toLowerCase();
      const name = (document.getElementById('newMemberName')?.value || '').trim() || 'bạn cùng phòng';
      memberSendOtpBtn.disabled = true;
      memberSendOtpBtn.textContent = 'Đang gửi...';
      const resp = await callEmailOtpApi({ event: 'send_email_otp', email, name, purpose: `Xác nhận thành viên phòng ${state.roomName}` });
      memberSendOtpBtn.disabled = false;
      memberSendOtpBtn.textContent = 'Gửi lại';
      if (resp.ok) {
        memberOtpRow.classList.remove('hidden');
        memberOtpInput.focus();
        showToast(`Đã gửi mã 6 số tới ${email}. Hỏi thành viên đọc mã để xác minh!`, 'success');
      } else {
        showToast(resp.error || 'Không gửi được mã xác minh Gmail.', 'error');
      }
    };
  }

  if (memberConfirmOtpBtn) {
    memberConfirmOtpBtn.onclick = async () => {
      const email = newMemberEmailEl.value.trim().toLowerCase();
      const code = (memberOtpInput.value || '').trim();
      if (!/^\d{6}$/.test(code)) {
        showToast('Vui lòng nhập đủ 6 chữ số OTP.', 'error');
        return;
      }
      memberConfirmOtpBtn.disabled = true;
      memberConfirmOtpBtn.textContent = 'Kiểm tra...';
      const resp = await callEmailOtpApi({ event: 'verify_email_otp', email, code });
      memberConfirmOtpBtn.disabled = false;
      memberConfirmOtpBtn.textContent = 'Xác nhận';
      if (resp.ok && resp.verified) {
        verifiedNewMemberEmail = email;
        memberOtpRow.classList.add('hidden');
        memberOtpInput.value = '';
        updateNewMemberEmailLive();
        showToast('Đã xác minh Gmail thành viên!', 'success');
      } else {
        showToast(resp.error || 'Mã OTP không đúng hoặc đã hết hạn.', 'error');
      }
    };
  }

  document.getElementById('addMemberForm').onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById('newMemberName').value.trim();
    const phoneRaw = document.getElementById('newMemberPhone').value.trim();
    const emailRaw = document.getElementById('newMemberEmail').value.trim();
    if (!name) {
      showToast('Vui lòng nhập tên thành viên.', 'error');
      return;
    }
    let phone = '';
    if (phoneRaw) {
      const phoneCheck = inspectVietnamPhone(phoneRaw, {
        existingPhones: state.members.map(m => m.phone).filter(Boolean),
        duplicateMessage: 'Số điện thoại này đã có trong phòng.'
      });
      updateNewMemberPhoneLive();
      if (!phoneCheck.valid) {
        showToast(phoneCheck.message || 'Số điện thoại không hợp lệ.', 'error');
        newMemberPhoneEl.focus();
        return;
      }
      phone = phoneCheck.normalized;
    }
    let email = '';
    if (emailRaw) {
      const emailCheck = inspectEmailAddress(emailRaw, {
        existingEmails: state.members.map(m => m.email).filter(Boolean),
        duplicateMessage: 'Email này đã có trong phòng.'
      });
      updateNewMemberEmailLive();
      if (!emailCheck.valid) {
        showToast(emailCheck.suggestion ? `${emailCheck.message} Ý bạn là ${emailCheck.suggestion}?` : emailCheck.message, 'error');
        newMemberEmailEl.focus();
        return;
      }
      email = emailCheck.normalized;
    }
    const emailVerified = !!(email && verifiedNewMemberEmail === email);
    state.members.push({ id: generateUid('m'), name, phone, email, emailVerified, busyDays: [], qrImage: '' });
    if (typeof syncScheduleAfterChange === 'function') syncScheduleAfterChange();
    logHistory(`Thêm thành viên mới: ${name}.`);
    if (!saveState()) {
      state.members.pop();
      return;
    }
    verifiedNewMemberEmail = '';
    e.target.reset();
    updateNewMemberPhoneLive();
    updateNewMemberEmailLive();
    renderMembersModal();
    renderAll();
    showToast(`Đã thêm ${name}!`, 'success');
  };

  document.getElementById('addTaskForm').onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById('newTaskName').value.trim();
    const weight = Number(document.getElementById('newTaskWeight').value);
    const daysOfWeek = Array.from(document.querySelectorAll('.new-task-day-chk:checked')).map(c => Number(c.value));
    if (!name) {
      showToast('Vui lòng nhập tên công việc.', 'error');
      return;
    }
    if (!daysOfWeek.length) {
      showToast('Vui lòng chọn ít nhất 1 thứ trong tuần cho công việc này.', 'error');
      return;
    }
    state.tasks.push({ id: generateUid('t'), name, weight, daysOfWeek });
    if (typeof syncScheduleAfterChange === 'function') syncScheduleAfterChange(true);
    if (!saveState()) {
      state.tasks.pop();
      return;
    }
    document.getElementById('newTaskName').value = '';
    renderTasksModal();
    renderAll();
    showToast(`Đã thêm việc "${name}" theo các thứ đã chọn!`, 'success');
  };

  document.getElementById('settingsForm').onsubmit = (e) => {
    e.preventDefault();
    const canManageRoom = (typeof canCurrentUserApproveMembers === 'function')
      ? canCurrentUserApproveMembers()
      : isCurrentUserRoomOwner();
    if (!canManageRoom) {
      showToast('Chỉ Chủ phòng hoặc Phó phòng mới có quyền thay đổi cài đặt phòng.', 'error');
      return;
    }
    const nextRoomName = (document.getElementById('setRoomName').value || '').trim();
    if (!nextRoomName) {
      showToast('Vui lòng nhập tên phòng (không được để trống).', 'error');
      return;
    }
    const budgetRaw = parseMoneyInput(document.getElementById('setBudget').value);
    if (!Number.isFinite(budgetRaw) || budgetRaw < 10000 || budgetRaw > MAX_AMOUNT_VND) {
      showToast(`Ngân sách tháng phải từ 10.000đ đến ${fmtVND(MAX_AMOUNT_VND)}.`, 'error');
      return;
    }
    state.roomName = nextRoomName;
    state.monthlyBudget = budgetRaw;
    const dueEl = document.getElementById('setPaymentDueDay');
    if (dueEl) state.paymentDueDay = Math.max(1, Math.min(28, Number(dueEl.value) || 5));
    const reqAppEl = document.getElementById('setRequireJoinApproval');
    if (reqAppEl && typeof canCurrentUserApproveMembers === 'function' && canCurrentUserApproveMembers()) {
      state.requireJoinApproval = !!reqAppEl.checked;
    }
    if (!saveState()) return;
    closeModal('settingsModal');
    renderAll();
    showToast('Đã lưu cài đặt!', 'success');
  };

  document.getElementById('resetDataBtn').onclick = () => {
    if (!isCurrentUserRoomOwner()) {
      showToast('Chỉ Chủ phòng mới có quyền xóa toàn bộ dữ liệu phòng.', 'error');
      return;
    }
    if (!window.confirm('CẢNH BÁO: Thao tác này sẽ xóa toàn bộ khoản chi, lịch trực, ghi chú, tin chat VÀ xóa các thành viên khác khỏi phòng để tạo lại phòng trống. Bạn có chắc muốn tiếp tục?')) return;
    const oldCode = state.roomCode;
    state = createDefaultState(currentUser);
    state.roomCode = oldCode || state.roomCode;
    if (typeof resetAIChatBox === 'function') resetAIChatBox();
    applyTheme();
    saveState();
    if (typeof flushCloudRoomSync === 'function') flushCloudRoomSync({ forceReplace: true });
    closeModal('settingsModal');
    renderAll();
    setTab('dashboard');
    showToast('Đã đặt lại dữ liệu phòng trống.', 'dark');
  };
}
