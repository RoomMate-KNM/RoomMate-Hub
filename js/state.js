/* ==========================================================================
   state.js - Quản lý trạng thái toàn cục, đồng bộ thành viên & LocalStorage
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
  } catch (e) {}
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
  } catch (e) {}
}

function createDefaultState(ownerUser = null) {
  const members = ownerUser
    ? [{
        id: 'm_' + Date.now(),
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
    roomCode: generateRoomCode(),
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

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState(currentUser);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.members) || !Array.isArray(parsed.expenses)) {
      return createDefaultState(currentUser);
    }
    if (!parsed.roomName) parsed.roomName = 'Phòng của tôi';
    if (!parsed.roomCode) parsed.roomCode = generateRoomCode();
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
  } catch (e) {
    return createDefaultState(currentUser);
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {}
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
  const myName = (currentUser.name || '').trim();
  let changed = false;

  if (state.members.length === 0) {
    state.members.push({
      id: 'm_' + Date.now(),
      name: myName,
      phone: currentUser.phone,
      email: currentUser.email || '',
      busyDays: [],
      qrImage: ''
    });
    state.schedule = buildSmartSchedule(state.members, state.tasks, state.aiOptimized);
    logHistory(`${myName} đã tạo phòng ${state.roomName}.`);
    saveState();
    return;
  }

  // Match existing member by phone and ALWAYS keep full name & email in sync
  const byPhone = myPhone ? state.members.find(m => normalizePhone(m.phone) === myPhone) : null;
  if (byPhone) {
    if (myName && byPhone.name !== myName) {
      byPhone.name = myName;
      changed = true;
    }
    if (currentUser.email && byPhone.email !== currentUser.email) {
      byPhone.email = currentUser.email;
      changed = true;
    }
  } else if (state.members.length === 1) {
    // Auto-repair single-member room if member name was truncated/out-of-sync (e.g. "Vũ Tu" -> "Vũ Tuấn Anh")
    const sole = state.members[0];
    const soleLower = (sole.name || '').trim().toLowerCase();
    const myLower = myName.toLowerCase();
    const isPrefixMatch = soleLower && myLower && (myLower.startsWith(soleLower) || soleLower.startsWith(myLower));
    const isFreshRoom = state.expenses.length === 0 && state.quickNotes.length === 0;
    if (isPrefixMatch || isFreshRoom) {
      sole.name = myName;
      sole.phone = currentUser.phone;
      sole.email = currentUser.email || sole.email || '';
      changed = true;
    }
  }

  if (state.members.length > 0 && (!Array.isArray(state.schedule) || state.schedule.length === 0)) {
    state.schedule = buildSmartSchedule(state.members, state.tasks, state.aiOptimized);
    changed = true;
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
