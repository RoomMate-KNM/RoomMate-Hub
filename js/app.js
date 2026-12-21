/* ==========================================================================
   app.js - Điều hướng Tab, Kết nối các module & Khởi chạy ứng dụng
   ========================================================================== */

function renderHeaderMeta() {
  document.getElementById('sidebarRoomName').textContent = state.roomName;
  document.getElementById('sidebarMemberCount').textContent = `${state.members.length} thành viên`;
  const roomCodeEl = document.getElementById('sidebarRoomCode');
  if (roomCodeEl) roomCodeEl.textContent = state.roomCode;
  document.getElementById('mobileMemberBadge').textContent = String(state.members.length);
  document.getElementById('sidebarUserName').textContent = currentUser ? currentUser.name : '';
  document.getElementById('sidebarUserPhone').textContent = currentUser ? currentUser.phone : '';
  const avatarEl = document.getElementById('sidebarUserAvatar');
  if (avatarEl) avatarEl.textContent = currentUser ? getInitials(currentUser.name) : '?';
  if (typeof updateAdminNavVisibility === 'function') updateAdminNavVisibility();
}

function setTab(tab) {
  if (tab === 'admin' && typeof canCurrentUserAccessAdmin === 'function' && !canCurrentUserAccessAdmin()) {
    tab = 'dashboard';
  }
  state.activeTab = tab;
  saveState();

  document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
  const activePanel = document.getElementById(`tab-${tab}`);
  if (activePanel) activePanel.classList.add('active');

  const titles = {
    dashboard: ['Tổng quan phòng', `${state.roomName} • Hôm nay ${fmtDateVN(isoDate(0))}`],
    fund: ['Quỹ phòng & Note chi vặt', 'Chia đều, Thanh toán QR & ghi chú hằng ngày'],
    trips: ['Chia tiền đi chơi', 'Nhóm độc lập với quỹ trọ • AI tối ưu công nợ'],
    chores: ['Lịch trực nhật xoay vòng', 'Phân công công bằng & AI né ngày bận'],
    roomchat: ['Chat phòng trọ', 'Trao đổi nhóm, báo cáo tiền cần đóng, lịch trực & gọi @RoomMateBot'],
    ai: ['Trợ lý AI RoomMate', 'Phân tích quỹ phòng, báo cáo Note & hỏi đáp'],
    zalo: ['Nhắc việc Zalo & Tin nhắn', 'Gửi nhắc trực nhật hôm nay & tạo mẫu nhóm'],
    stats: ['Thống kê & Lịch sử', 'Theo dõi chi phí theo tháng & hoạt động phòng'],
    feedback: ['Feedback & Góp ý', 'Nhận nhận xét, báo lỗi và đề xuất tính năng từ người dùng'],
    admin: ['Quản trị Admin', 'Theo dõi lượt đăng nhập, đăng ký & toàn bộ lượt đánh giá người dùng']
  };
  const [t, s] = titles[tab] || titles.dashboard;
  document.getElementById('pageTitle').textContent = t;
  document.getElementById('pageSubtitle').textContent = s;

  document.querySelectorAll('.nav-btn').forEach(btn => {
    const active = btn.dataset.tab === tab;
    btn.className = `nav-btn w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
      active ? 'nav-active' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
    }`;
  });

  document.querySelectorAll('.mnav-btn').forEach(btn => {
    const active = btn.dataset.tab === tab;
    btn.className = `mnav-btn shrink-0 snap-start flex flex-col items-center justify-center py-1.5 px-2.5 min-w-[62px] rounded-lg text-[10px] leading-tight whitespace-nowrap font-medium transition ${
      active ? 'mnav-active' : 'text-slate-500'
    }`;
  });

  if (tab === 'stats') setTimeout(renderCharts, 50);
  if (tab === 'zalo') renderZaloSection();
  if (tab === 'feedback') renderFeedback();
  if (typeof updateAdminNavVisibility === 'function') updateAdminNavVisibility();
  if (tab === 'admin' && typeof renderAdminDashboard === 'function') renderAdminDashboard();
  if (typeof updateNavSlidingPill === 'function') requestAnimationFrame(updateNavSlidingPill);
  if (tab === 'roomchat' && typeof renderRoomChat === 'function') renderRoomChat();
  if (tab === 'ai' && typeof renderAI === 'function') renderAI();
  if (typeof runStaggerReveal === 'function' && activePanel) runStaggerReveal(activePanel);
  if (window.lucide) lucide.createIcons();
}

function renderAll() {
  if (typeof ensureChoreScheduleFresh === 'function') ensureChoreScheduleFresh(false);
  renderHeaderMeta();
  renderDashboard();
  renderFund();
  renderTrips();
  renderChores();
  if (typeof renderRoomChat === 'function') renderRoomChat();
  renderAI();
  renderZaloSection();
  renderStatsHistory();
  renderFeedback();
  if (typeof renderAdminDashboard === 'function') renderAdminDashboard();
  if (state.activeTab === 'stats') renderCharts();
  if (window.lucide) lucide.createIcons();
}

function initNavigationEvents() {
  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.onclick = () => setTab(btn.dataset.tab);
  });
  document.querySelectorAll('[data-goto]').forEach(btn => {
    btn.onclick = () => setTab(btn.dataset.goto);
  });
}

function bootApp() {
  cleanupLegacyDemoStorage();
  accounts = loadAccounts();
  currentUser = loadSession();
  state = (currentUser && typeof loadStateForUser === 'function')
    ? loadStateForUser(currentUser)
    : loadState();

  applyTheme();
  initNavigationEvents();
  initAuthEvents();
  initThemeEvents();
  initDashboardEvents();
  initFundEvents();
  initTripsEvents();
  initChoresEvents();
  if (typeof initRoomChatEvents === 'function') initRoomChatEvents();
  initAIEvents();
  initZaloEvents();
  initFeedbackEvents();
  if (typeof initAdminEvents === 'function') initAdminEvents();
  initModalEvents();
  initMotionEvents();

  if (!currentUser) {
    showAuthScreen('login');
  } else {
    hideAuthScreen();
    renderAll();
    setTab(state.activeTab || 'dashboard');
  }

  if (typeof resetAIChatBox === 'function') resetAIChatBox();
}

document.addEventListener('DOMContentLoaded', bootApp);
