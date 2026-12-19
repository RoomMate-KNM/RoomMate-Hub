/* ==========================================================================
   auth.js - Đăng nhập, Đăng ký (SHA-256 + xác thực SĐT/Email), Bảo mật tài khoản
   ========================================================================== */

let pendingResetPhone = null;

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

async function verifyAccountPassword(acc, plainPass) {
  if (!acc) return false;
  if (acc.passwordHash && acc.passwordSalt) {
    const computed = await hashSecretAsync(plainPass, acc.passwordSalt);
    return computed === acc.passwordHash;
  }
  // Seamless migration for legacy plaintext accounts
  if (typeof acc.password === 'string' && acc.password === plainPass) {
    const salt = generateSalt(16);
    acc.passwordSalt = salt;
    acc.passwordHash = await hashSecretAsync(plainPass, salt);
    delete acc.password;
    saveAccounts(accounts);
    return true;
  }
  return false;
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
    notice.innerHTML = `Bạn mở link mời phòng mã <strong>${escapeHtml(invCode)}</strong>. Lưu ý: ứng dụng đang lưu dữ liệu cục bộ trên trình duyệt — chỉ tham gia được nếu phòng này có sẵn trên cùng thiết bị.`;
  } else {
    notice.classList.add('hidden');
  }
  if (window.lucide) lucide.createIcons();
}

function hideAuthScreen() {
  document.body.classList.remove('auth-locked');
  resetAllPasswordVisibility();
  state = loadStateForUser(currentUser);
  applyTheme();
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
  if (!currentUser) return false;
  const targetCode = String(code || '').trim().toUpperCase();
  if (!targetCode) {
    if (showNotice) showToast('Vui lòng nhập mã phòng hợp lệ.', 'error');
    return false;
  }

  const rooms = loadRoomsMap();
  if (!rooms[targetCode]) {
    if (showNotice) {
      showToast(`Mã phòng "${targetCode}" không tồn tại trên trình duyệt này (dữ liệu đang lưu cục bộ theo từng thiết bị).`, 'error');
    }
    return false;
  }

  // Switch active room to targetCode
  state = normalizeRoomState(rooms[targetCode], currentUser);
  currentUser.roomCode = targetCode;
  const myPhone = normalizePhone(currentUser.phone);
  const myId = currentUser.id || myPhone;
  const acc = accounts.find(a => (currentUser.id && a.id === currentUser.id) || normalizePhone(a.phone) === myPhone);
  if (acc) {
    acc.roomCode = targetCode;
    saveAccounts(accounts);
  }
  saveSession(currentUser);

  const exists = state.members.find(
    m => (m.userId && m.userId === myId) || (myPhone && normalizePhone(m.phone) === myPhone)
  );
  if (exists) {
    if (exists.name !== currentUser.name) exists.name = currentUser.name;
    saveState();
    applyTheme();
    renderAll();
    if (showNotice) showToast(`${currentUser.name} đã có mặt trong nhóm ${state.roomName} (${targetCode})!`, 'dark');
    return true;
  }

  state.members.push({
    id: 'm_' + Date.now(),
    userId: myId,
    name: currentUser.name,
    phone: currentUser.phone,
    email: currentUser.email || '',
    busyDays: [],
    qrImage: ''
  });
  if (typeof syncScheduleAfterChange === 'function') {
    syncScheduleAfterChange();
  }
  logHistory(`${currentUser.name} (${currentUser.phone}) đã tham gia phòng qua mã mời ${targetCode}.`);
  saveState();
  applyTheme();
  renderAll();
  showToast(`Chào mừng ${currentUser.name} đã gia nhập ${state.roomName}!`, 'success');
  return true;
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
    pendingResetPhone = null;
    switchAuthMode('forgot');
  };

  document.getElementById('backToLoginBtn').onclick = () => switchAuthMode('login');

  document.getElementById('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const rawPhone = document.getElementById('loginPhone').value;
    const pass = document.getElementById('loginPassword').value;
    if (!isValidVietnamPhone(rawPhone)) {
      showToast('Số điện thoại không hợp lệ (chỉ nhập 9–11 chữ số, không chứa chữ cái).', 'error');
      return;
    }
    const phone = normalizePhone(rawPhone);
    if (!accounts.length) {
      showToast('Chưa có tài khoản nào. Hãy chọn mục "Tạo tài khoản" để đăng ký!', 'error');
      return;
    }
    const found = accounts.find(a => normalizePhone(a.phone) === phone);
    const ok = found ? await verifyAccountPassword(found, pass) : false;
    if (!ok) {
      showToast('Sai số điện thoại hoặc mật khẩu.', 'error');
      if (typeof triggerShake === 'function') triggerShake(document.querySelector('#authScreen .auth-card'));
      return;
    }
    if (typeof lockFeedbackAdmin === 'function') lockFeedbackAdmin(false);
    if (!found.id) {
      found.id = 'u_' + Date.now();
      saveAccounts(accounts);
    }
    currentUser = {
      id: found.id,
      phone: found.phone,
      name: found.name,
      email: found.email || '',
      roomCode: found.roomCode || ''
    };
    saveSession(currentUser);
    hideAuthScreen();
    renderAll();
    setTab(state.activeTab || 'dashboard');
    showToast(`Xin chào ${currentUser.name}!`, 'success');
  };

  document.getElementById('registerForm').onsubmit = async (e) => {
    e.preventDefault();
    const name = document.getElementById('regName').value.trim();
    const rawPhone = document.getElementById('regPhone').value.trim();
    const pass = document.getElementById('regPassword').value;
    const confirm = document.getElementById('regConfirm').value;
    const email = document.getElementById('regEmail').value.trim();

    if (!name || name.length < 2) {
      showToast('Vui lòng nhập đầy đủ họ và tên của bạn.', 'error');
      document.getElementById('regName').focus();
      return;
    }
    if (!isValidVietnamPhone(rawPhone)) {
      showToast('Số điện thoại không hợp lệ (chỉ gồm 9–11 chữ số bắt đầu bằng 0 hoặc +84, không chứa chữ cái).', 'error');
      document.getElementById('regPhone').focus();
      return;
    }
    if (email && !isValidEmail(email)) {
      showToast('Địa chỉ Email không đúng định dạng (VD: ten@gmail.com).', 'error');
      document.getElementById('regEmail').focus();
      return;
    }

    const phone = normalizePhone(rawPhone);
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

    const salt = generateSalt(16);
    const passwordHash = await hashSecretAsync(pass, salt);
    const userId = 'u_' + Date.now();
    const acc = { id: userId, phone, passwordHash, passwordSalt: salt, name, email, roomCode: '' };
    accounts.push(acc);
    if (!saveAccounts(accounts)) {
      accounts.pop();
      return;
    }
    if (typeof lockFeedbackAdmin === 'function') lockFeedbackAdmin(false);
    currentUser = { id: userId, phone, name, email, roomCode: '' };
    saveSession(currentUser);
    e.target.reset();
    updatePasswordRulesUI('');
    hideAuthScreen();
    renderAll();
    setTab('dashboard');
    showToast(`Tạo tài khoản thành công! Đã tạo phòng riêng cho ${name}.`, 'success');
    if (typeof triggerConfetti === 'function') triggerConfetti();
  };

  // Secure local password recovery: requires verifying registered Email OR Room Code (no fake on-screen OTP)
  document.getElementById('sendOtpBtn').onclick = () => {
    const rawPhone = document.getElementById('forgotPhone').value;
    if (!isValidVietnamPhone(rawPhone)) {
      showToast('Vui lòng nhập số điện thoại hợp lệ.', 'error');
      return;
    }
    const phone = normalizePhone(rawPhone);
    const found = accounts.find(a => normalizePhone(a.phone) === phone);
    if (!found) {
      showToast('Không tìm thấy tài khoản với số điện thoại này.', 'error');
      return;
    }
    pendingResetPhone = phone;
    document.getElementById('forgotStep1').classList.add('hidden');
    document.getElementById('forgotStep2').classList.remove('hidden');
  };

  document.getElementById('forgotStep2').onsubmit = async (e) => {
    e.preventDefault();
    const verifyVal = (document.getElementById('forgotOtpInput').value || '').trim();
    const newPass = document.getElementById('forgotNewPass').value;
    const acc = accounts.find(a => normalizePhone(a.phone) === pendingResetPhone);
    if (!acc) {
      showToast('Phiên khôi phục không hợp lệ.', 'error');
      return;
    }
    const matchEmail = acc.email && verifyVal.toLowerCase() === acc.email.trim().toLowerCase();
    const matchRoom = acc.roomCode && verifyVal.toUpperCase() === acc.roomCode.toUpperCase();
    if (!matchEmail && !matchRoom) {
      showToast('Email đăng ký hoặc Mã phòng không khớp. Không thể đặt lại mật khẩu.', 'error');
      if (typeof triggerShake === 'function') triggerShake(document.getElementById('forgotOtpInput'));
      return;
    }
    const pwCheck = validateStrongPassword(newPass);
    if (!pwCheck.valid) {
      showToast(pwCheck.message, 'error');
      document.getElementById('forgotNewPass').focus();
      return;
    }
    const salt = generateSalt(16);
    acc.passwordSalt = salt;
    acc.passwordHash = await hashSecretAsync(newPass, salt);
    delete acc.password;
    saveAccounts(accounts);
    pendingResetPhone = null;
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
