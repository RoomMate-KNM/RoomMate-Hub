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
  const pendingCount = (typeof canCurrentUserApproveMembers === 'function' && canCurrentUserApproveMembers() && Array.isArray(state.joinRequests))
    ? state.joinRequests.length
    : 0;
  const deskMemBtn = document.getElementById('openMembersBtnDesktop');
  if (deskMemBtn) {
    deskMemBtn.innerHTML = pendingCount > 0
      ? `Thành viên <span class="ml-1 inline-flex items-center justify-center px-1.5 py-0.2 rounded-full bg-amber-500 text-white text-[10px] font-bold">${pendingCount}</span>`
      : 'Thành viên';
  }
  const mobBadge = document.getElementById('mobileMemberBadge');
  if (mobBadge) {
    mobBadge.textContent = pendingCount > 0 ? `${state.members.length} (+${pendingCount})` : String(state.members.length);
  }
  if (typeof updateAdminNavVisibility === 'function') updateAdminNavVisibility();
}

function setTab(tab) {
  if (tab === 'admin' && typeof canCurrentUserAccessAdmin === 'function' && !canCurrentUserAccessAdmin()) {
    tab = 'dashboard';
  }
  state.activeTab = tab;
  saveState({ skipCloud: true });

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

  renderTabByName(tab);
  if (typeof updateAdminNavVisibility === 'function') updateAdminNavVisibility();
  if (typeof updateNavSlidingPill === 'function') requestAnimationFrame(updateNavSlidingPill);
  if (typeof runStaggerReveal === 'function' && activePanel) runStaggerReveal(activePanel);
  if (window.lucide) lucide.createIcons();
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
  const activeMobBtn = document.querySelector(`#mobileNav .mnav-btn[data-tab="${tab}"]`);
  if (activeMobBtn && typeof activeMobBtn.scrollIntoView === 'function') {
    activeMobBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }
}

const dirtyTabs = new Set(['dashboard', 'fund', 'trips', 'chores', 'roomchat', 'ai', 'zalo', 'stats', 'feedback', 'admin']);

function renderTabByName(tab) {
  const t = tab || (state && state.activeTab) || 'dashboard';
  dirtyTabs.delete(t);
  switch (t) {
    case 'dashboard': renderDashboard(); break;
    case 'fund': renderFund(); break;
    case 'trips': renderTrips(); break;
    case 'chores': renderChores(); break;
    case 'roomchat': if (typeof renderRoomChat === 'function') renderRoomChat(); break;
    case 'ai': if (typeof renderAI === 'function') renderAI(); break;
    case 'zalo': renderZaloSection(); break;
    case 'stats': renderStatsHistory(); setTimeout(renderCharts, 50); break;
    case 'feedback': renderFeedback(); break;
    case 'admin': if (typeof renderAdminDashboard === 'function') renderAdminDashboard(); break;
    default: renderDashboard(); break;
  }
}

function renderAll() {
  if (typeof ensureChoreScheduleFresh === 'function') ensureChoreScheduleFresh(false);
  renderHeaderMeta();
  // Đánh dấu các tab ẩn cần vẽ lại khi mở tới, chỉ vẽ ngay tab đang hiển thị giúp máy yếu mượt hơn
  ['dashboard', 'fund', 'trips', 'chores', 'roomchat', 'ai', 'zalo', 'stats', 'feedback', 'admin'].forEach(t => dirtyTabs.add(t));
  renderTabByName((state && state.activeTab) || 'dashboard');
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
  if (typeof mountAllModals === 'function') mountAllModals();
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
    if (typeof pullRoomFromCloudIfNewer === 'function') pullRoomFromCloudIfNewer(true);
    if (typeof startCloudRoomAutoPull === 'function') startCloudRoomAutoPull();
  }

  if (typeof resetAIChatBox === 'function') resetAIChatBox();
}

document.addEventListener('DOMContentLoaded', bootApp);
