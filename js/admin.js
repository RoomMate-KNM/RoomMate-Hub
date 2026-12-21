/* ==========================================================================
   admin.js - Trang Quản lý Admin (Thống kê lượt đăng nhập & lượt đánh giá)
   ========================================================================== */

function collectAllRoomFeedbacks() {
  const rooms = typeof loadRoomsMap === 'function' ? loadRoomsMap() : {};
  const list = [];
  const seenIds = new Set();

  // Gom phản hồi từ tất cả phòng trên thiết bị (ưu tiên phòng hiện tại trước)
  const addItems = (roomCode, roomName, arr) => {
    (Array.isArray(arr) ? arr : []).forEach(fb => {
      if (!fb || typeof fb !== 'object') return;
      const uid = fb.id || `${roomCode}_${fb.createdAt}_${fb.content}`;
      if (seenIds.has(uid)) return;
      seenIds.add(uid);
      list.push({
        ...fb,
        _roomCode: roomCode || '',
        _roomName: roomName || 'Phòng'
      });
    });
  };

  if (state) addItems(state.roomCode, state.roomName, state.feedbacks);
  Object.entries(rooms).forEach(([code, r]) => {
    if (r && Array.isArray(r.feedbacks)) {
      addItems(code, r.roomName, r.feedbacks);
    }
  });

  return list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

function formatAdminTime(isoStr) {
  if (!isoStr) return '--';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} • ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function renderAdminDashboard() {
  const kpiWrap = document.getElementById('adminKpiCards');
  const loginListEl = document.getElementById('adminLoginLogsList');
  const fbListEl = document.getElementById('adminFeedbacksList');
  if (!kpiWrap || !loginListEl || !fbListEl) return;

  const logs = typeof loadAdminLoginLogs === 'function' ? loadAdminLoginLogs() : [];
  const allAccounts = typeof loadAccounts === 'function' ? loadAccounts() : (accounts || []);
  const allFeedbacks = collectAllRoomFeedbacks();

  const ratedFeedbacks = allFeedbacks.filter(f => Number(f.rating) > 0);
  const avgRating = ratedFeedbacks.length
    ? (ratedFeedbacks.reduce((s, f) => s + Number(f.rating || 0), 0) / ratedFeedbacks.length).toFixed(1)
    : '--';
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayLogins = logs.filter(l => String(l.timestamp || '').startsWith(todayStr)).length;

  kpiWrap.innerHTML = `
    <div class="card p-4">
      <div class="flex items-start justify-between gap-2">
        <div>
          <p class="text-[11px] font-semibold text-slate-500">Tổng lượt đăng nhập</p>
          <p class="text-xl font-extrabold text-slate-900 mt-1 num-tabular">${logs.length}</p>
        </div>
        <div class="w-9 h-9 rounded-xl bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
          <i data-lucide="log-in" class="w-4 h-4"></i>
        </div>
      </div>
      <p class="text-[11px] text-slate-500 mt-2">Hôm nay: <strong class="text-brand-700 num-tabular">${todayLogins}</strong> lượt</p>
    </div>

    <div class="card p-4">
      <div class="flex items-start justify-between gap-2">
        <div>
          <p class="text-[11px] font-semibold text-slate-500">Tài khoản đăng ký</p>
          <p class="text-xl font-extrabold text-slate-900 mt-1 num-tabular">${allAccounts.length}</p>
        </div>
        <div class="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
          <i data-lucide="users" class="w-4 h-4"></i>
        </div>
      </div>
      <p class="text-[11px] text-slate-500 mt-2">Phòng hiện tại: <strong>${escapeHtml(state ? state.roomCode : '--')}</strong></p>
    </div>

    <div class="card p-4">
      <div class="flex items-start justify-between gap-2">
        <div>
          <p class="text-[11px] font-semibold text-slate-500">Tổng lượt đánh giá</p>
          <p class="text-xl font-extrabold text-slate-900 mt-1 num-tabular">${allFeedbacks.length}</p>
        </div>
        <div class="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
          <i data-lucide="message-square-heart" class="w-4 h-4"></i>
        </div>
      </div>
      <p class="text-[11px] text-slate-500 mt-2">Đã xử lý: <strong class="text-emerald-700 num-tabular">${allFeedbacks.filter(f => f.adminHandled).length}/${allFeedbacks.length}</strong></p>
    </div>

    <div class="card p-4">
      <div class="flex items-start justify-between gap-2">
        <div>
          <p class="text-[11px] font-semibold text-slate-500">Điểm đánh giá TB</p>
          <p class="text-xl font-extrabold text-amber-600 mt-1 num-tabular">${avgRating === '--' ? '--' : `${avgRating} / 5 ★`}</p>
        </div>
        <div class="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
          <i data-lucide="star" class="w-4 h-4"></i>
        </div>
      </div>
      <p class="text-[11px] text-slate-500 mt-2">${ratedFeedbacks.length} lượt chấm sao</p>
    </div>
  `;

  // 1. Render Login Logs with search & action filter
  const searchVal = (document.getElementById('adminLoginSearch')?.value || '').trim().toLowerCase();
  const actionVal = document.getElementById('adminLoginActionFilter')?.value || 'all';
  const filteredLogs = logs.filter(l => {
    if (actionVal !== 'all' && l.action !== actionVal) return false;
    if (searchVal) {
      const hay = `${l.userName || ''} ${l.phone || ''} ${l.roomCode || ''}`.toLowerCase();
      if (!hay.includes(searchVal)) return false;
    }
    return true;
  });

  if (!filteredLogs.length) {
    loginListEl.innerHTML = `<p class="p-6 text-center text-xs text-slate-500">Chưa có lượt đăng nhập nào phù hợp bộ lọc.</p>`;
  } else {
    loginListEl.innerHTML = filteredLogs.slice(0, 80).map(l => `
      <div class="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 last:border-b-0">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-xs font-bold text-slate-900">${escapeHtml(l.userName)}</span>
            <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full ${l.action === 'Đăng ký' ? 'bg-emerald-50 text-emerald-700' : 'bg-brand-50 text-brand-700'}">${escapeHtml(l.action || 'Đăng nhập')}</span>
            <span class="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">${escapeHtml(l.device || 'Desktop')}</span>
          </div>
          <p class="text-[11px] text-slate-500 mt-0.5 num-tabular">${escapeHtml(l.phone || 'Chưa có SĐT')}${l.roomCode ? ` • Phòng ${escapeHtml(l.roomCode)}` : ''}</p>
        </div>
        <span class="text-[11px] text-slate-500 shrink-0 num-tabular">${formatAdminTime(l.timestamp)}</span>
      </div>
    `).join('');
  }

  // 2. Render Feedback / Ratings Management
  const fbTypeVal = document.getElementById('adminFbTypeFilter')?.value || 'all';
  const filteredFbs = allFeedbacks.filter(f => {
    if (fbTypeVal === 'all') return true;
    const cat = String(f.type || f.category || '').toLowerCase();
    if (fbTypeVal === 'review') return cat.includes('nhận xét') || cat === 'review';
    if (fbTypeVal === 'bug') return cat.includes('lỗi') || cat === 'bug';
    if (fbTypeVal === 'feature') return cat.includes('đề xuất') || cat === 'feature';
    return true;
  });

  if (!filteredFbs.length) {
    fbListEl.innerHTML = `<p class="p-6 text-center text-xs text-slate-500">Chưa có lượt đánh giá / phản hồi nào.</p>`;
  } else {
    fbListEl.innerHTML = filteredFbs.map(fb => {
      const stars = Number(fb.rating) > 0 ? '★'.repeat(Math.min(5, Math.round(Number(fb.rating)))) : '';
      const sender = fb.author || fb.senderName || fb.name || 'Ẩn danh';
      const title = fb.feature || fb.title || fb.subject || fb.category || 'Đánh giá';
      const msg = fb.message || fb.content || '';
      const handled = !!fb.adminHandled;
      return `
        <div class="p-4 border-b border-slate-100 last:border-b-0 space-y-2">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-xs font-bold text-slate-900">${escapeHtml(sender)}</span>
                ${stars ? `<span class="text-xs font-bold text-amber-500">${stars}</span>` : ''}
                <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${escapeHtml(fb.category || fb.type || 'Góp ý')}</span>
                <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full ${handled ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}">${handled ? 'Đã xử lý' : 'Mới'}</span>
              </div>
              <p class="text-xs font-semibold text-slate-800 mt-1">${escapeHtml(title)}</p>
              ${msg ? `<p class="text-xs text-slate-600 mt-0.5 whitespace-pre-wrap break-words">${escapeHtml(msg)}</p>` : ''}
              <p class="text-[10px] text-slate-400 mt-1">${formatAdminTime(fb.createdAt)} • Phòng ${escapeHtml(fb._roomCode || '--')}</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" data-admin-toggle-fb="${escapeHtml(fb._roomCode)}|${escapeHtml(fb.id || '')}" class="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50">
                ${handled ? 'Mở lại' : 'Đã xử lý'}
              </button>
              <button type="button" data-admin-del-fb="${escapeHtml(fb._roomCode)}|${escapeHtml(fb.id || '')}" class="min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold text-rose-600 hover:bg-rose-50">
                Xóa
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    fbListEl.querySelectorAll('[data-admin-toggle-fb]').forEach(btn => {
      btn.onclick = () => {
        const [rCode, fbId] = btn.dataset.adminToggleFb.split('|');
        const rooms = loadRoomsMap();
        const targetRoom = (state && state.roomCode === rCode) ? state : rooms[rCode];
        if (!targetRoom || !Array.isArray(targetRoom.feedbacks)) return;
        const item = targetRoom.feedbacks.find(x => x.id === fbId);
        if (!item) return;
        item.adminHandled = !item.adminHandled;
        if (state && state.roomCode === rCode) saveState();
        else saveRoomsMap(rooms);
        renderAdminDashboard();
        showToast(item.adminHandled ? 'Đã đánh dấu phản hồi là Đã xử lý.' : 'Đã mở lại phản hồi.', 'success');
      };
    });

    fbListEl.querySelectorAll('[data-admin-del-fb]').forEach(btn => {
      btn.onclick = () => {
        const [rCode, fbId] = btn.dataset.adminDelFb.split('|');
        if (!window.confirm('Bạn có chắc muốn xóa lượt đánh giá / phản hồi này?')) return;
        const rooms = loadRoomsMap();
        const targetRoom = (state && state.roomCode === rCode) ? state : rooms[rCode];
        if (!targetRoom || !Array.isArray(targetRoom.feedbacks)) return;
        targetRoom.feedbacks = targetRoom.feedbacks.filter(x => x.id !== fbId);
        if (state && state.roomCode === rCode) saveState();
        else saveRoomsMap(rooms);
        renderAdminDashboard();
        if (typeof renderFeedback === 'function') renderFeedback();
        showToast('Đã xóa lượt đánh giá.', 'dark');
      };
    });
  }

  if (window.lucide) lucide.createIcons();
}

function initAdminEvents() {
  const searchInp = document.getElementById('adminLoginSearch');
  const actionSel = document.getElementById('adminLoginActionFilter');
  const fbTypeSel = document.getElementById('adminFbTypeFilter');
  const exportBtn = document.getElementById('adminExportLoginsBtn');
  const clearBtn = document.getElementById('adminClearLoginsBtn');

  if (searchInp) searchInp.oninput = renderAdminDashboard;
  if (actionSel) actionSel.onchange = renderAdminDashboard;
  if (fbTypeSel) fbTypeSel.onchange = renderAdminDashboard;

  if (exportBtn) {
    exportBtn.onclick = () => {
      const logs = loadAdminLoginLogs();
      if (!logs.length) {
        showToast('Chưa có nhật ký đăng nhập để xuất.', 'error');
        return;
      }
      const csvRows = [
        ['Thoi gian', 'Ten nguoi dung', 'SDT', 'Phong', 'Hanh dong', 'Thiet bi'],
        ...logs.map(l => [l.timestamp, l.userName, l.phone, l.roomCode, l.action, l.device])
      ];
      const csv = '\uFEFF' + csvRows.map(r => r.map(v => `"${String(v || '').replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `roommate-hub-logins-${isoDate(0)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Đã xuất file CSV nhật ký đăng nhập!', 'success');
    };
  }

  if (clearBtn) {
    clearBtn.onclick = () => {
      if (!window.confirm('Xóa toàn bộ lịch sử lượt đăng nhập trên thiết bị này?')) return;
      saveAdminLoginLogs([]);
      renderAdminDashboard();
      showToast('Đã xóa nhật ký đăng nhập.', 'dark');
    };
  }
}
