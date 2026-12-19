/* ==========================================================================
   state.js - Quản lý trạng thái độc lập theo phòng, đồng bộ & LocalStorage an toàn
   ========================================================================== */

let accounts = [];
let currentUser = null;
let state = null;
let pendingQrMemberId = null;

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
  parsed.roomCode = String(parsed.roomCode).toUpperCase();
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
  if (!Array.isArray(parsed.tasks) || !parsed.tasks.length) {
    parsed.tasks = [
      { id: 't1', name: 'Dọn phòng & đổ rác', weight: 1 },
      { id: 't2', name: 'Rửa bát & lau bếp', weight: 2 },
      { id: 't3', name: 'Lau nhà & cọ nhà vệ sinh', weight: 3 }
    ];
  }
  if (!Array.isArray(parsed.schedule)) {
    parsed.schedule = parsed.members.length
      ? buildSmartSchedule(parsed.members, parsed.tasks, !!parsed.aiOptimized)
      : [];
  }
  parsed.theme = { ...DEFAULT_THEME, ...(parsed.theme || {}) };
  return parsed;
}

function createDefaultState(ownerUser = null, forcedCode = '') {
  const members = ownerUser
    ? [{
        id: 'm_' + Date.now(),
        userId: ownerUser.id || normalizePhone(ownerUser.phone),
        name: ownerUser.name,
        phone: ownerUser.phone,
        email: ownerUser.email || '',
        busyDays: [],
        qrImage: ''
      }]
    : [];

  const tasks = [
    { id: 't1', name: 'Dọn phòng & đổ rác', weight: 1 },
    { id: 't2', name: 'Rửa bát & lau bếp', weight: 2 },
    { id: 't3', name: 'Lau nhà & cọ nhà vệ sinh', weight: 3 }
  ];

  const schedule = members.length ? buildSmartSchedule(members, tasks, true) : [];

  return {
    roomName: 'Phòng của tôi',
    roomCode: (forcedCode || generateRoomCode()).toUpperCase(),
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
      ? [{ id: 'h_' + Date.now(), time: 'Vừa tạo', text: `${ownerUser.name} đã khởi tạo phòng mới.` }]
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

  // Not logged in yet: return transient default state for background theme
  const firstRoom = Object.values(rooms)[0];
  return firstRoom ? normalizeRoomState(firstRoom, null) : createDefaultState(null);
}

function loadState() {
  return loadStateForUser(currentUser);
}

function saveState() {
  if (!state) return false;
  if (!state.roomCode) state.roomCode = generateRoomCode();
  const code = String(state.roomCode).toUpperCase();
  state.roomCode = code;
  const rooms = loadRoomsMap();
  rooms[code] = state;
  return saveRoomsMap(rooms);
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
    state.members.push({
      id: 'm_' + Date.now(),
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
  } else {
    state.members.push({
      id: 'm_' + Date.now(),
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
    id: 'h_' + Date.now() + Math.random().toString(16).slice(2),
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
