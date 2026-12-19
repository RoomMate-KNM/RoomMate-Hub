/* ==========================================================================
   auth.js - Đăng nhập, Đăng ký (mật khẩu mạnh + hiện mật khẩu), Quên mật khẩu
   ========================================================================== */

let pendingOtp = null;
let pendingOtpPhone = null;

function validateStrongPassword(password) {
  const pw = String(password || '');
  const hasMinLen = pw.length >= 6;
  const hasUpper = /\p{Lu}/u.test(pw);
  const hasSpecial = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~`]/.test(pw);
  const hasDigit = /\d/.test(pw);

  const missing = [];
  if (!hasMinLen) missing.push('ít nhất 6 ký tự');
  if (!hasUpper) missing.push('ít nhất 1 chữ viết hoa');
  if (!hasSpecial) missing.push('ít nhất 1 ký tự đặc biệt (!@#$%^&*...)');

  let score = 0;
  if (hasMinLen) score += 1;
  if (hasUpper) score += 1;
  if (hasSpecial) score += 1;
  if (hasDigit && pw.length >= 8) score += 1;

  return {
    valid: hasMinLen && hasUpper && hasSpecial,
    hasMinLen,
    hasUpper,
    hasSpecial,
    score,
    message: missing.length ? `Mật khẩu cần có ${missing.join(', ')}.` : ''
  };
}

function updatePasswordRulesUI(password) {
  const check = validateStrongPassword(password);
  const rules = [
    { id: 'pwRuleLen', ok: check.hasMinLen, text: 'Ít nhất 6 ký tự' },
    { id: 'pwRuleUpper', ok: check.hasUpper, text: 'Có chữ viết hoa (A-Z)' },
    { id: 'pwRuleSpecial', ok: check.hasSpecial, text: 'Có ký tự đặc biệt (!@#$...)' }
  ];
  rules.forEach(r => {
    const el = document.getElementById(r.id);
    if (!el) return;
    el.textContent = `${r.ok ? '✓' : '○'} ${r.text}`;
    el.classList.toggle('passed', r.ok);
  });

  const fillEl = document.getElementById('pwStrengthFill');
  const labelEl = document.getElementById('pwStrengthLabel');
  if (fillEl && labelEl) {
    if (!password) {
      fillEl.style.width = '0%';
      fillEl.style.backgroundColor = '#cbd5e1';
      labelEl.textContent = 'Chưa nhập';
      labelEl.className = 'text-[11px] font-semibold text-slate-400';
    } else if (check.score <= 1) {
      fillEl.style.width = '28%';
      fillEl.style.backgroundColor = '#ef4444';
      labelEl.textContent = 'Yếu';
      labelEl.className = 'text-[11px] font-semibold text-rose-600';
    } else if (check.score === 2) {
      fillEl.style.width = '60%';
      fillEl.style.backgroundColor = '#f59e0b';
      labelEl.textContent = 'Trung bình';
      labelEl.className = 'text-[11px] font-semibold text-amber-600';
    } else if (check.score === 3) {
      fillEl.style.width = '85%';
      fillEl.style.backgroundColor = '#10b981';
      labelEl.textContent = 'Mạnh';
      labelEl.className = 'text-[11px] font-semibold text-emerald-600';
    } else {
      fillEl.style.width = '100%';
      fillEl.style.backgroundColor = '#059669';
      labelEl.textContent = 'Rất mạnh';
      labelEl.className = 'text-[11px] font-semibold text-emerald-700';
    }
  }
}

function setPasswordVisibility(inputId, btn, visible) {
  const input = document.getElementById(inputId);
  if (!input || !btn) return;
  input.type = visible ? 'text' : 'password';
  btn.setAttribute('aria-pressed', visible ? 'true' : 'false');
  btn.setAttribute('aria-label', visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  btn.setAttribute('title', visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  btn.innerHTML = `<i data-lucide="${visible ? 'eye-off' : 'eye'}" class="w-4 h-4"></i>`;
  if (window.lucide) lucide.createIcons();
}

function resetAllPasswordVisibility() {
  document.querySelectorAll('.pw-toggle-btn[data-toggle-pw]').forEach(btn => {
    setPasswordVisibility(btn.dataset.togglePw, btn, false);
  });
}

function initPasswordToggles() {
  document.querySelectorAll('.pw-toggle-btn[data-toggle-pw]').forEach(btn => {
    btn.onclick = () => {
      const targetId = btn.dataset.togglePw;
      const input = document.getElementById(targetId);
      if (!input) return;
      const shouldShow = input.type === 'password';
      setPasswordVisibility(targetId, btn, shouldShow);
      input.focus();
    };
  });
}

function showAuthScreen(mode = 'login') {
  if (typeof lockFeedbackAdmin === 'function') lockFeedbackAdmin(false);
  document.body.classList.add('auth-locked');

  const sidebarUserName = document.getElementById('sidebarUserName');
  const sidebarUserPhone = document.getElementById('sidebarUserPhone');
  if (sidebarUserName) sidebarUserName.textContent = '';
  if (sidebarUserPhone) sidebarUserPhone.textContent = '';

  const loginPassEl = document.getElementById('loginPassword');
  if (loginPassEl) loginPassEl.value = '';
  resetAllPasswordVisibility();

  switchAuthMode(mode);

  const params = new URLSearchParams(window.location.search);
  const invCode = params.get('invite');
  const notice = document.getElementById('authInviteNotice');
  if (invCode) {
    notice.classList.remove('hidden');
    notice.innerHTML = `Bạn được mời tham gia phòng mã <strong>${escapeHtml(invCode)}</strong>. Đăng nhập hoặc tạo tài khoản để tự động hiện họ tên của bạn trong phòng!`;
  } else {
    notice.classList.add('hidden');
  }
  if (window.lucide) lucide.createIcons();
}

function hideAuthScreen() {
  document.body.classList.remove('auth-locked');
  resetAllPasswordVisibility();
  ensureCurrentUserInRoom();

  const params = new URLSearchParams(window.location.search);
  const invCode = params.get('invite');
  if (invCode && currentUser) {
    joinCurrentUserToRoom(invCode, false);
  }
}

function switchAuthMode(mode) {
  const loginF = document.getElementById('loginForm');
  const regF = document.getElementById('registerForm');
  const fgF = document.getElementById('forgotFormWrap');
  loginF.classList.toggle('hidden', mode !== 'login');
  regF.classList.toggle('hidden', mode !== 'register');
  fgF.classList.toggle('hidden', mode !== 'forgot');
  if (typeof animateAuthFormEnter === 'function') {
    animateAuthFormEnter(mode === 'login' ? loginF : mode === 'register' ? regF : fgF);
  }
  document.getElementById('authTabs').classList.toggle('hidden', mode === 'forgot');
  document.querySelectorAll('.auth-tab-btn').forEach(btn => {
    const active = btn.dataset.authMode === mode;
    btn.className = `auth-tab-btn py-2 rounded-lg text-xs font-semibold transition ${
      active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
    }`;
  });
  resetAllPasswordVisibility();
  if (mode === 'register') {
    const regPw = document.getElementById('regPassword');
    updatePasswordRulesUI(regPw ? regPw.value : '');
  }
}

function joinCurrentUserToRoom(code, showNotice = true) {
  if (!currentUser) return;
  const phone = normalizePhone(currentUser.phone);
  const exists = state.members.find(
    m => normalizePhone(m.phone) === phone || m.name.toLowerCase() === currentUser.name.toLowerCase()
  );
  if (exists) {
    if (exists.name !== currentUser.name) exists.name = currentUser.name;
    saveState();
    renderAll();
    if (showNotice) showToast(`${currentUser.name} đã có mặt trong nhóm ${state.roomName}!`, 'dark');
    return;
  }
  state.members.push({
    id: 'm_' + Date.now(),
    name: currentUser.name,
    phone: currentUser.phone,
    email: currentUser.email || '',
    busyDays: [],
    qrImage: ''
  });
  state.schedule = buildSmartSchedule(state.members, state.tasks, state.aiOptimized);
  logHistory(`${currentUser.name} (${currentUser.phone}) đã tham gia phòng qua mã mời ${code || state.roomCode}.`);
  saveState();
  renderAll();
  showToast(`Chào mừng ${currentUser.name} đã tự động gia nhập ${state.roomName}!`, 'success');
}

function initAuthEvents() {
  initPasswordToggles();

  document.querySelectorAll('.auth-tab-btn').forEach(btn => {
    btn.onclick = () => switchAuthMode(btn.dataset.authMode);
  });

  const regPwInput = document.getElementById('regPassword');
  if (regPwInput) {
    regPwInput.oninput = (e) => updatePasswordRulesUI(e.target.value);
  }

  document.getElementById('openForgotBtn').onclick = () => {
    document.getElementById('forgotStep1').classList.remove('hidden');
    document.getElementById('forgotStep2').classList.add('hidden');
    switchAuthMode('forgot');
  };

  document.getElementById('backToLoginBtn').onclick = () => switchAuthMode('login');

  document.getElementById('loginForm').onsubmit = (e) => {
    e.preventDefault();
    const phone = normalizePhone(document.getElementById('loginPhone').value);
    const pass = document.getElementById('loginPassword').value;
    if (!accounts.length) {
      showToast('Chưa có tài khoản nào. Hãy chọn mục "Tạo tài khoản" để đăng ký!', 'error');
      return;
    }
    const found = accounts.find(a => normalizePhone(a.phone) === phone && a.password === pass);
    if (!found) {
      showToast('Sai số điện thoại hoặc mật khẩu.', 'error');
      if (typeof triggerShake === 'function') triggerShake(document.querySelector('#authScreen .auth-card'));
      return;
    }
    if (typeof lockFeedbackAdmin === 'function') lockFeedbackAdmin(false);
    currentUser = { phone: found.phone, name: found.name, email: found.email || '' };
    saveSession(currentUser);
    hideAuthScreen();
    renderAll();
    setTab(state.activeTab || 'dashboard');
    showToast(`Xin chào ${currentUser.name}!`, 'success');
  };

  document.getElementById('registerForm').onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById('regName').value.trim();
    const phone = normalizePhone(document.getElementById('regPhone').value);
    const pass = document.getElementById('regPassword').value;
    const confirm = document.getElementById('regConfirm').value;
    const email = document.getElementById('regEmail').value.trim();

    if (!name || name.length < 2) {
      showToast('Vui lòng nhập đầy đủ họ và tên của bạn.', 'error');
      document.getElementById('regName').focus();
      return;
    }
    if (!phone || phone.length < 9) {
      showToast('Vui lòng nhập số điện thoại hợp lệ.', 'error');
      document.getElementById('regPhone').focus();
      return;
    }

    const pwCheck = validateStrongPassword(pass);
    updatePasswordRulesUI(pass);
    if (!pwCheck.valid) {
      showToast(pwCheck.message, 'error');
      if (typeof triggerShake === 'function') triggerShake(document.getElementById('pwRulesBox'));
      document.getElementById('regPassword').focus();
      return;
    }

    if (pass !== confirm) {
      showToast('Mật khẩu xác nhận không khớp.', 'error');
      if (typeof triggerShake === 'function') triggerShake(document.getElementById('regConfirm'));
      document.getElementById('regConfirm').focus();
      return;
    }
    if (accounts.some(a => normalizePhone(a.phone) === phone)) {
      showToast('Số điện thoại này đã được đăng ký.', 'error');
      return;
    }

    const acc = { phone, password: pass, name, email };
    accounts.push(acc);
    saveAccounts(accounts);
    if (typeof lockFeedbackAdmin === 'function') lockFeedbackAdmin(false);
    currentUser = { phone, name, email };
    saveSession(currentUser);
    e.target.reset();
    updatePasswordRulesUI('');
    hideAuthScreen();
    renderAll();
    setTab('dashboard');
    showToast(`Tạo tài khoản thành công! Chào mừng ${name}.`, 'success');
    if (typeof triggerConfetti === 'function') triggerConfetti();
  };

  document.getElementById('sendOtpBtn').onclick = () => {
    const phone = normalizePhone(document.getElementById('forgotPhone').value);
    const found = accounts.find(a => normalizePhone(a.phone) === phone);
    if (!found) {
      showToast('Không tìm thấy tài khoản với số điện thoại này.', 'error');
      return;
    }
    pendingOtp = String(Math.floor(100000 + Math.random() * 900000));
    pendingOtpPhone = phone;
    document.getElementById('demoOtpValue').textContent = pendingOtp;
    document.getElementById('forgotStep1').classList.add('hidden');
    document.getElementById('forgotStep2').classList.remove('hidden');
    showToast('Đã tạo mã OTP khôi phục (hiển thị ngay trên màn hình).', 'dark');
  };

  document.getElementById('forgotStep2').onsubmit = (e) => {
    e.preventDefault();
    const otp = document.getElementById('forgotOtpInput').value.trim();
    const newPass = document.getElementById('forgotNewPass').value;
    if (otp !== pendingOtp) {
      showToast('Mã OTP không đúng.', 'error');
      if (typeof triggerShake === 'function') triggerShake(document.getElementById('forgotOtpInput'));
      return;
    }
    const pwCheck = validateStrongPassword(newPass);
    if (!pwCheck.valid) {
      showToast(pwCheck.message, 'error');
      document.getElementById('forgotNewPass').focus();
      return;
    }
    const acc = accounts.find(a => normalizePhone(a.phone) === pendingOtpPhone);
    if (acc) {
      acc.password = newPass;
      saveAccounts(accounts);
    }
    pendingOtp = null;
    pendingOtpPhone = null;
    e.target.reset();
    switchAuthMode('login');
    showToast('Đặt lại mật khẩu thành công! Bạn có thể đăng nhập lại.', 'success');
  };

  const doLogout = () => {
    currentUser = null;
    saveSession(null);
    showAuthScreen('login');
  };
  document.getElementById('logoutBtnDesktop').onclick = doLogout;
  document.getElementById('logoutBtnMobile').onclick = doLogout;
}
