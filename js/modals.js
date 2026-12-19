/* ==========================================================================
   modals.js - Quản lý các Modal: Mời QR, Thêm chi, Thành viên (Thêm/Sửa/Xóa), Cài đặt
   ========================================================================== */

let editingMemberId = null;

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
    const myPhone = currentUser ? normalizePhone(currentUser.phone) : '';
    container.innerHTML = state.members.map(m => {
      const isMe = myPhone && normalizePhone(m.phone) === myPhone;
      if (editingMemberId === m.id) {
        return `
          <form data-edit-member-form="${m.id}" class="p-3 rounded-xl bg-brand-50/70 border border-brand-200 space-y-2">
            <p class="text-[11px] font-bold text-brand-800">Chỉnh sửa thông tin thành viên</p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input name="name" required type="text" value="${escapeHtml(m.name)}" placeholder="Họ và tên" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-brand-500" />
              <input name="phone" type="tel" value="${escapeHtml(m.phone || '')}" placeholder="Số điện thoại" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-brand-500" />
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
              <p class="text-[11px] text-slate-500 truncate">${escapeHtml(m.phone || 'Chưa có SĐT')}</p>
              <button data-upload-qr="${m.id}" class="text-[11px] font-semibold text-brand-700 hover:underline mt-0.5">${m.qrImage ? 'Đổi ảnh QR nhận tiền' : '+ Tải ảnh QR nhận tiền'}</button>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button data-edit-member="${m.id}" class="text-[11px] font-semibold text-brand-700 hover:underline">Sửa</button>
            <button data-remove-member="${m.id}" class="text-[11px] font-semibold text-rose-600 hover:underline">Xóa</button>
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
      const oldPhone = normalizePhone(m.phone);
      const newName = form.elements.name.value.trim();
      const newPhone = form.elements.phone.value.trim();
      const newEmail = form.elements.email.value.trim();
      if (!newName) return;

      m.name = newName;
      m.phone = newPhone;
      m.email = newEmail;

      if (currentUser && oldPhone && normalizePhone(currentUser.phone) === oldPhone) {
        currentUser.name = newName;
        if (newPhone) currentUser.phone = newPhone;
        currentUser.email = newEmail;
        saveSession(currentUser);
        const acc = accounts.find(a => normalizePhone(a.phone) === oldPhone);
        if (acc) {
          acc.name = newName;
          if (newPhone) acc.phone = normalizePhone(newPhone);
          acc.email = newEmail;
          saveAccounts(accounts);
        }
      }

      editingMemberId = null;
      logHistory(`Đã cập nhật thông tin thành viên: ${newName}.`);
      saveState();
      renderMembersModal();
      renderAll();
      showToast(`Đã cập nhật tên thành "${newName}"!`, 'success');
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
      const removed = getMember(mid);
      state.members = state.members.filter(x => x.id !== mid);
      state.schedule = buildSmartSchedule(state.members, state.tasks, state.aiOptimized);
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
      ${state.tasks.length > 1 ? `<button data-remove-task="${t.id}" class="text-[11px] font-semibold text-rose-600 hover:underline shrink-0">Xóa</button>` : ''}
    </div>
  `).join('');

  document.querySelectorAll('[data-remove-task]').forEach(btn => {
    btn.onclick = () => {
      state.tasks = state.tasks.filter(t => t.id !== btn.dataset.removeTask);
      state.schedule = buildSmartSchedule(state.members, state.tasks, state.aiOptimized);
      saveState();
      renderTasksModal();
      renderAll();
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
  document.getElementById('openInviteBtnHeader').onclick = openInviteModal;
  document.getElementById('manageTasksBtn').onclick = () => { renderTasksModal(); openModal('tasksModal'); };
  document.getElementById('openSettingsBtn').onclick = openSettingsModal;

  document.getElementById('copyInviteLinkBtn').onclick = () =>
    copyText(document.getElementById('inviteLinkInput').value, 'Đã sao chép link mời tham gia phòng!');

  document.getElementById('joinWithCurrentAccountBtn').onclick = () => {
    joinCurrentUserToRoom(state.roomCode, true);
    closeModal('inviteModal');
  };

  document.getElementById('joinByCodeBtn').onclick = () => {
    const code = document.getElementById('joinCodeInput').value.trim().toUpperCase();
    if (!code) {
      showToast('Vui lòng nhập mã phòng.', 'error');
      return;
    }
    joinCurrentUserToRoom(code, true);
    document.getElementById('joinCodeInput').value = '';
    closeModal('inviteModal');
  };

  document.getElementById('qrFileInput').onchange = (e) => {
    const file = e.target.files?.[0];
    if (!file || !pendingQrMemberId) return;
    const reader = new FileReader();
    reader.onload = () => {
      const m = state.members.find(x => x.id === pendingQrMemberId);
      if (m) {
        m.qrImage = reader.result;
        logHistory(`Đã cập nhật ảnh QR nhận tiền cho ${m.name}.`);
        saveState();
        renderMembersModal();
        renderAll();
        if (window.__reopenPayQr) {
          openPayQrModal(window.__reopenPayQr.expId, window.__reopenPayQr.debtorId);
          window.__reopenPayQr = null;
        }
        showToast(`Đã lưu ảnh QR của ${m.name}!`, 'success');
      }
      e.target.value = '';
    };
    reader.readAsDataURL(file);
  };

  document.getElementById('expenseForm').onsubmit = (e) => {
    e.preventDefault();
    const title = document.getElementById('expTitle').value.trim();
    const amount = Number(document.getElementById('expAmount').value);
    const category = document.getElementById('expCategory').value;
    const date = document.getElementById('expDate').value;
    const payerId = document.getElementById('expPayer').value;
    const participants = Array.from(document.querySelectorAll('.exp-part-chk:checked')).map(c => c.value);
    if (!participants.length) {
      showToast('Vui lòng chọn ít nhất 1 người chia tiền.', 'error');
      return;
    }
    const paidMap = {};
    participants.forEach(pid => { paidMap[pid] = pid === payerId; });
    state.expenses.unshift({ id: 'e_' + Date.now(), title, amount, category, date, payerId, participants, paidMap });
    logHistory(`Thêm khoản chi "${title}" (${fmtVND(amount)}), ${getMember(payerId).name} ứng trước.`);
    saveState();
    e.target.reset();
    closeModal('expenseModal');
    renderAll();
    showToast('Đã lưu khoản chi mới!', 'success');
    if (typeof triggerPop === 'function') triggerPop(document.getElementById('kpiCards'));
  };

  document.getElementById('addMemberForm').onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById('newMemberName').value.trim();
    const phone = document.getElementById('newMemberPhone').value.trim();
    const email = document.getElementById('newMemberEmail').value.trim();
    if (!name) return;
    state.members.push({ id: 'm_' + Date.now(), name, phone, email, busyDays: [], qrImage: '' });
    state.schedule = buildSmartSchedule(state.members, state.tasks, state.aiOptimized);
    logHistory(`Thêm thành viên mới: ${name}.`);
    saveState();
    e.target.reset();
    renderMembersModal();
    renderAll();
    showToast(`Đã thêm ${name}!`, 'success');
  };

  document.getElementById('addTaskForm').onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById('newTaskName').value.trim();
    const weight = Number(document.getElementById('newTaskWeight').value);
    if (!name) return;
    state.tasks.push({ id: 't_' + Date.now(), name, weight });
    state.schedule = buildSmartSchedule(state.members, state.tasks, state.aiOptimized);
    saveState();
    e.target.reset();
    renderTasksModal();
    renderAll();
  };

  document.getElementById('settingsForm').onsubmit = (e) => {
    e.preventDefault();
    state.roomName = document.getElementById('setRoomName').value.trim() || state.roomName;
    state.monthlyBudget = Math.max(100000, Number(document.getElementById('setBudget').value) || 1500000);
    const dueEl = document.getElementById('setPaymentDueDay');
    if (dueEl) state.paymentDueDay = Math.max(1, Math.min(28, Number(dueEl.value) || 5));
    saveState();
    closeModal('settingsModal');
    renderAll();
    showToast('Đã lưu cài đặt!', 'success');
  };

  document.getElementById('resetDataBtn').onclick = () => {
    if (!window.confirm('Bạn có chắc muốn xóa toàn bộ dữ liệu phòng hiện tại và tạo lại phòng trống?')) return;
    state = createDefaultState(currentUser);
    applyTheme();
    saveState();
    closeModal('settingsModal');
    renderAll();
    setTab('dashboard');
    showToast('Đã đặt lại dữ liệu phòng trống.', 'dark');
  };
}
