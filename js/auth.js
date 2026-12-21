/* ==========================================================================
   auth.js - Đăng nhập, Đăng ký (SHA-256 + xác thực SĐT/Email), Bảo mật tài khoản
   ========================================================================== */

let pendingResetPhone = null;
let verifiedRegEmail = '';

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
  if (typeof resetAIChatBox === 'function') resetAIChatBox();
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

async function saveRoomToCloud(roomState) {
  const url = (typeof APPS_SCRIPT_URL !== 'undefined' ? APPS_SCRIPT_URL : '').trim();
  if (!url || !roomState || !roomState.roomCode) return false;
  try {
    const secret = (typeof APPS_SCRIPT_SECRET !== 'undefined' ? String(APPS_SCRIPT_SECRET || '') : '').trim();
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        event: 'save_room',
        secret,
        roomCode: roomState.roomCode,
        roomName: roomState.roomName,
        paymentDueDay: roomState.paymentDueDay || 5,
        monthlyBudget: roomState.monthlyBudget || 1500000,
        ownerMemberId: roomState.ownerMemberId || (roomState.members && roomState.members[0] ? roomState.members[0].id : ''),
        members: (roomState.members || []).map(m => ({
          id: m.id,
          userId: m.userId || '',
          name: m.name,
          phone: m.phone || '',
          email: m.email || '',
          busyDays: m.busyDays || []
        }))
      })
    });
    const data = await res.json();
    return !!data.ok;
  } catch (e) {
    return false;
  }
}

async function fetchRoomFromCloud(code) {
  const url = (typeof APPS_SCRIPT_URL !== 'undefined' ? APPS_SCRIPT_URL : '').trim();
  if (!url || !code) return null;
  try {
    const secret = (typeof APPS_SCRIPT_SECRET !== 'undefined' ? String(APPS_SCRIPT_SECRET || '') : '').trim();
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        event: 'get_room',
        secret,
        roomCode: code
      })
    });
    const data = await res.json();
    return (data && data.ok && data.room) ? data.room : null;
  } catch (e) {
    return null;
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
    if (showNotice) showToast(`Đang tìm mã phòng "${targetCode}" trên Google Sheet...`, 'dark');
    fetchRoomFromCloud(targetCode).then(cloudRoom => {
      if (!cloudRoom) {
        if (showNotice) {
          showToast(`Mã phòng "${targetCode}" chưa có trên Google Sheet. Hãy nhờ chủ phòng bấm "Mời QR" trước.`, 'error');
        }
        return;
      }
      const nextRooms = loadRoomsMap();
      const imported = createDefaultState(null, targetCode);
      imported.roomName = cloudRoom.roomName || 'Phòng của tôi';
      imported.paymentDueDay = cloudRoom.paymentDueDay || 5;
      if (cloudRoom.monthlyBudget) imported.monthlyBudget = Number(cloudRoom.monthlyBudget) || 1500000;
      imported.members = Array.isArray(cloudRoom.members) ? cloudRoom.members : [];
      const cloudOwner = (cloudRoom.ownerMemberId && imported.members.find(m => m.id === cloudRoom.ownerMemberId))
        || imported.members[0]
        || null;
      if (cloudOwner) {
        imported.ownerMemberId = cloudOwner.id;
        if (cloudOwner.phone) imported.feedbackAdmin.ownerPhone = normalizePhone(cloudOwner.phone);
        if (cloudOwner.email) imported.feedbackAdmin.ownerEmail = cloudOwner.email;
      }
      nextRooms[targetCode] = imported;
      saveRoomsMap(nextRooms);
      if (joinCurrentUserToRoom(targetCode, showNotice)) {
        const joinInp = document.getElementById('joinCodeInput');
        if (joinInp) joinInp.value = '';
        if (typeof closeModal === 'function') closeModal('inviteModal');
      }
    });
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
    id: generateUid('m'),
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

  const regPhoneInput = document.getElementById('regPhone');
  const regEmailInput = document.getElementById('regEmail');
  const regSendOtpBtn = document.getElementById('regSendEmailOtpBtn');
  const regOtpRow = document.getElementById('regEmailOtpRow');
  const regOtpInput = document.getElementById('regEmailOtpInput');
  const regConfirmOtpBtn = document.getElementById('regConfirmEmailOtpBtn');

  const updateRegPhoneLive = () => {
    if (!regPhoneInput) return;
    const res = inspectVietnamPhone(regPhoneInput.value, {
      existingPhones: accounts.map(a => a.phone),
      duplicateMessage: 'Số điện thoại này đã được đăng ký tài khoản.'
    });
    const zaloLink = res.valid
      ? `<a href="https://zalo.me/${escapeHtml(res.normalized)}" target="_blank" rel="noopener" class="underline font-semibold text-brand-700">Thử mở Zalo</a>`
      : '';
    renderFieldFeedback('regPhoneFeedback', res, {
      okText: res.carrier ? `Đầu số ${res.carrier} hợp lệ.` : 'Số điện thoại hợp lệ.',
      extraHtml: zaloLink
    });
  };

  const updateRegEmailLive = () => {
    if (!regEmailInput) return;
    const raw = regEmailInput.value.trim();
    const res = inspectEmailAddress(raw, {
      existingEmails: accounts.map(a => a.email).filter(Boolean),
      duplicateMessage: 'Email này đã được đăng ký cho tài khoản khác.'
    });
    if (verifiedRegEmail && verifiedRegEmail !== res.normalized) {
      verifiedRegEmail = '';
    }
    const isVerified = res.valid && verifiedRegEmail && verifiedRegEmail === res.normalized;
    const hasAppsScript = typeof getActiveAppsScriptUrl === 'function' && !!getActiveAppsScriptUrl();
    if (regSendOtpBtn) {
      regSendOtpBtn.classList.toggle('hidden', !res.valid || isVerified || !hasAppsScript);
    }
    if (isVerified && regOtpRow) regOtpRow.classList.add('hidden');
    renderFieldFeedback('regEmailFeedback', res, {
      okText: isVerified
        ? 'Đã xác minh Gmail tồn tại!'
        : (res.message + (hasAppsScript ? '' : ' (Gắn APPS_SCRIPT_URL để bật gửi mã OTP thật)')),
      onApplySuggestion: (fixed) => {
        regEmailInput.value = fixed;
        updateRegEmailLive();
      }
    });
  };

  if (regPhoneInput) regPhoneInput.oninput = updateRegPhoneLive;
  if (regEmailInput) regEmailInput.oninput = updateRegEmailLive;

  if (regSendOtpBtn) {
    regSendOtpBtn.onclick = async () => {
      const email = regEmailInput.value.trim().toLowerCase();
      const name = (document.getElementById('regName')?.value || '').trim() || 'bạn';
      regSendOtpBtn.disabled = true;
      regSendOtpBtn.textContent = 'Đang gửi...';
      const resp = await callEmailOtpApi({ event: 'send_email_otp', email, name, purpose: 'Đăng ký tài khoản RoomMate Hub' });
      regSendOtpBtn.disabled = false;
      regSendOtpBtn.textContent = 'Gửi lại';
      if (resp.ok) {
        regOtpRow.classList.remove('hidden');
        regOtpInput.focus();
        showToast(`Đã gửi mã xác minh 6 số tới ${email}. Hãy kiểm tra hộp thư!`, 'success');
      } else {
        showToast(resp.error || 'Không gửi được mã xác minh Email.', 'error');
      }
    };
  }

  if (regConfirmOtpBtn) {
    regConfirmOtpBtn.onclick = async () => {
      const email = regEmailInput.value.trim().toLowerCase();
      const code = (regOtpInput.value || '').trim();
      if (!/^\d{6}$/.test(code)) {
        showToast('Vui lòng nhập đủ 6 chữ số OTP từ Gmail.', 'error');
        return;
      }
      regConfirmOtpBtn.disabled = true;
      regConfirmOtpBtn.textContent = 'Kiểm tra...';
      const resp = await callEmailOtpApi({ event: 'verify_email_otp', email, code });
      regConfirmOtpBtn.disabled = false;
      regConfirmOtpBtn.textContent = 'Xác nhận mã';
      if (resp.ok && resp.verified) {
        verifiedRegEmail = email;
        regOtpRow.classList.add('hidden');
        regOtpInput.value = '';
        updateRegEmailLive();
        showToast('Xác minh Gmail thành công!', 'success');
      } else {
        showToast(resp.error || 'Mã OTP không đúng hoặc đã hết hạn.', 'error');
      }
    };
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
    const loginPhoneCheck = inspectVietnamPhone(rawPhone);
    if (!loginPhoneCheck.valid) {
      showToast(loginPhoneCheck.message || 'Số điện thoại di động Việt Nam phải gồm đúng 10 chữ số hợp lệ.', 'error');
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
      found.id = generateUid('u');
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
    if (typeof recordAdminLoginEvent === 'function') recordAdminLoginEvent(currentUser, 'Đăng nhập');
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
    const phoneCheck = inspectVietnamPhone(rawPhone, {
      existingPhones: accounts.map(a => a.phone),
      duplicateMessage: 'Số điện thoại này đã được đăng ký.'
    });
    updateRegPhoneLive();
    if (!phoneCheck.valid) {
      showToast(phoneCheck.message || 'Số điện thoại không hợp lệ.', 'error');
      document.getElementById('regPhone').focus();
      return;
    }
    let normalizedEmail = '';
    if (email) {
      const emailCheck = inspectEmailAddress(email, {
        existingEmails: accounts.map(a => a.email).filter(Boolean),
        duplicateMessage: 'Email này đã được đăng ký cho tài khoản khác.'
      });
      updateRegEmailLive();
      if (!emailCheck.valid) {
        showToast(emailCheck.suggestion ? `${emailCheck.message} Ý bạn là ${emailCheck.suggestion}?` : emailCheck.message, 'error');
        document.getElementById('regEmail').focus();
        return;
      }
      normalizedEmail = emailCheck.normalized;
    }

    const phone = phoneCheck.normalized;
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
    const userId = generateUid('u');
    const emailVerified = !!(normalizedEmail && verifiedRegEmail === normalizedEmail);
    const acc = { id: userId, phone, passwordHash, passwordSalt: salt, name, email: normalizedEmail, emailVerified, roomCode: '' };
    accounts.push(acc);
    if (!saveAccounts(accounts)) {
      accounts.pop();
      return;
    }
    if (typeof lockFeedbackAdmin === 'function') lockFeedbackAdmin(false);
    currentUser = { id: userId, phone, name, email: normalizedEmail, emailVerified, roomCode: '' };
    saveSession(currentUser);
    verifiedRegEmail = '';
    e.target.reset();
    updatePasswordRulesUI('');
    updateRegPhoneLive();
    updateRegEmailLive();
    hideAuthScreen();
    if (typeof recordAdminLoginEvent === 'function') recordAdminLoginEvent(currentUser, 'Đăng ký');
    renderAll();
    setTab('dashboard');
    showToast(`Tạo tài khoản thành công! Đã tạo phòng riêng cho ${name}.`, 'success');
    if (typeof triggerConfetti === 'function') triggerConfetti();
  };

  // Secure password recovery: NEVER allow shared roomCode-only reset (prevents roommate account takeover)
  let pendingResetNeedsOtp = false;
  let pendingResetOtpVerified = false;
  document.getElementById('sendOtpBtn').onclick = async () => {
    const rawInput = (document.getElementById('forgotPhone').value || '').trim();
    if (!rawInput) {
      showToast('Vui lòng nhập số điện thoại hoặc Gmail đã đăng ký.', 'error');
      return;
    }
    const isEmailInput = rawInput.includes('@');
    let found = null;
    if (isEmailInput) {
      const normalizedEmail = rawInput.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizedEmail)) {
        showToast('Địa chỉ Gmail không hợp lệ.', 'error');
        return;
      }
      found = accounts.find(a => (a.email || '').trim().toLowerCase() === normalizedEmail);
      if (!found) {
        showToast('Không tìm thấy tài khoản với Gmail này.', 'error');
        return;
      }
    } else {
      if (!isValidVietnamPhone(rawInput)) {
        showToast('Vui lòng nhập số điện thoại hoặc Gmail hợp lệ.', 'error');
        return;
      }
      const phone = normalizePhone(rawInput);
      found = accounts.find(a => normalizePhone(a.phone) === phone);
      if (!found) {
        showToast('Không tìm thấy tài khoản với số điện thoại này.', 'error');
        return;
      }
    }
    if (!found.email) {
      showToast('Tài khoản này chưa gắn Email nên không hỗ trợ khôi phục tự động (không dùng Mã phòng chung để tránh bị chiếm tài khoản).', 'error');
      return;
    }
    pendingResetPhone = normalizePhone(found.phone);
    pendingResetNeedsOtp = false;
    pendingResetOtpVerified = false;
    const hintEl = document.getElementById('forgotStep2Hint');
    const otpInput = document.getElementById('forgotOtpInput');
    const hasAppsScript = typeof getActiveAppsScriptUrl === 'function' && !!getActiveAppsScriptUrl();

    if (hasAppsScript) {
      const btn = document.getElementById('sendOtpBtn');
      btn.disabled = true;
      btn.textContent = 'Đang gửi mã OTP...';
      const resp = await callEmailOtpApi({
        event: 'send_email_otp',
        email: found.email,
        name: found.name || 'bạn',
        purpose: 'Khôi phục mật khẩu RoomMate Hub'
      });
      btn.disabled = false;
      btn.textContent = 'Tiếp tục xác minh';
      if (!resp.ok) {
        showToast(resp.error || 'Không gửi được mã OTP về Gmail. Vui lòng thử lại.', 'error');
        return;
      }
      pendingResetNeedsOtp = true;
      if (hintEl) hintEl.innerHTML = `Đã gửi <strong>mã OTP 6 số</strong> tới Gmail đã đăng ký của tài khoản này. Nhập mã OTP bên dưới để đặt lại mật khẩu.`;
      if (otpInput) otpInput.placeholder = 'Nhập mã OTP 6 số từ Gmail';
      showToast('Đã gửi mã OTP 6 số về Gmail đăng ký!', 'success');
    } else {
      if (hintEl) hintEl.innerHTML = `Chế độ cục bộ: nhập chính xác <strong>Email đã đăng ký</strong> của tài khoản này để xác minh (không chấp nhận Mã phòng dùng chung).`;
      if (otpInput) otpInput.placeholder = 'Nhập Email đã đăng ký của tài khoản';
    }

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
    const pwCheck = validateStrongPassword(newPass);
    if (!pwCheck.valid) {
      showToast(pwCheck.message, 'error');
      document.getElementById('forgotNewPass').focus();
      return;
    }
    if (pendingResetNeedsOtp && !pendingResetOtpVerified) {
      if (!/^\d{6}$/.test(verifyVal)) {
        showToast('Vui lòng nhập đủ 6 chữ số OTP từ Gmail.', 'error');
        if (typeof triggerShake === 'function') triggerShake(document.getElementById('forgotOtpInput'));
        return;
      }
      const resp = await callEmailOtpApi({ event: 'verify_email_otp', email: acc.email, code: verifyVal });
      if (!resp.ok || !resp.verified) {
        showToast(resp.error || 'Mã OTP không đúng hoặc đã hết hạn.', 'error');
        if (typeof triggerShake === 'function') triggerShake(document.getElementById('forgotOtpInput'));
        return;
      }
      pendingResetOtpVerified = true;
    } else if (!pendingResetNeedsOtp) {
      const matchEmail = acc.email && verifyVal.toLowerCase() === acc.email.trim().toLowerCase();
      if (!matchEmail) {
        showToast('Email đã đăng ký không khớp. Không thể đặt lại mật khẩu.', 'error');
        if (typeof triggerShake === 'function') triggerShake(document.getElementById('forgotOtpInput'));
        return;
      }
    }
    const salt = generateSalt(16);
    acc.passwordSalt = salt;
    acc.passwordHash = await hashSecretAsync(newPass, salt);
    delete acc.password;
    saveAccounts(accounts);
    pendingResetPhone = null;
    pendingResetNeedsOtp = false;
    pendingResetOtpVerified = false;
    e.target.reset();
    switchAuthMode('login');
    showToast('Đặt lại mật khẩu thành công! Bạn có thể đăng nhập lại.', 'success');
  };

  const doLogout = () => {
    currentUser = null;
    saveSession(null);
    if (typeof resetAIChatBox === 'function') resetAIChatBox();
    showAuthScreen('login');
  };
  document.getElementById('logoutBtnDesktop').onclick = doLogout;
  document.getElementById('logoutBtnMobile').onclick = doLogout;
}
