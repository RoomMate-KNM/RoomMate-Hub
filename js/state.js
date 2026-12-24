/* ==========================================================================
   state.js - Quản lý trạng thái độc lập theo phòng, đồng bộ & LocalStorage an toàn
   ========================================================================== */

const MAX_AMOUNT_VND = 1000000000; // Giới hạn tối đa 1 tỷ VNĐ tránh vỡ hiển thị & thống kê
const MAX_CHAT_LENGTH = 1000;      // Giới hạn tối đa 1.000 ký tự mỗi tin nhắn
const ADMIN_LOGIN_LOGS_KEY = 'roommate_hub_admin_login_logs_v1';

let accounts = [];
let currentUser = null;
let state = null;
let pendingQrMemberId = null;

function isValidMoneyAmount(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 && n <= MAX_AMOUNT_VND;
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `RM-${suffix}`;
}

function cleanupLegacyDemoStorage() {
  try {
    ['roommate_hub_state_v3', 'roommate_hub_accounts_v1', 'roommate_hub_session_v1'].forEach(k => {
      localStorage.removeItem(k);
    });
  } catch (e) {}
}

function createDefaultAccounts() {
  return [];
}

function loadAccounts() {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    if (!raw) return createDefaultAccounts();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : createDefaultAccounts();
  } catch (e) {
    return createDefaultAccounts();
  }
}

function saveAccounts(arr) {
  try {
    localStorage.setItem(AUTH_KEY, JSON.stringify(arr));
    return true;
  } catch (e) {
    showToast('Bộ nhớ trình duyệt đã đầy! Không thể lưu thông tin tài khoản.', 'error');
    return false;
  }
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function saveSession(user) {
  try {
    if (user) localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    else localStorage.removeItem(SESSION_KEY);
    return true;
  } catch (e) {
    return false;
  }
}

function loadRoomsMap() {
  try {
    const raw = localStorage.getItem(ROOMS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    }
    // One-time migration from legacy single-room STORAGE_KEY
    const legacyRaw = localStorage.getItem(STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      if (legacy && Array.isArray(legacy.members)) {
        const code = (legacy.roomCode || generateRoomCode()).toUpperCase();
        legacy.roomCode = code;
        const map = { [code]: legacy };
        localStorage.setItem(ROOMS_STORAGE_KEY, JSON.stringify(map));
        return map;
      }
    }
  } catch (e) {}
  return {};
}

function saveRoomsMap(map) {
  try {
    localStorage.setItem(ROOMS_STORAGE_KEY, JSON.stringify(map));
    return true;
  } catch (e) {
    const isQuota = e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
    showToast(
      isQuota
        ? 'Bộ nhớ trình duyệt đã đầy! Dữ liệu vừa nhập chưa được lưu — hãy xóa bớt ảnh nền hoặc ảnh QR cũ.'
        : 'Không thể lưu dữ liệu vào trình duyệt. Vui lòng thử lại.',
      'error'
    );
    return false;
  }
}

function normalizeRoomState(parsed, ownerUser = null) {
  if (!parsed || !Array.isArray(parsed.members) || !Array.isArray(parsed.expenses)) {
    return createDefaultState(ownerUser);
  }
  if (!parsed.roomName) parsed.roomName = 'Phòng của tôi';
  if (!parsed.roomCode) parsed.roomCode = generateRoomCode();
  if (!parsed.ownerMemberId && Array.isArray(parsed.members) && parsed.members.length) {
    const ownerPh = parsed.feedbackAdmin && parsed.feedbackAdmin.ownerPhone ? normalizePhone(parsed.feedbackAdmin.ownerPhone) : '';
    const byPhone = ownerPh ? parsed.members.find(m => normalizePhone(m.phone) === ownerPh) : null;
    parsed.ownerMemberId = (byPhone || parsed.members[0]).id;
  }
  parsed.roomCode = String(parsed.roomCode).toUpperCase();
  if (!Number.isFinite(Number(parsed.version))) parsed.version = 0;
  if (!parsed.paymentDueDay) parsed.paymentDueDay = 5;
  parsed.webhookUrl = (typeof APPS_SCRIPT_URL !== 'undefined' ? APPS_SCRIPT_URL.trim() : '');
  if (!Array.isArray(parsed.quickNotes)) parsed.quickNotes = [];
  if (!Array.isArray(parsed.trips)) parsed.trips = [];
  if (!parsed.fundSubTab) parsed.fundSubTab = 'expenses';
  if (!parsed.activeTripId && parsed.trips.length) parsed.activeTripId = parsed.trips[0].id;
  if (!Array.isArray(parsed.roomChatMessages)) parsed.roomChatMessages = null;
  if (!Array.isArray(parsed.feedbacks)) parsed.feedbacks = [];
  if (!parsed.feedbackAdmin || typeof parsed.feedbackAdmin !== 'object') {
    parsed.feedbackAdmin = { ownerPhone: '', ownerEmail: '', webhookUrl: '', pinHash: '' };
  }
  if (typeof FEEDBACK_OWNER_CONFIG !== 'undefined') {
    if (FEEDBACK_OWNER_CONFIG.ownerPhone && !parsed.feedbackAdmin.ownerPhone) {
      parsed.feedbackAdmin.ownerPhone = normalizePhone(FEEDBACK_OWNER_CONFIG.ownerPhone);
    }
    if (FEEDBACK_OWNER_CONFIG.ownerEmail && !parsed.feedbackAdmin.ownerEmail) {
      parsed.feedbackAdmin.ownerEmail = FEEDBACK_OWNER_CONFIG.ownerEmail.trim();
    }
    if (FEEDBACK_OWNER_CONFIG.webhookUrl && !parsed.feedbackAdmin.webhookUrl) {
      parsed.feedbackAdmin.webhookUrl = FEEDBACK_OWNER_CONFIG.webhookUrl.trim();
    }
  }
  if (!Array.isArray(parsed.history)) parsed.history = [];
  if (typeof parsed.deputyMemberId !== 'string') parsed.deputyMemberId = '';
  if (typeof parsed.requireJoinApproval !== 'boolean') parsed.requireJoinApproval = true;
  if (!Array.isArray(parsed.joinRequests)) parsed.joinRequests = [];
  if (parsed.deputyMemberId && (parsed.deputyMemberId === parsed.ownerMemberId || !parsed.members.some(m => m.id === parsed.deputyMemberId))) {
    parsed.deputyMemberId = '';
  }

  // Phòng hờ dữ liệu cũ thiếu trường gây sập app lúc mở (VD: Note/Expense thiếu date, participants, paidMap)
  const fallbackDate = typeof isoDate === 'function' ? isoDate(0) : new Date().toISOString().slice(0, 10);
  parsed.members = parsed.members
    .filter(m => m && typeof m === 'object')
    .map(m => ({
      ...m,
      id: m.id || generateUid('m'),
      name: String(m.name || 'Thành viên').trim() || 'Thành viên',
      phone: String(m.phone || ''),
      email: String(m.email || ''),
      busyDays: Array.isArray(m.busyDays) ? m.busyDays.map(Number).filter(d => d >= 0 && d <= 6) : [],
      qrImage: typeof m.qrImage === 'string' ? m.qrImage : ''
    }));

  parsed.expenses = parsed.expenses
    .filter(e => e && typeof e === 'object')
    .map(e => ({
      ...e,
      id: e.id || generateUid('e'),
      title: String(e.title || 'Khoản chi chung'),
      amount: Math.min(MAX_AMOUNT_VND, Math.max(0, Math.round(Number(e.amount) || 0))),
      category: String(e.category || 'Khác'),
      date: (typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(e.date)) ? e.date.slice(0, 10) : fallbackDate,
      participants: Array.isArray(e.participants) ? e.participants : [],
      paidMap: (e.paidMap && typeof e.paidMap === 'object') ? e.paidMap : {},
      paymentProofs: (e.paymentProofs && typeof e.paymentProofs === 'object') ? e.paymentProofs : {}
    }));

  parsed.quickNotes = parsed.quickNotes
    .filter(n => n && typeof n === 'object')
    .map(n => ({
      ...n,
      id: n.id || generateUid('n'),
      buyerId: n.buyerId || '',
      buyerName: String(n.buyerName || 'Thành viên'),
      item: String(n.item || 'Chi vặt'),
      amount: Math.min(MAX_AMOUNT_VND, Math.max(0, Math.round(Number(n.amount) || 0))),
      date: (typeof n.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(n.date)) ? n.date.slice(0, 10) : fallbackDate,
      raw: String(n.raw || '')
    }));

  parsed.trips = parsed.trips
    .filter(tr => tr && typeof tr === 'object')
    .map(tr => ({
      ...tr,
      id: tr.id || generateUid('tr'),
      name: String(tr.name || 'Chuyến đi'),
      people: Array.isArray(tr.people) ? tr.people : [],
      expenses: Array.isArray(tr.expenses) ? tr.expenses.filter(x => x && typeof x === 'object').map(x => ({
        ...x,
        amount: Math.min(MAX_AMOUNT_VND, Math.max(0, Math.round(Number(x.amount) || 0))),
        date: (typeof x.date === 'string' && x.date) ? x.date : fallbackDate,
        participants: Array.isArray(x.participants) ? x.participants : []
      })) : []
    }));

  if (!Array.isArray(parsed.tasks) || !parsed.tasks.length) {
    parsed.tasks = [
      { id: 't1', name: 'Dọn phòng & đổ rác', weight: 1, daysOfWeek: [1, 3, 5] },
      { id: 't2', name: 'Rửa bát & lau bếp', weight: 2, daysOfWeek: [2, 4, 6] },
      { id: 't3', name: 'Lau nhà & cọ nhà vệ sinh', weight: 3, daysOfWeek: [0] }
    ];
  } else {
    parsed.tasks = parsed.tasks.filter(t => t && typeof t === 'object').map(t => ({
      ...t,
      id: t.id || generateUid('t'),
      name: String(t.name || 'Việc trực nhật'),
      weight: Number(t.weight) || 2,
      daysOfWeek: Array.isArray(t.daysOfWeek)
        ? Array.from(new Set(t.daysOfWeek.map(Number).filter(d => d >= 0 && d <= 6)))
        : [1, 2, 3, 4, 5, 6, 0]
    }));
  }

  if (!Array.isArray(parsed.schedule)) {
    parsed.schedule = parsed.members.length
      ? buildSmartSchedule(parsed.members, parsed.tasks, !!parsed.aiOptimized)
      : [];
  } else {
    parsed.schedule = parsed.schedule.filter(s => s && typeof s === 'object' && typeof s.date === 'string');
  }

  parsed.theme = { ...DEFAULT_THEME, ...(parsed.theme || {}) };
  return parsed;
}

function createDefaultState(ownerUser = null, forcedCode = '') {
  const members = ownerUser
    ? [{
        id: generateUid('m'),
        userId: ownerUser.id || normalizePhone(ownerUser.phone),
        name: ownerUser.name,
        phone: ownerUser.phone,
        email: ownerUser.email || '',
        busyDays: [],
        qrImage: ''
      }]
    : [];

  const tasks = [
    { id: 't1', name: 'Dọn phòng & đổ rác', weight: 1, daysOfWeek: [1, 3, 5] },
    { id: 't2', name: 'Rửa bát & lau bếp', weight: 2, daysOfWeek: [2, 4, 6] },
    { id: 't3', name: 'Lau nhà & cọ nhà vệ sinh', weight: 3, daysOfWeek: [0] }
  ];

  const schedule = members.length ? buildSmartSchedule(members, tasks, true) : [];

  return {
    roomName: 'Phòng của tôi',
    roomCode: (forcedCode || generateRoomCode()).toUpperCase(),
    version: 0,
    ownerMemberId: members[0] ? members[0].id : '',
    deputyMemberId: '',
    requireJoinApproval: true,
    joinRequests: [],
    monthlyBudget: 1500000,
    paymentDueDay: 5,
    webhookUrl: (typeof APPS_SCRIPT_URL !== 'undefined' ? APPS_SCRIPT_URL.trim() : ''),
    members,
    tasks,
    expenses: [],
    quickNotes: [],
    trips: [],
    activeTripId: '',
    schedule,
    history: ownerUser
      ? [{ id: generateUid('h'), time: 'Vừa tạo', text: `${ownerUser.name} đã khởi tạo phòng mới.` }]
      : [],
    aiOptimized: true,
    activeTab: 'dashboard',
    fundSubTab: 'expenses',
    roomChatMessages: null,
    feedbacks: [],
    feedbackAdmin: {
      ownerPhone: (typeof FEEDBACK_OWNER_CONFIG !== 'undefined' && FEEDBACK_OWNER_CONFIG.ownerPhone)
        ? normalizePhone(FEEDBACK_OWNER_CONFIG.ownerPhone)
        : (ownerUser ? normalizePhone(ownerUser.phone) : ''),
      ownerEmail: (typeof FEEDBACK_OWNER_CONFIG !== 'undefined' && FEEDBACK_OWNER_CONFIG.ownerEmail)
        ? FEEDBACK_OWNER_CONFIG.ownerEmail.trim()
        : (ownerUser ? (ownerUser.email || '') : ''),
      webhookUrl: (typeof FEEDBACK_OWNER_CONFIG !== 'undefined' && FEEDBACK_OWNER_CONFIG.webhookUrl)
        ? FEEDBACK_OWNER_CONFIG.webhookUrl.trim()
        : '',
      pinHash: ''
    },
    theme: { ...DEFAULT_THEME }
  };
}

function loadStateForUser(user) {
  const rooms = loadRoomsMap();
  if (user) {
    const code = (user.roomCode || '').toUpperCase();
    if (code && rooms[code]) {
      return normalizeRoomState(rooms[code], user);
    }
    // Find any existing room that already contains this user by userId or phone
    const myPhone = normalizePhone(user.phone);
    for (const [rCode, roomData] of Object.entries(rooms)) {
      if (Array.isArray(roomData.members) && roomData.members.some(
        m => (user.id && m.userId === user.id) || (myPhone && normalizePhone(m.phone) === myPhone)
      )) {
        user.roomCode = rCode;
        const acc = accounts.find(a => (user.id && a.id === user.id) || normalizePhone(a.phone) === myPhone);
        if (acc) {
          acc.roomCode = rCode;
          saveAccounts(accounts);
        }
        saveSession(user);
        return normalizeRoomState(roomData, user);
      }
    }
    // Otherwise create an isolated brand-new room strictly for this user
    let newCode = generateRoomCode();
    while (rooms[newCode]) newCode = generateRoomCode();
    const fresh = createDefaultState(user, newCode);
    user.roomCode = fresh.roomCode;
    const acc = accounts.find(a => (user.id && a.id === user.id) || normalizePhone(a.phone) === myPhone);
    if (acc) {
      acc.roomCode = fresh.roomCode;
      saveAccounts(accounts);
    }
    saveSession(user);
    rooms[fresh.roomCode] = fresh;
    saveRoomsMap(rooms);
    return fresh;
  }

  // Not logged in yet: always return clean default state (never leak another room's theme/wallpaper)
  return createDefaultState(null);
}

function loadState() {
  return loadStateForUser(currentUser);
}

let cloudSyncTimer = null;
const PENDING_SYNC_KEY = 'rmh_pending_cloud_sync_v1';
function markCloudSyncPending(flag) {
  try {
    if (flag) localStorage.setItem(PENDING_SYNC_KEY, '1');
    else localStorage.removeItem(PENDING_SYNC_KEY);
  } catch {}
}
if (typeof window !== 'undefined' && !window.__rmhOnlineBound) {
  window.__rmhOnlineBound = true;
  window.addEventListener('online', () => {
    if (localStorage.getItem(PENDING_SYNC_KEY) === '1' && typeof flushCloudRoomSync === 'function') {
      flushCloudRoomSync();
    }
  });
}

let cloudSyncInFlight = false;
let cloudSyncPendingAgain = false;
let cloudPullTimer = null;
let isApplyingCloudSync = false;
let pendingDeletedIds = [];

function trackDeletedRoomItem(id) {
  if (!id) return;
  const s = String(id);
  if (!pendingDeletedIds.includes(s)) {
    pendingDeletedIds.push(s);
    if (pendingDeletedIds.length > 60) pendingDeletedIds = pendingDeletedIds.slice(-60);
  }
}

function applyCloudRoomToLocal(cloudRoom, opts = {}) {
  if (!cloudRoom || typeof cloudRoom !== 'object') return false;
  const code = String(cloudRoom.roomCode || (state && state.roomCode) || '').toUpperCase();
  if (!code) return false;

  const prevBg = state && state.theme ? state.theme.customBgImage : '';
  const prevTab = state ? state.activeTab : 'dashboard';
  const prevFundSub = state ? state.fundSubTab : 'expenses';
  const prevQrByMember = {};
  if (state && Array.isArray(state.members)) {
    state.members.forEach(m => {
      if (m && m.id && m.qrImage) prevQrByMember[m.id] = m.qrImage;
    });
  }

  const normalized = normalizeRoomState(cloudRoom, currentUser);
  normalized.roomCode = code;
  normalized.version = Number(cloudRoom.version || normalized.version || 1);
  if (opts.preserveUiState !== false) {
    normalized.activeTab = prevTab || normalized.activeTab || 'dashboard';
    normalized.fundSubTab = prevFundSub || normalized.fundSubTab || 'expenses';
  }
  if (typeof loadDeviceTheme === 'function') {
    normalized.theme = loadDeviceTheme();
  } else if (prevBg && normalized.theme && !normalized.theme.customBgImage) {
    normalized.theme.customBgImage = prevBg;
  }
  normalized.members = (normalized.members || []).map(m => (
    (!m.qrImage && prevQrByMember[m.id]) ? { ...m, qrImage: prevQrByMember[m.id] } : m
  ));

  isApplyingCloudSync = true;
  try {
    state = normalized;
    const rooms = loadRoomsMap();
    rooms[code] = state;
    saveRoomsMap(rooms);
  } finally {
    isApplyingCloudSync = false;
  }
  return true;
}

async function flushCloudRoomSync(opts = {}) {
  if (!currentUser || !state || !state.roomCode || isApplyingCloudSync) return;
  if (typeof saveRoomToCloud !== 'function') return;
  if (cloudSyncInFlight) {
    cloudSyncPendingAgain = true;
    return;
  }
  cloudSyncInFlight = true;
  const deletedSnapshot = pendingDeletedIds.slice();
  try {
    const res = await saveRoomToCloud(state, { deletedIds: deletedSnapshot, forceReplace: !!(opts && opts.forceReplace) });
    if (res && res.ok) {
      markCloudSyncPending(false);
      pendingDeletedIds = pendingDeletedIds.filter(id => !deletedSnapshot.includes(id));
      if (res.merged && res.room) {
        applyCloudRoomToLocal(res.room, { preserveUiState: true });
        if (typeof renderAll === 'function') renderAll();
        if (typeof showToast === 'function' && state && Array.isArray(state.members) && state.members.length > 1) {
          showToast('Đã tự động gộp thay đổi mới từ bạn cùng phòng!', 'dark');
        }
      } else if (res.version) {
        state.version = Number(res.version);
        const rooms = loadRoomsMap();
        rooms[state.roomCode] = state;
        saveRoomsMap(rooms);
      }
    } else if (res && res.code === 'not_member') {
      markCloudSyncPending(false);
      if (typeof handleRemovedFromRoom === 'function') handleRemovedFromRoom(res.error);
    } else if (res && res.code === 'auth_required') {
      markCloudSyncPending(true);
      if (!window.__rmhAuthPrompted && typeof showToast === 'function') {
        window.__rmhAuthPrompted = true;
        showToast('Phiên bảo mật vừa được nâng cấp — vui lòng đăng xuất và đăng nhập lại 1 lần để tiếp tục đồng bộ.', 'error');
      }
    } else if (res && res.offline) {
      markCloudSyncPending(true);
    } else if (res && res.error) {
      markCloudSyncPending(true);
      if (typeof showToast === 'function') showToast('Chưa lưu được lên máy chủ: ' + res.error, 'error');
    }
  } catch (e) {
    markCloudSyncPending(true);
  } finally {
    cloudSyncInFlight = false;
    if (cloudSyncPendingAgain) {
      cloudSyncPendingAgain = false;
      scheduleCloudRoomSync();
    }
  }
}

function scheduleCloudRoomSync() {
  if (!currentUser || !state || !state.roomCode || isApplyingCloudSync) return;
  if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(() => {
    cloudSyncTimer = null;
    flushCloudRoomSync();
  }, 1200);
}

async function checkPendingJoinApproval() {
  if (!currentUser || !currentUser.pendingJoinRoomCode || typeof fetchRoomFromCloud !== 'function') return false;
  const pendingCode = String(currentUser.pendingJoinRoomCode).trim().toUpperCase();
  try {
    const cloudRoom = await fetchRoomFromCloud(pendingCode);
    if (!cloudRoom || !Array.isArray(cloudRoom.members)) return false;
    const myPhone = normalizePhone(currentUser.phone);
    const myId = currentUser.id || myPhone;
    const approved = cloudRoom.members.some(
      m => (m.userId && m.userId === myId) || (myPhone && normalizePhone(m.phone) === myPhone)
    );
    if (approved) {
      delete currentUser.pendingJoinRoomCode;
      currentUser.roomCode = pendingCode;
      const acc = accounts.find(a => (currentUser.id && a.id === currentUser.id) || normalizePhone(a.phone) === myPhone);
      if (acc) { acc.roomCode = pendingCode; saveAccounts(accounts); }
      saveSession(currentUser);
      applyCloudRoomToLocal(cloudRoom, { preserveUiState: false });
      if (state) state.activeTab = 'dashboard';
      applyTheme();
      if (typeof renderPendingJoinStatusBanner === 'function') renderPendingJoinStatusBanner();
      if (typeof setTab === 'function') setTab('dashboard');
      if (typeof renderAll === 'function') renderAll();
      if (typeof showToast === 'function') {
        showToast(`Chủ/Phó phòng đã duyệt! Chào mừng bạn vào phòng ${state.roomName} (${pendingCode})!`, 'success');
      }
      if (typeof triggerConfetti === 'function') triggerConfetti();
      return true;
    }
  } catch (e) {}
  return false;
}

async function pullRoomFromCloudIfNewer(silent = true) {
  if (!currentUser || !state || !state.roomCode || cloudSyncInFlight || isApplyingCloudSync) return false;
  if (typeof fetchRoomFromCloud !== 'function') return false;
  // N4: Nếu có thay đổi cục bộ chưa kịp đẩy lên (đang chờ debounce 1.2s hoặc vừa có mạng lại) -> đẩy & gộp trước, KHÔNG ghi đè mất dữ liệu!
  const hasPendingLocal = !!cloudSyncTimer || localStorage.getItem(PENDING_SYNC_KEY) === '1' || pendingDeletedIds.length > 0;
  if (hasPendingLocal) {
    if (cloudSyncTimer) { clearTimeout(cloudSyncTimer); cloudSyncTimer = null; }
    await flushCloudRoomSync();
    return true;
  }
  if (currentUser.pendingJoinRoomCode) {
    const switched = await checkPendingJoinApproval();
    if (switched) return true;
  }
  try {
    const res = await fetchRoomFromCloud(state.roomCode, Number(state.version || 0), { returnMeta: true });
    if (!res || !res.ok || res.unchanged || !res.room) return false;
    const serverVer = Number(res.version || res.room.version || 0);
    if (serverVer > Number(state.version || 0)) {
      applyCloudRoomToLocal(res.room, { preserveUiState: true });
      if (typeof renderAll === 'function') renderAll();
      if (!silent && typeof showToast === 'function') {
        showToast('Đã cập nhật dữ liệu mới nhất của phòng!', 'success');
      }
      return true;
    }
  } catch (e) {}
  return false;
}

function startCloudRoomAutoPull() {
  if (cloudPullTimer) clearInterval(cloudPullTimer);
  cloudPullTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && currentUser && state && state.roomCode) {
      pullRoomFromCloudIfNewer(true);
    }
  }, 20000);
  if (!window.__rmVisibilitySyncBound) {
    window.__rmVisibilitySyncBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && currentUser && state && state.roomCode) {
        pullRoomFromCloudIfNewer(true);
      }
    });
  }
}

function saveState(opts = {}) {
  if (!state) return false;
  if (!state.roomCode) state.roomCode = generateRoomCode();
  const code = String(state.roomCode).toUpperCase();
  state.roomCode = code;
  const rooms = loadRoomsMap();
  rooms[code] = state;
  const ok = saveRoomsMap(rooms);
  if (ok && !opts.skipCloud && !isApplyingCloudSync) {
    scheduleCloudRoomSync();
  }
  return ok;
}

function ensureCurrentUserInRoom() {
  if (!currentUser || !state) return;
  if (!state.feedbackAdmin || typeof state.feedbackAdmin !== 'object') {
    state.feedbackAdmin = { ownerPhone: '', ownerEmail: '', webhookUrl: '', pinHash: '' };
  }
  if (!state.feedbackAdmin.ownerPhone && currentUser.phone) {
    state.feedbackAdmin.ownerPhone = normalizePhone(currentUser.phone);
    if (!state.feedbackAdmin.ownerEmail && currentUser.email) {
      state.feedbackAdmin.ownerEmail = currentUser.email;
    }
    saveState();
  }
  const myPhone = normalizePhone(currentUser.phone);
  const myId = currentUser.id || myPhone;
  const myName = (currentUser.name || '').trim();
  let changed = false;

  if (state.members.length === 0) {
    const firstId = generateUid('m');
    state.ownerMemberId = firstId;
    state.members.push({
      id: firstId,
      userId: myId,
      name: myName,
      phone: currentUser.phone,
      email: currentUser.email || '',
      busyDays: [],
      qrImage: ''
    });
    if (typeof ensureChoreScheduleFresh === 'function') ensureChoreScheduleFresh(true);
    logHistory(`${myName} đã tạo phòng ${state.roomName}.`);
    saveState();
    return;
  }

  // Match strictly by userId or phone — NEVER overwrite a different user's member record
  const matched = state.members.find(
    m => (m.userId && m.userId === myId) || (myPhone && normalizePhone(m.phone) === myPhone)
  );
  if (matched) {
    if (!matched.userId) { matched.userId = myId; changed = true; }
    if (myName && matched.name !== myName) { matched.name = myName; changed = true; }
    if (currentUser.email && matched.email !== currentUser.email) { matched.email = currentUser.email; changed = true; }
  } else if (Number(state.version || 0) > 0 && state.members.length > 0) {
    // Phòng đã đồng bộ từ server và không còn thành viên này -> đã bị xóa khỏi phòng, KHÔNG tự thêm lại!
    if (typeof handleRemovedFromRoom === 'function') {
      handleRemovedFromRoom('Bạn đã được xóa khỏi phòng này.');
    }
    return;
  } else {
    state.members.push({
      id: generateUid('m'),
      userId: myId,
      name: myName,
      phone: currentUser.phone,
      email: currentUser.email || '',
      busyDays: [],
      qrImage: ''
    });
    changed = true;
  }

  if (typeof ensureChoreScheduleFresh === 'function') {
    if (ensureChoreScheduleFresh(false)) changed = true;
  }

  if (changed) {
    saveState();
  }
}

function logHistory(text) {
  const now = new Date();
  const stamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} • ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}`;
  state.history.unshift({
    id: generateUid('h'),
    time: stamp,
    text
  });
  if (state.history.length > 50) state.history = state.history.slice(0, 50);
}

function getMember(id) {
  return (state && state.members ? state.members.find(m => m.id === id) : null) || {
    id: '',
    name: 'Đã xóa',
    phone: '',
    email: '',
    qrImage: ''
  };
}

function getRoomOwnerMember() {
  if (!state || !Array.isArray(state.members) || !state.members.length) return null;
  if (state.ownerMemberId) {
    const byId = state.members.find(m => m.id === state.ownerMemberId);
    if (byId) return byId;
  }
  const ownerPhone = state.feedbackAdmin && state.feedbackAdmin.ownerPhone
    ? normalizePhone(state.feedbackAdmin.ownerPhone)
    : '';
  if (ownerPhone) {
    const byPhone = state.members.find(m => normalizePhone(m.phone) === ownerPhone);
    if (byPhone) return byPhone;
  }
  return state.members[0];
}

function isMemberRoomOwner(member) {
  const owner = getRoomOwnerMember();
  return !!(owner && member && owner.id === member.id);
}

function isCurrentUserRoomOwner() {
  if (!currentUser || !state || !Array.isArray(state.members) || !state.members.length) return false;
  const owner = getRoomOwnerMember();
  if (!owner) return false;
  if (currentUser.id && owner.userId && owner.userId === currentUser.id) return true;
  const myPhone = normalizePhone(currentUser.phone);
  return !!(myPhone && normalizePhone(owner.phone) === myPhone);
}

function getRoomDeputyMember() {
  if (!state || !Array.isArray(state.members) || !state.deputyMemberId) return null;
  if (state.deputyMemberId === state.ownerMemberId) return null;
  return state.members.find(m => m.id === state.deputyMemberId) || null;
}

function isMemberRoomDeputy(member) {
  const dep = getRoomDeputyMember();
  return !!(dep && member && dep.id === member.id);
}

function isCurrentUserRoomDeputy() {
  if (!currentUser || !state) return false;
  const dep = getRoomDeputyMember();
  if (!dep) return false;
  if (currentUser.id && dep.userId && dep.userId === currentUser.id) return true;
  const myPhone = normalizePhone(currentUser.phone);
  return !!(myPhone && normalizePhone(dep.phone) === myPhone);
}

function canCurrentUserApproveMembers() {
  return isCurrentUserRoomOwner() || isCurrentUserRoomDeputy();
}

function canCurrentUserVerifyExpense(exp) {
  if (isCurrentUserRoomOwner() || isCurrentUserRoomDeputy()) return true;
  if (!exp || !currentUser || !state || !Array.isArray(state.members)) return false;
  const payer = state.members.find(m => m.id === exp.payerId);
  if (!payer) return false;
  if (currentUser.id && payer.userId && payer.userId === currentUser.id) return true;
  const myPhone = normalizePhone(currentUser.phone);
  return !!(myPhone && normalizePhone(payer.phone) === myPhone);
}

/**
 * Tính chính xác phần chia của từng thành viên (số nguyên VNĐ, tổng luôn khớp 100% với exp.amount,
 * không bị lệch 1đ khi chia đều không chia hết như 100.000đ / 3).
 */
function getExpenseShare(exp, pid) {
  if (!exp) return 0;
  if (exp.customShares && pid && exp.customShares[pid] !== undefined && Number.isFinite(Number(exp.customShares[pid]))) {
    return Math.round(Number(exp.customShares[pid]));
  }
  const parts = Array.isArray(exp.participants) ? exp.participants : [];
  const count = parts.length || 1;
  const total = Math.round(Number(exp.amount) || 0);
  const base = Math.floor(total / count);
  const remainder = total - base * count;
  const idx = pid ? parts.indexOf(pid) : -1;
  if (idx === -1) return base;
  // Dồn phần dư 1đ vào những người cuối (khớp với màn hình xem trước)
  return idx >= count - remainder ? base + 1 : base;
}

function getPaymentStatus(exp, pid) {
  if (!exp || !pid) return 'unpaid';
  if (exp.paidMap && exp.paidMap[pid] === true) return 'paid';
  const proof = exp.paymentProofs && exp.paymentProofs[pid];
  if (proof && proof.status === 'pending') return 'pending';
  if (proof && proof.status === 'rejected') return 'rejected';
  return 'unpaid';
}

function loadAdminLoginLogs() {
  try {
    const raw = localStorage.getItem(ADMIN_LOGIN_LOGS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function saveAdminLoginLogs(logs) {
  try {
    const trimmed = Array.isArray(logs) ? logs.slice(0, 500) : [];
    localStorage.setItem(ADMIN_LOGIN_LOGS_KEY, JSON.stringify(trimmed));
    return true;
  } catch (e) {
    return false;
  }
}

function recordAdminLoginEvent(user, action = 'Đăng nhập') {
  if (!user) return;
  const logs = loadAdminLoginLogs();
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
  logs.unshift({
    id: generateUid('log'),
    userName: String(user.name || 'Người dùng'),
    phone: String(user.phone || ''),
    email: String(user.email || ''),
    roomCode: String(user.roomCode || (state && state.roomCode) || ''),
    action,
    device: isMobile ? 'Mobile' : 'Desktop',
    timestamp: new Date().toISOString()
  });
  saveAdminLoginLogs(logs);
}
