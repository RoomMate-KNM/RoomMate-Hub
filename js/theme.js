/* ==========================================================================
   theme.js - Quản lý chế độ Sáng (Light Mode) / Tối (Dark Mode) & Chuyển động
   ========================================================================== */

const DEVICE_THEME_KEY = 'rmh_device_theme_v1';

function loadDeviceTheme() {
  try {
    const raw = localStorage.getItem(DEVICE_THEME_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return { ...DEFAULT_THEME, ...parsed };
    }
  } catch {}
  return { ...DEFAULT_THEME };
}

function saveDeviceTheme(themeObj) {
  try {
    localStorage.setItem(DEVICE_THEME_KEY, JSON.stringify({
      dark: !!(themeObj && (themeObj.dark || themeObj.darkMode)),
      darkMode: !!(themeObj && (themeObj.dark || themeObj.darkMode)),
      motionEnabled: themeObj ? themeObj.motionEnabled !== false : true,
      bgColor: (themeObj && (themeObj.dark || themeObj.darkMode)) ? '#0f141b' : '#f5f7fa'
    }));
  } catch {}
}

function applyTheme() {
  const t = loadDeviceTheme();
  const isDark = !!(t.dark || t.darkMode);
  const root = document.documentElement.style;

  // Bảng màu dịu mắt chuẩn WCAG AA+ cố định theo Light / Dark
  if (isDark) {
    root.setProperty('--brand-50', 'rgba(20, 184, 166, 0.14)');
    root.setProperty('--brand-100', 'rgba(20, 184, 166, 0.22)');
    root.setProperty('--brand-200', 'rgba(45, 212, 191, 0.34)');
    root.setProperty('--brand-500', '#14b8a6');
    root.setProperty('--brand-600', '#0d9488');
    root.setProperty('--brand-700', '#5eead4');
    root.setProperty('--brand-800', '#99f6e4');
    root.setProperty('--brand-900', '#ccfbf1');
    root.setProperty('--app-bg-color', '#0f141b');
    root.setProperty('--app-bg-gradient', 'none');
    root.setProperty('--btn-primary-text', '#ffffff');
  } else {
    root.setProperty('--brand-50', '#f0fdfa');
    root.setProperty('--brand-100', '#ccfbf1');
    root.setProperty('--brand-200', '#99f6e4');
    root.setProperty('--brand-500', '#14b8a6');
    root.setProperty('--brand-600', '#0f766e');
    root.setProperty('--brand-700', '#0f766e');
    root.setProperty('--brand-800', '#115e59');
    root.setProperty('--brand-900', '#134e4a');
    root.setProperty('--app-bg-color', '#f5f7fa');
    root.setProperty('--app-bg-gradient', 'none');
    root.setProperty('--btn-primary-text', '#ffffff');
  }

  document.body.classList.toggle('dark-theme', isDark);
  document.body.classList.toggle('dark-mode', isDark);
  document.body.classList.remove('has-bg-image');
  document.body.style.backgroundImage = 'none';
  document.body.classList.toggle('reduce-motion', t.motionEnabled === false);

  const headerToggle = document.getElementById('headerDarkModeToggle');
  if (headerToggle) headerToggle.checked = isDark;
  const headerLbl = document.getElementById('headerDarkModeLabel');
  if (headerLbl) headerLbl.textContent = isDark ? 'Tối' : 'Sáng';

  if (state && state.activeTab === 'stats' && typeof renderCharts === 'function') {
    renderCharts();
  }
}

function syncThemeControls() {
  const t = loadDeviceTheme();
  const isDark = !!(t.dark || t.darkMode);

  const darkChk = document.getElementById('setDarkMode');
  if (darkChk) darkChk.checked = isDark;

  const headerToggle = document.getElementById('headerDarkModeToggle');
  if (headerToggle) headerToggle.checked = isDark;
  const headerLbl = document.getElementById('headerDarkModeLabel');
  if (headerLbl) headerLbl.textContent = isDark ? 'Tối' : 'Sáng';

  const lightBtn = document.getElementById('themeLightModeBtn');
  const darkBtn = document.getElementById('themeDarkModeBtn');
  if (lightBtn && darkBtn) {
    lightBtn.className = `flex-1 min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold border transition inline-flex items-center justify-center gap-1.5 ${
      !isDark ? 'bg-brand-600 text-white border-transparent shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
    }`;
    darkBtn.className = `flex-1 min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold border transition inline-flex items-center justify-center gap-1.5 ${
      isDark ? 'bg-brand-600 text-white border-transparent shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
    }`;
  }

  const motionChk = document.getElementById('setMotionEnabled');
  if (motionChk) motionChk.checked = t.motionEnabled !== false;
}

function setDarkModeState(isDark) {
  const cur = loadDeviceTheme();
  const next = {
    ...cur,
    dark: !!isDark,
    darkMode: !!isDark,
    bgImage: '',
    gradient: '',
    bgColor: isDark ? '#0f141b' : '#f5f7fa'
  };
  saveDeviceTheme(next);
  if (state) state.theme = { ...next };
  applyTheme();
  syncThemeControls();
}

function initThemeEvents() {
  const darkChk = document.getElementById('setDarkMode');
  if (darkChk) {
    darkChk.onchange = (e) => setDarkModeState(e.target.checked);
  }

  const headerDarkToggle = document.getElementById('headerDarkModeToggle');
  if (headerDarkToggle) {
    headerDarkToggle.onchange = (e) => setDarkModeState(e.target.checked);
  }

  const lightBtn = document.getElementById('themeLightModeBtn');
  if (lightBtn) {
    lightBtn.onclick = () => {
      setDarkModeState(false);
      showToast('Đã chuyển sang chế độ Sáng (Light Mode).', 'dark');
    };
  }

  const darkBtn = document.getElementById('themeDarkModeBtn');
  if (darkBtn) {
    darkBtn.onclick = () => {
      setDarkModeState(true);
      showToast('Đã chuyển sang chế độ Tối (Dark Mode).', 'dark');
    };
  }

  const motionToggle = document.getElementById('setMotionEnabled');
  if (motionToggle) {
    motionToggle.onchange = (e) => {
      const cur = loadDeviceTheme();
      cur.motionEnabled = e.target.checked;
      saveDeviceTheme(cur);
      if (state) state.theme = { ...cur };
      applyTheme();
      showToast(e.target.checked ? 'Đã bật hiệu ứng chuyển động.' : 'Đã chuyển sang chế độ giảm chuyển động.', 'dark');
    };
  }
}
