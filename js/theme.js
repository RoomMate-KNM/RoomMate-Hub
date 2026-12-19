/* ==========================================================================
   theme.js - Tùy biến màu sắc, 8 bộ giao diện phối sẵn, Dark Mode & Ảnh nền
   ========================================================================== */

function hexToRgb(hex) {
  const clean = (hex || '#1d4ed8').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean.padEnd(6, '0');
  const num = parseInt(full, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function rgbToHex(r, g, b) {
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function mixRgb(hex, targetHex, ratio) {
  const a = hexToRgb(hex);
  const b = hexToRgb(targetHex);
  return {
    r: Math.round(a.r + (b.r - a.r) * ratio),
    g: Math.round(a.g + (b.g - a.g) * ratio),
    b: Math.round(a.b + (b.b - a.b) * ratio)
  };
}

function mixHex(hex, targetHex, ratio) {
  const c = mixRgb(hex, targetHex, ratio);
  return `rgb(${c.r}, ${c.g}, ${c.b})`;
}

function getRelativeLuminance(rgb) {
  const toLinear = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
}

function getContrastRatio(rgb1, rgb2) {
  const l1 = getRelativeLuminance(rgb1);
  const l2 = getRelativeLuminance(rgb2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function ensureDarkReadableTint(primaryHex, minRatio = 7.0) {
  const darkCardRgb = { r: 30, g: 41, b: 59 }; // #1e293b
  for (let step = 45; step <= 94; step += 4) {
    const candidate = mixRgb(primaryHex, '#ffffff', step / 100);
    if (getContrastRatio(candidate, darkCardRgb) >= minRatio) {
      return `rgb(${candidate.r}, ${candidate.g}, ${candidate.b})`;
    }
  }
  const fallback = mixRgb(primaryHex, '#ffffff', 0.88);
  return `rgb(${fallback.r}, ${fallback.g}, ${fallback.b})`;
}

function applyTheme() {
  const t = (state && state.theme) ? state.theme : DEFAULT_THEME;
  const root = document.documentElement.style;
  const isDark = !!t.dark;
  const mixLight = isDark ? '#1e293b' : '#ffffff';
  const primaryRgb = hexToRgb(t.primary || '#1d4ed8');
  const primaryLum = getRelativeLuminance(primaryRgb);

  root.setProperty('--brand-50', mixHex(t.primary, mixLight, isDark ? 0.78 : 0.90));
  root.setProperty('--brand-100', mixHex(t.primary, mixLight, isDark ? 0.66 : 0.78));
  root.setProperty('--brand-200', mixHex(t.primary, mixLight, isDark ? 0.50 : 0.60));
  root.setProperty('--brand-500', mixHex(t.primary, '#ffffff', 0.12));
  root.setProperty('--brand-600', t.primary);
  root.setProperty('--brand-700', mixHex(t.primary, '#000000', 0.15));
  root.setProperty('--brand-800', mixHex(t.primary, '#000000', 0.28));
  root.setProperty('--brand-900', mixHex(t.primary, '#000000', 0.42));

  const darkText = ensureDarkReadableTint(t.primary, 7.2);
  const darkTextStrong = ensureDarkReadableTint(t.primary, 9.6);
  const borderMix = mixRgb(t.primary, '#ffffff', 0.36);

  root.setProperty('--brand-dark-text', darkText);
  root.setProperty('--brand-dark-text-strong', darkTextStrong);
  root.setProperty('--brand-dark-surface', `rgba(${primaryRgb.r}, ${primaryRgb.g}, ${primaryRgb.b}, 0.18)`);
  root.setProperty('--brand-dark-surface-strong', `rgba(${primaryRgb.r}, ${primaryRgb.g}, ${primaryRgb.b}, 0.28)`);
  root.setProperty('--brand-dark-nav-bg', `rgba(${primaryRgb.r}, ${primaryRgb.g}, ${primaryRgb.b}, 0.24)`);
  root.setProperty('--brand-dark-border', `rgba(${borderMix.r}, ${borderMix.g}, ${borderMix.b}, 0.42)`);
  root.setProperty('--btn-primary-text', primaryLum > 0.52 ? '#0f172a' : '#ffffff');

  root.setProperty('--app-bg-color', t.bgColor || (isDark ? '#0f172a' : '#f4f7f6'));
  root.setProperty('--app-bg-gradient', t.bgImage ? 'none' : (t.gradient || 'none'));

  const alpha = Math.max(0, Math.min(85, Number(t.bgOverlay ?? 45))) / 100;
  const bgRgb = hexToRgb(t.bgColor || (isDark ? '#0f172a' : '#ffffff'));
  root.setProperty('--app-bg-overlay', `rgba(${bgRgb.r}, ${bgRgb.g}, ${bgRgb.b}, ${alpha})`);

  document.body.classList.toggle('dark-theme', isDark);
  const headerToggle = document.getElementById('headerDarkModeToggle');
  if (headerToggle) headerToggle.checked = isDark;
  document.body.classList.toggle('reduce-motion', t.motionEnabled === false);

  if (t.bgImage) {
    document.body.style.backgroundImage = `url("${t.bgImage}")`;
    document.body.classList.add('has-bg-image');
  } else {
    document.body.style.backgroundImage = t.gradient || 'none';
    document.body.classList.remove('has-bg-image');
  }

  if (state && state.activeTab === 'stats' && typeof renderCharts === 'function') {
    renderCharts();
  }
}

function syncThemeControls() {
  const t = state.theme || DEFAULT_THEME;
  document.getElementById('setCustomColor').value = t.primary || '#1d4ed8';
  document.getElementById('setCustomBgColor').value = t.bgColor || '#f1f5fb';
  document.getElementById('setDarkMode').checked = !!t.dark;
  const headerToggle = document.getElementById('headerDarkModeToggle');
  if (headerToggle) headerToggle.checked = !!t.dark;
  const motionChk = document.getElementById('setMotionEnabled');
  if (motionChk) motionChk.checked = t.motionEnabled !== false;
  document.getElementById('setBgOverlay').value = t.bgOverlay ?? 45;
  document.getElementById('bgOverlayValue').textContent = `${t.bgOverlay ?? 45}%`;

  const presetGrid = document.getElementById('themePresetGrid');
  if (presetGrid) {
    presetGrid.innerHTML = THEME_PRESETS.map(p => {
      const active = t.presetId === p.id;
      return `
        <button type="button" data-preset-id="${p.id}" class="flex items-center gap-2.5 p-2 rounded-xl border text-left transition ${
          active ? 'border-brand-600 ring-2 ring-brand-200 bg-brand-50' : 'border-slate-200 bg-white hover:bg-slate-50'
        }">
          <span class="w-8 h-8 rounded-lg shrink-0 shadow-inner border border-black/10" style="background: linear-gradient(135deg, ${p.primary} 50%, ${p.dark ? '#0f172a' : p.bgColor} 50%)"></span>
          <span class="min-w-0">
            <span class="block text-[11px] font-bold text-slate-900 truncate">${p.name}</span>
            <span class="block text-[10px] text-slate-500 truncate">${p.desc}</span>
          </span>
        </button>
      `;
    }).join('');

    presetGrid.querySelectorAll('[data-preset-id]').forEach(btn => {
      btn.onclick = () => {
        const p = THEME_PRESETS.find(x => x.id === btn.dataset.presetId);
        if (!p) return;
        state.theme = {
          ...state.theme,
          presetId: p.id,
          primary: p.primary,
          bgColor: p.bgColor,
          gradient: p.gradient,
          dark: p.dark
        };
        applyTheme();
        syncThemeControls();
        saveState();
        showToast(`Đã áp dụng giao diện ${p.name}!`, 'success');
      };
    });
  }

  const thumb = document.getElementById('bgPreviewThumb');
  const clearBtn = document.getElementById('clearBgImageBtn');
  const overlayWrap = document.getElementById('bgOverlayControl');
  if (t.bgImage) {
    thumb.innerHTML = `<img src="${t.bgImage}" alt="Ảnh nền" class="w-full h-full object-cover" />`;
    clearBtn.classList.remove('hidden');
    overlayWrap.classList.remove('hidden');
  } else {
    thumb.textContent = 'Chưa có';
    clearBtn.classList.add('hidden');
    overlayWrap.classList.add('hidden');
  }
}

function initThemeEvents() {
  document.getElementById('setCustomColor').oninput = (e) => {
    state.theme.presetId = '';
    state.theme.primary = e.target.value;
    applyTheme();
    syncThemeControls();
    saveState();
  };

  document.getElementById('setCustomBgColor').oninput = (e) => {
    state.theme.presetId = '';
    state.theme.bgColor = e.target.value;
    state.theme.gradient = '';
    applyTheme();
    syncThemeControls();
    saveState();
  };

  const handleDarkModeToggle = (isDark) => {
    state.theme.presetId = '';
    state.theme.dark = !!isDark;
    const bgLum = getRelativeLuminance(hexToRgb(state.theme.bgColor || '#f4f7f6'));
    if (isDark && bgLum > 0.22) {
      state.theme.bgColor = '#0f172a';
      state.theme.gradient = 'linear-gradient(135deg, #0b1120 0%, #1e293b 100%)';
    } else if (!isDark && bgLum <= 0.22) {
      state.theme.bgColor = '#f4f7fc';
      state.theme.gradient = '';
    }
    applyTheme();
    syncThemeControls();
    saveState();
  };

  document.getElementById('setDarkMode').onchange = (e) => handleDarkModeToggle(e.target.checked);

  const headerDarkToggle = document.getElementById('headerDarkModeToggle');
  if (headerDarkToggle) {
    headerDarkToggle.onchange = (e) => handleDarkModeToggle(e.target.checked);
  }

  const motionToggle = document.getElementById('setMotionEnabled');
  if (motionToggle) {
    motionToggle.onchange = (e) => {
      state.theme.motionEnabled = e.target.checked;
      applyTheme();
      saveState();
      showToast(e.target.checked ? 'Đã bật hiệu ứng chuyển động sinh động!' : 'Đã chuyển sang chế độ giảm chuyển động.', 'dark');
    };
  }

  document.getElementById('uploadBgImageBtn').onclick = () => document.getElementById('bgFileInput').click();

  document.getElementById('bgFileInput').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = typeof compressImageFile === 'function'
        ? await compressImageFile(file, { maxDim: 1280, maxOutputKB: 260, maxInputMB: 12 })
        : null;
      if (!compressed) throw new Error('Không thể nén ảnh nền.');
      const prevBg = state.theme.bgImage || '';
      state.theme.bgImage = compressed;
      if (!saveState()) {
        state.theme.bgImage = prevBg;
        applyTheme();
        syncThemeControls();
        return;
      }
      applyTheme();
      syncThemeControls();
      showToast('Đã tối ưu & áp dụng ảnh nền tùy chọn!', 'success');
    } catch (err) {
      showToast(err && err.message ? err.message : 'Không thể tải ảnh nền. Hãy chọn ảnh nhỏ hơn.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  document.getElementById('clearBgImageBtn').onclick = () => {
    state.theme.bgImage = '';
    applyTheme();
    syncThemeControls();
    saveState();
    showToast('Đã xóa ảnh nền.', 'dark');
  };

  document.getElementById('setBgOverlay').oninput = (e) => {
    state.theme.bgOverlay = Number(e.target.value);
    applyTheme();
    syncThemeControls();
    saveState();
  };

  document.getElementById('resetThemeBtn').onclick = () => {
    state.theme = { ...DEFAULT_THEME };
    applyTheme();
    syncThemeControls();
    saveState();
    showToast('Đã khôi phục giao diện mặc định.', 'dark');
  };
}
