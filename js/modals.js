/* ==========================================================================
   modals.js - Quản lý các Modal: Mời QR, Thêm chi, Thành viên (Thêm/Sửa/Xóa), Cài đặt
   ========================================================================== */

let editingMemberId = null;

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
}

function updateSplitPreview() {
  const amt = Number(document.getElementById('expAmount').value) || 0;
  const count = document.querySelectorAll('.exp-part-chk:checked').length || 0;
  document.getElementById('expSplitPreview').textContent = (amt > 0 && count > 0)
    ? `Chia đều cho ${count} bạn: ${fmtVND(amt / count)} / người.`
    : 'Chọn ít nhất 1 người để chia đều.';
}

function openExpenseModal() {
  if (!state.members.length) {
    showToast('Hãy thêm ít nhất 1 thành viên trước khi ghi khoản chi.', 'error');
    renderMembersModal();
    openModal('membersModal');
    return;
  }
  document.getElementById('expDate').value = isoDate(0);
  document.getElementById('expPayer').innerHTML = state.members
    .map(m => `<option value="${m.id}">${escapeHtml(m.name)}</option>`)
    .join('');
  document.getElementById('expParticipants').innerHTML = state.members.map(m => `
    <label class="flex items-center gap-2 px-2.5 py-2 rounded-xl border border-slate-200 text-xs cursor-pointer hover:bg-slate-50">
      <input type="checkbox" class="exp-part-chk accent-emerald-600" value="${m.id}" checked />
      <span class="truncate">${escapeHtml(m.name)}</span>
    </label>
  `).join('');
  updateSplitPreview();
  document.querySelectorAll('.exp-part-chk').forEach(c => { c.onchange = updateSplitPreview; });
  document.getElementById('expAmount').oninput = updateSplitPreview;
  openModal('expenseModal');
}

function renderMembersModal() {
  const container = document.getElementById('membersListModal');
  if (!state.members.length) {
    container.innerHTML = `<p class="text-xs text-slate-500 text-center py-4 bg-slate-50 rounded-xl border border-slate-100">Chưa có thành viên nào. Hãy thêm bạn cùng phòng bên dưới hoặc mời qua link/QR.</p>`;
  } else {
    container.innerHTML = state.members.map(m => {
      const isMe = isMemberCurrentUser(m);
      if (editingMemberId === m.id) {
        return `
          <form data-edit-member-form="${m.id}" novalidate class="p-3 rounded-xl bg-brand-50/70 border border-brand-200 space-y-2">
            <p class="text-[11px] font-bold text-brand-800">Chỉnh sửa thông tin thành viên</p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input name="name" required type="text" value="${escapeHtml(m.name)}" placeholder="Họ và tên" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-brand-500" />
              <input name="phone" type="tel" ${isMe ? 'required' : ''} value="${escapeHtml(m.phone || '')}" placeholder="${isMe ? 'Số điện thoại (bắt buộc)' : 'Số điện thoại'}" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-brand-500" />
            </div>
            <input name="email" type="email" value="${escapeHtml(m.email || '')}" placeholder="Email (tùy chọn)" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-brand-500" />
            <div class="flex justify-end gap-2 pt-1">
              <button type="button" data-cancel-edit-member class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-semibold hover:bg-slate-50">Hủy</button>
              <button type="submit" class="btn-primary px-3.5 py-1.5 rounded-lg text-xs font-semibold">Lưu thay đổi</button>
            </div>
          </form>
        `;
      }
      return `
        <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-12 h-12 rounded-xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
              ${m.qrImage
                ? `<img src="${m.qrImage}" alt="QR" class="w-full h-full object-cover" />`
                : `<span class="avatar-badge w-9 h-9 text-xs">${escapeHtml(getInitials(m.name))}</span>`}
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <p class="text-xs font-bold text-slate-900 truncate">${escapeHtml(m.name)}</p>
                ${isMe ? '<span class="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-50 text-brand-700 shrink-0">Bạn</span>' : ''}
              </div>
              <p class="text-[11px] text-slate-500 truncate">${escapeHtml(m.phone || 'Chưa có SĐT')}${m.email ? ` • ${escapeHtml(m.email)}` : ''}</p>
              <button data-upload-qr="${m.id}" class="text-[11px] font-semibold text-brand-700 hover:underline mt-0.5 py-0.5">${m.qrImage ? 'Đổi ảnh QR nhận tiền' : '+ Tải ảnh QR nhận tiền'}</button>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button data-edit-member="${m.id}" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-brand-700 hover:bg-brand-50 transition">Sửa</button>
            ${!isMe && state.members.length > 1
              ? `<button data-remove-member="${m.id}" class="rmh-touch-danger px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 transition">Xóa</button>`
              : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  container.querySelectorAll('[data-edit-member]').forEach(btn => {
    btn.onclick = () => {
      editingMemberId = btn.dataset.editMember;
      renderMembersModal();
    };
  });

  container.querySelectorAll('[data-cancel-edit-member]').forEach(btn => {
    btn.onclick = () => {
      editingMemberId = null;
      renderMembersModal();
    };
  });

  container.querySelectorAll('[data-edit-member-form]').forEach(form => {
    form.onsubmit = (e) => {
      e.preventDefault();
      const mid = form.dataset.editMemberForm;
      const m = state.members.find(x => x.id === mid);
      if (!m) return;
      const isMe = isMemberCurrentUser(m);
      const oldPhone = normalizePhone(m.phone);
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
      if (newPhoneRaw && typeof isValidVietnamPhone === 'function' && !isValidVietnamPhone(newPhoneRaw)) {
        showToast('Số điện thoại không hợp lệ (chỉ gồm 9–11 chữ số, không chứa chữ cái).', 'error');
        return;
      }
      if (newEmail && typeof isValidEmail === 'function' && !isValidEmail(newEmail)) {
        showToast('Địa chỉ Email không đúng định dạng.', 'error');
        return;
      }

      const newPhone = newPhoneRaw ? normalizePhone(newPhoneRaw) : '';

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
        currentUser.email = newEmail;
        saveSession(currentUser);
        const acc = accounts.find(a => (currentUser.id && a.id === currentUser.id) || normalizePhone(a.phone) === oldPhone);
        if (acc) {
          acc.name = newName;
          acc.phone = newPhone;
          acc.email = newEmail;
          saveAccounts(accounts);
        }
      }

      m.name = newName;
      m.phone = newPhone;
      m.email = newEmail;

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

      state.members = state.members.filter(x => x.id !== mid);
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
  document.getElementById('tasksListModal').innerHTML = state.tasks.map(t => `
    <div class="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-100">
      <div class="min-w-0">
        <p class="text-xs font-bold text-slate-900 truncate">${escapeHtml(t.name)}</p>
        <p class="text-[11px] text-slate-500">Độ nặng: ${t.weight >= 3 ? 'Nặng' : t.weight === 2 ? 'Trung bình' : 'Nhẹ'}</p>
      </div>
      ${state.tasks.length > 1 ? `<button data-remove-task="${t.id}" class="rmh-touch-danger px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 shrink-0 transition">Xóa</button>` : ''}
    </div>
  `).join('');

  document.querySelectorAll('[data-remove-task]').forEach(btn => {
    btn.onclick = () => {
      const task = state.tasks.find(t => t.id === btn.dataset.removeTask);
      if (!task) return;
      if (!window.confirm(`Xóa công việc trực nhật "${task.name}"? (Các ngày đã hoàn thành vẫn được giữ nguyên)`)) return;
      state.tasks = state.tasks.filter(t => t.id !== btn.dataset.removeTask);
      if (typeof syncScheduleAfterChange === 'function') syncScheduleAfterChange();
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
  syncThemeControls();
  openModal('settingsModal');
}

function initModalEvents() {
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.onclick = () => {
      editingMemberId = null;
      closeModal(btn.dataset.close);
    };
  });
  document.querySelectorAll('.modal-backdrop').forEach(bd => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) {
        editingMemberId = null;
        closeModal(bd.id);
      }
    });
  });

  document.getElementById('quickAddExpenseBtn').onclick = openExpenseModal;
  document.getElementById('addExpenseBtnTab').onclick = openExpenseModal;
  document.getElementById('openMembersBtnDesktop').onclick = () => { editingMemberId = null; renderMembersModal(); openModal('membersModal'); };
  document.getElementById('openMembersBtnMobile').onclick = () => { editingMemberId = null; renderMembersModal(); openModal('membersModal'); };
  document.getElementById('openInviteBtnDesktop').onclick = openInviteModal;
  const inviteHeaderBtn = document.getElementById('openInviteBtnHeader');
  if (inviteHeaderBtn) inviteHeaderBtn.onclick = openInviteModal;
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
    if (!m) {
      e.target.value = '';
      return;
    }
    try {
      const compressed = typeof compressImageFile === 'function'
        ? await compressImageFile(file, { maxDim: 520, maxOutputKB: 150, maxInputMB: 12 })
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
      renderMembersModal();
      renderAll();
      if (window.__reopenPayQr) {
        openPayQrModal(window.__reopenPayQr.expId, window.__reopenPayQr.debtorId);
        window.__reopenPayQr = null;
      }
      showToast(`Đã tối ưu & lưu ảnh QR của ${m.name}!`, 'success');
    } catch (err) {
      showToast(err && err.message ? err.message : 'Không thể đọc ảnh QR. Hãy chọn ảnh nhỏ hơn.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  document.getElementById('expenseForm').onsubmit = (e) => {
    e.preventDefault();
    const title = document.getElementById('expTitle').value.trim();
    const amount = Math.round(Number(document.getElementById('expAmount').value));
    const category = document.getElementById('expCategory').value;
    const date = document.getElementById('expDate').value || isoDate(0);
    const payerId = document.getElementById('expPayer').value;
    const participants = Array.from(document.querySelectorAll('.exp-part-chk:checked')).map(c => c.value);

    if (!title) {
      showToast('Vui lòng nhập tên khoản chi.', 'error');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('Số tiền phải lớn hơn 0đ.', 'error');
      return;
    }
    if (!participants.length) {
      showToast('Vui lòng chọn ít nhất 1 người chia tiền.', 'error');
      return;
    }
    const paidMap = {};
    participants.forEach(pid => { paidMap[pid] = pid === payerId; });
    const newExp = { id: 'e_' + Date.now(), title, amount, category, date, payerId, participants, paidMap };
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

  document.getElementById('addMemberForm').onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById('newMemberName').value.trim();
    const phoneRaw = document.getElementById('newMemberPhone').value.trim();
    const email = document.getElementById('newMemberEmail').value.trim();
    if (!name) {
      showToast('Vui lòng nhập tên thành viên.', 'error');
      return;
    }
    if (phoneRaw && typeof isValidVietnamPhone === 'function' && !isValidVietnamPhone(phoneRaw)) {
      showToast('Số điện thoại không hợp lệ (chỉ gồm 9–11 chữ số, không chứa chữ cái).', 'error');
      return;
    }
    if (email && typeof isValidEmail === 'function' && !isValidEmail(email)) {
      showToast('Địa chỉ Email không đúng định dạng.', 'error');
      return;
    }
    const phone = phoneRaw ? normalizePhone(phoneRaw) : '';
    state.members.push({ id: 'm_' + Date.now(), name, phone, email, busyDays: [], qrImage: '' });
    if (typeof syncScheduleAfterChange === 'function') syncScheduleAfterChange();
    logHistory(`Thêm thành viên mới: ${name}.`);
    if (!saveState()) {
      state.members.pop();
      return;
    }
    e.target.reset();
    renderMembersModal();
    renderAll();
    showToast(`Đã thêm ${name}!`, 'success');
  };

  document.getElementById('addTaskForm').onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById('newTaskName').value.trim();
    const weight = Number(document.getElementById('newTaskWeight').value);
    if (!name) {
      showToast('Vui lòng nhập tên công việc.', 'error');
      return;
    }
    state.tasks.push({ id: 't_' + Date.now(), name, weight });
    if (typeof syncScheduleAfterChange === 'function') syncScheduleAfterChange();
    if (!saveState()) {
      state.tasks.pop();
      return;
    }
    e.target.reset();
    renderTasksModal();
    renderAll();
    showToast(`Đã thêm việc "${name}" (giữ nguyên tiến độ lịch trực)!`, 'success');
  };

  document.getElementById('settingsForm').onsubmit = (e) => {
    e.preventDefault();
    const budgetRaw = Math.round(Number(document.getElementById('setBudget').value));
    if (!Number.isFinite(budgetRaw) || budgetRaw < 10000) {
      showToast('Ngân sách tháng tối thiểu là 10.000đ.', 'error');
      return;
    }
    state.roomName = document.getElementById('setRoomName').value.trim() || state.roomName;
    state.monthlyBudget = budgetRaw;
    const dueEl = document.getElementById('setPaymentDueDay');
    if (dueEl) state.paymentDueDay = Math.max(1, Math.min(28, Number(dueEl.value) || 5));
    if (!saveState()) return;
    closeModal('settingsModal');
    renderAll();
    showToast('Đã lưu cài đặt!', 'success');
  };

  document.getElementById('resetDataBtn').onclick = () => {
    if (!window.confirm('Bạn có chắc muốn xóa toàn bộ dữ liệu phòng hiện tại và tạo lại phòng trống?')) return;
    const oldCode = state.roomCode;
    state = createDefaultState(currentUser);
    state.roomCode = oldCode || state.roomCode;
    applyTheme();
    saveState();
    closeModal('settingsModal');
    renderAll();
    setTab('dashboard');
    showToast('Đã đặt lại dữ liệu phòng trống.', 'dark');
  };
}
