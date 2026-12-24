/* ==========================================================================
   admin.js - Trang Quản lý Admin (Phân quyền truy cập, Thống kê lượt đăng nhập & đánh giá)
   ========================================================================== */

const ADMIN_ACCESS_KEY = 'rmh_admin_access_v1';

function getConfigAdminWhitelists() {
  const phones = (typeof ADMIN_WHITELIST_PHONES !== 'undefined' && Array.isArray(ADMIN_WHITELIST_PHONES))
    ? ADMIN_WHITELIST_PHONES.map(p => normalizePhone(p)).filter(Boolean)
    : [];
  const emails = (typeof ADMIN_WHITELIST_EMAILS !== 'undefined' && Array.isArray(ADMIN_WHITELIST_EMAILS))
    ? ADMIN_WHITELIST_EMAILS.map(e => String(e || '').trim().toLowerCase()).filter(Boolean)
    : [];
  return { phones, emails };
}

function loadAdminAccessConfig() {
  try {
    const raw = localStorage.getItem(ADMIN_ACCESS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        superAdminId: parsed.superAdminId || '',
        superAdminPhone: normalizePhone(parsed.superAdminPhone || ''),
        superAdminEmail: String(parsed.superAdminEmail || '').trim().toLowerCase(),
        allowedPhones: Array.isArray(parsed.allowedPhones) ? Array.from(new Set(parsed.allowedPhones.map(p => normalizePhone(p)).filter(Boolean))) : [],
        allowedEmails: Array.isArray(parsed.allowedEmails) ? Array.from(new Set(parsed.allowedEmails.map(e => String(e || '').trim().toLowerCase()).filter(Boolean))) : []
      };
    }
  } catch (e) {}
  return { superAdminId: '', superAdminPhone: '', superAdminEmail: '', allowedPhones: [], allowedEmails: [] };
}

function saveAdminAccessConfig(cfg) {
  try {
    localStorage.setItem(ADMIN_ACCESS_KEY, JSON.stringify({
      superAdminId: cfg.superAdminId || '',
      superAdminPhone: normalizePhone(cfg.superAdminPhone || ''),
      superAdminEmail: String(cfg.superAdminEmail || '').trim().toLowerCase(),
      allowedPhones: Array.from(new Set((cfg.allowedPhones || []).map(p => normalizePhone(p)).filter(Boolean))),
      allowedEmails: Array.from(new Set((cfg.allowedEmails || []).map(e => String(e || '').trim().toLowerCase()).filter(Boolean)))
    }));
  } catch (e) {}
}

function ensureAdminAccessInitialized(user) {
  const cfg = loadAdminAccessConfig();
  const wl = getConfigAdminWhitelists();
  if (wl.phones.length || wl.emails.length) {
    return cfg;
  }
  if (!cfg.superAdminPhone && !cfg.superAdminEmail) {
    const allAccs = typeof loadAccounts === 'function' ? loadAccounts() : (accounts || []);
    const seed = allAccs[0] || user;
    if (seed && (seed.phone || seed.email)) {
      cfg.superAdminId = seed.id || '';
      cfg.superAdminPhone = normalizePhone(seed.phone || '');
      cfg.superAdminEmail = String(seed.email || '').trim().toLowerCase();
      saveAdminAccessConfig(cfg);
    }
  }
  return cfg;
}

function isUserSuperAdmin(user) {
  if (!user) return false;
  const phone = normalizePhone(user.phone || '');
  const email = String(user.email || '').trim().toLowerCase();
  const wl = getConfigAdminWhitelists();
  if (wl.phones.length || wl.emails.length) {
    return !!(
      (phone && wl.phones.includes(phone)) ||
      (email && wl.emails.includes(email))
    );
  }
  const cfg = ensureAdminAccessInitialized(user);
  if (cfg.superAdminId && user.id && cfg.superAdminId === user.id) return true;
  if (cfg.superAdminPhone && phone && cfg.superAdminPhone === phone) return true;
  if (cfg.superAdminEmail && email && cfg.superAdminEmail === email) return true;
  return false;
}

function canUserAccessAdmin(user) {
  if (!user) return false;
  if (isUserSuperAdmin(user)) return true;
  const cfg = ensureAdminAccessInitialized(user);
  const phone = normalizePhone(user.phone || '');
  const email = String(user.email || '').trim().toLowerCase();
  if (phone && cfg.allowedPhones.includes(phone)) return true;
  if (email && cfg.allowedEmails.includes(email)) return true;
  return false;
}

function isCurrentUserSuperAdmin() {
  return isUserSuperAdmin(currentUser);
}

function canCurrentUserAccessAdmin() {
  return canUserAccessAdmin(currentUser);
}

function updateAdminNavVisibility() {
  const allowed = canCurrentUserAccessAdmin();
  document.querySelectorAll('[data-tab="admin"]').forEach(btn => {
    btn.classList.toggle('hidden', !allowed);
    btn.setAttribute('aria-hidden', allowed ? 'false' : 'true');
  });
  const panel = document.getElementById('tab-admin');
  if (panel && !allowed && panel.classList.contains('active')) {
    panel.classList.remove('active');
    if (typeof setTab === 'function') setTab('dashboard');
  }
}

function grantAdminAccessByIdentifier(rawIdentifier) {
  if (!canCurrentUserAccessAdmin()) {
    showToast('Bạn không có quyền quản trị để thực hiện thao tác này.', 'error');
    return false;
  }
  const val = String(rawIdentifier || '').trim();
  if (!val) {
    showToast('Vui lòng nhập SĐT hoặc Email của tài khoản cần cấp quyền.', 'error');
    return false;
  }
  const cfg = ensureAdminAccessInitialized(currentUser);
  if (val.includes('@')) {
    const email = val.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      showToast('Địa chỉ Email không hợp lệ.', 'error');
      return false;
    }
    if (!cfg.allowedEmails.includes(email)) cfg.allowedEmails.push(email);
    saveAdminAccessConfig(cfg);
    showToast(`Đã cấp quyền truy cập trang Admin cho ${email}!`, 'success');
    return true;
  }
  const phone = normalizePhone(val);
  if (!phone || phone.length < 9) {
    showToast('Số điện thoại không hợp lệ (VD: 0912345678).', 'error');
    return false;
  }
  if (!cfg.allowedPhones.includes(phone)) cfg.allowedPhones.push(phone);
  saveAdminAccessConfig(cfg);
  showToast(`Đã cấp quyền truy cập trang Admin cho SĐT ${phone}!`, 'success');
  return true;
}

function revokeAdminAccess(type, value) {
  if (!canCurrentUserAccessAdmin()) return;
  const cfg = ensureAdminAccessInitialized(currentUser);
  if (type === 'phone') {
    const p = normalizePhone(value);
    if (p && p === cfg.superAdminPhone) {
      showToast('Không thể thu hồi quyền của Quản trị viên gốc.', 'error');
      return;
    }
    cfg.allowedPhones = cfg.allowedPhones.filter(x => x !== p);
  } else if (type === 'email') {
    const em = String(value || '').trim().toLowerCase();
    if (em && em === cfg.superAdminEmail) {
      showToast('Không thể thu hồi quyền của Quản trị viên gốc.', 'error');
      return;
    }
    cfg.allowedEmails = cfg.allowedEmails.filter(x => x !== em);
  }
  saveAdminAccessConfig(cfg);
  updateAdminNavVisibility();
  renderAdminDashboard();
  showToast(`Đã thu hồi quyền Admin của ${value}.`, 'dark');
}

function renderAdminAccessManager() {
  const allowedEl = document.getElementById('adminAllowedList');
  const quickEl = document.getElementById('adminQuickGrantList');
  const selfBadge = document.getElementById('adminRoleSelfBadge');
  if (!allowedEl || !quickEl) return;

  const cfg = ensureAdminAccessInitialized(currentUser);
  const wl = getConfigAdminWhitelists();
  const allAccs = typeof loadAccounts === 'function' ? loadAccounts() : (accounts || []);

  if (selfBadge) {
    selfBadge.textContent = isCurrentUserSuperAdmin() ? 'Quản trị viên gốc' : 'Quản trị viên được cấp phép';
  }

  const findAccountBy = (phone, email) => allAccs.find(a =>
    (phone && normalizePhone(a.phone) === phone) ||
    (email && String(a.email || '').trim().toLowerCase() === email)
  );

  const allowedRows = [];
  if (wl.phones.length || wl.emails.length) {
    wl.phones.forEach(p => {
      const acc = findAccountBy(p, '');
      allowedRows.push({ label: acc ? `${acc.name} (${p})` : p, tag: 'Gốc (config.js)', removable: false });
    });
    wl.emails.forEach(em => {
      const acc = findAccountBy('', em);
      allowedRows.push({ label: acc ? `${acc.name} (${em})` : em, tag: 'Gốc (config.js)', removable: false });
    });
  } else if (cfg.superAdminPhone || cfg.superAdminEmail) {
    const acc = findAccountBy(cfg.superAdminPhone, cfg.superAdminEmail);
    const idTxt = cfg.superAdminPhone || cfg.superAdminEmail;
    allowedRows.push({ label: acc ? `${acc.name} (${idTxt})` : idTxt, tag: 'Quản trị viên gốc', removable: false });
  }

  cfg.allowedPhones.forEach(p => {
    if (p === cfg.superAdminPhone || wl.phones.includes(p)) return;
    const acc = findAccountBy(p, '');
    allowedRows.push({ label: acc ? `${acc.name} (${p})` : p, tag: 'Được cấp phép', removable: true, type: 'phone', value: p });
  });
  cfg.allowedEmails.forEach(em => {
    if (em === cfg.superAdminEmail || wl.emails.includes(em)) return;
    const acc = findAccountBy('', em);
    allowedRows.push({ label: acc ? `${acc.name} (${em})` : em, tag: 'Được cấp phép', removable: true, type: 'email', value: em });
  });

  allowedEl.innerHTML = allowedRows.length
    ? allowedRows.map(r => `
        <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-100 text-xs">
          <div class="min-w-0 flex items-center gap-1.5">
            <span class="font-semibold text-slate-800 truncate">${escapeHtml(r.label)}</span>
            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full ${r.removable ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'} shrink-0">${escapeHtml(r.tag)}</span>
          </div>
          ${r.removable
            ? `<button type="button" data-admin-revoke="${r.type}|${escapeHtml(r.value)}" class="px-2 py-1 rounded-lg text-[11px] font-semibold text-rose-600 hover:bg-rose-50 shrink-0">Thu hồi</button>`
            : ''}
        </div>
      `).join('')
    : '<p class="text-xs text-slate-500">Chưa có tài khoản nào được cấp quyền.</p>';

  const ungrantedAccs = allAccs.filter(a => !canUserAccessAdmin(a));
  quickEl.innerHTML = ungrantedAccs.length
    ? ungrantedAccs.map(a => {
        const idVal = normalizePhone(a.phone) || a.email || '';
        return `
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-100 text-xs">
            <div class="min-w-0">
              <p class="font-semibold text-slate-800 truncate">${escapeHtml(a.name)}</p>
              <p class="text-[11px] text-slate-500 truncate num-tabular">${escapeHtml(a.phone || a.email || '')}</p>
            </div>
            <button type="button" data-admin-quick-grant="${escapeHtml(idVal)}" class="px-2.5 py-1 rounded-lg bg-brand-50 text-brand-700 border border-brand-200 text-[11px] font-semibold hover:bg-brand-100 shrink-0">+ Cho phép</button>
          </div>
        `;
      }).join('')
    : '<p class="text-xs text-slate-500 px-3 py-2 rounded-xl bg-slate-50 border border-slate-100">Tất cả tài khoản đã đăng ký trên máy đều đã có quyền (hoặc nhập SĐT/Email ở trên để cấp trước cho tài khoản mới).</p>';

  allowedEl.querySelectorAll('[data-admin-revoke]').forEach(btn => {
    btn.onclick = () => {
      const [t, v] = btn.dataset.adminRevoke.split('|');
      revokeAdminAccess(t, v);
    };
  });
  quickEl.querySelectorAll('[data-admin-quick-grant]').forEach(btn => {
    btn.onclick = () => {
      if (grantAdminAccessByIdentifier(btn.dataset.adminQuickGrant)) {
        renderAdminDashboard();
      }
    };
  });
}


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

let adminCloudUsersCache = null;
let adminCloudUsersFetching = false;

async function fetchAdminCloudUsersIfNeeded() {
  if (adminCloudUsersFetching || typeof callCloudAuthApi !== 'function') return;
  adminCloudUsersFetching = true;
  try {
    const res = await callCloudAuthApi({ event: 'list_users_admin' });
    if (res && res.ok && Array.isArray(res.users)) {
      adminCloudUsersCache = res.users;
      const el = document.getElementById('adminCloudUsersCount');
      if (el) el.textContent = String(res.users.length);
      const sub = document.getElementById('adminCloudUsersSource');
      if (sub) sub.textContent = res.storage === 'supabase' ? 'Trên hệ thống (Supabase)' : 'Trên hệ thống';
    }
  } catch {} finally {
    adminCloudUsersFetching = false;
  }
}

function renderAdminDashboard() {
  updateAdminNavVisibility();
  if (!canCurrentUserAccessAdmin()) return;
  const kpiWrap = document.getElementById('adminKpiCards');
  const loginListEl = document.getElementById('adminLoginLogsList');
  const fbListEl = document.getElementById('adminFeedbacksList');
  if (!kpiWrap || !loginListEl || !fbListEl) return;
  renderAdminAccessManager();
  fetchAdminCloudUsersIfNeeded();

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
          <p id="adminCloudUsersCount" class="text-xl font-extrabold text-slate-900 mt-1 num-tabular">${adminCloudUsersCache ? adminCloudUsersCache.length : allAccounts.length}</p>
          <p id="adminCloudUsersSource" class="text-[10px] text-slate-400 mt-0.5">${adminCloudUsersCache ? 'Trên hệ thống (Supabase)' : 'Đang đồng bộ hệ thống...'}</p>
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
        if (typeof trackDeletedRoomItem === 'function' && state && state.roomCode === rCode) trackDeletedRoomItem(fbId);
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

  const grantForm = document.getElementById('adminGrantForm');
  const grantInp = document.getElementById('adminGrantIdentifier');
  if (grantForm && grantInp) {
    grantForm.onsubmit = (e) => {
      e.preventDefault();
      if (grantAdminAccessByIdentifier(grantInp.value)) {
        grantInp.value = '';
        renderAdminDashboard();
      }
    };
  }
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
