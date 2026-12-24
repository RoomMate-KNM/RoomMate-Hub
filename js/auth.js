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
    notice.innerHTML = `Bạn mở link mời phòng mã <strong>${escapeHtml(invCode)}</strong>. Đăng nhập hoặc tạo tài khoản để tham gia và tự động đồng bộ dữ liệu phòng qua Google Sheet.`;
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

async function callCloudAuthApi(payload) {
  const url = (typeof getActiveAppsScriptUrl === 'function'
    ? getActiveAppsScriptUrl()
    : (typeof APPS_SCRIPT_URL !== 'undefined' ? APPS_SCRIPT_URL : '')
  ).trim();
  if (!url) return { ok: false, offline: true, error: 'Chưa cấu hình APPS_SCRIPT_URL.' };
  const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 18000) : null;
  try {
    const secret = (typeof APPS_SCRIPT_SECRET !== 'undefined' ? String(APPS_SCRIPT_SECRET || '') : '').trim();
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      signal: ctrl ? ctrl.signal : undefined,
      body: JSON.stringify({ ...payload, secret, sessionToken: (payload && payload.sessionToken) || (typeof currentUser !== 'undefined' && currentUser && currentUser.sessionToken) || '' })
    });
    const data = await res.json().catch(() => ({}));
    return data && typeof data === 'object' ? data : { ok: false, error: 'Phản hồi máy chủ không hợp lệ.' };
  } catch (e) {
    const isTimeout = e && e.name === 'AbortError';
    return { ok: false, offline: true, error: isTimeout ? 'Máy chủ phản hồi quá lâu (hết thời gian chờ). Vui lòng thử lại.' : 'Không kết nối được tới máy chủ đồng bộ.' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function buildCompactCloudRoomPayload(roomState) {
  if (!roomState || typeof roomState !== 'object') return null;
  return {
    ...roomState,
    members: (roomState.members || []).map(m => {
      const rawQr = typeof m.qrImage === 'string' ? m.qrImage.trim() : '';
      const safeQr = (rawQr.startsWith('data:image/') && rawQr.length <= 220000) ? rawQr : '';
      return {
        id: m.id,
        userId: m.userId || '',
        name: m.name,
        phone: m.phone || '',
        email: m.email || '',
        busyDays: Array.isArray(m.busyDays) ? m.busyDays : [],
        qrImage: safeQr
      };
    }),
    theme: undefined
  };
}

async function saveRoomToCloud(roomState, opts = {}) {
  if (!roomState || !roomState.roomCode) return { ok: false };
  const compact = buildCompactCloudRoomPayload(roomState);
  const data = await callCloudAuthApi({
    event: 'save_room',
    roomCode: roomState.roomCode,
    roomName: roomState.roomName,
    paymentDueDay: roomState.paymentDueDay || 5,
    monthlyBudget: roomState.monthlyBudget || 1500000,
    ownerMemberId: roomState.ownerMemberId || (roomState.members && roomState.members[0] ? roomState.members[0].id : ''),
    baseVersion: Number(roomState.version || 0),
    updatedBy: (currentUser && (currentUser.name || currentUser.phone)) || '',
    deletedIds: Array.isArray(opts.deletedIds) ? opts.deletedIds : [],
    forceReplace: !!opts.forceReplace,
    members: compact.members,
    roomState: compact
  });
  return data;
}

async function fetchRoomFromCloud(code, sinceVersion = 0, opts = {}) {
  if (!code) return opts.returnMeta ? { ok: false } : null;
  const data = await callCloudAuthApi({
    event: 'get_room',
    roomCode: code,
    sinceVersion: Number(sinceVersion || 0)
  });
  if (opts.returnMeta) return data;
  return (data && data.ok && data.room) ? data.room : null;
}

function syncUserRoomCodeToCloud(user) {
  if (!user || !user.roomCode) return;
  callCloudAuthApi({
    event: 'update_user_room',
    userId: user.id || '',
    phone: user.phone || '',
    roomCode: user.roomCode
  });
}

async function reviewJoinRequestOnCloud(requestId, action) {
  if (!currentUser || !state || !state.roomCode) return { ok: false, error: 'Chưa xác định phòng.' };
  const res = await callCloudAuthApi({
    event: 'review_join_request',
    roomCode: state.roomCode,
    requestId,
    action,
    actor: {
      userId: currentUser.id || '',
      phone: currentUser.phone || '',
      name: currentUser.name || ''
    }
  });
  if (res && res.ok && res.room && typeof applyCloudRoomToLocal === 'function') {
    applyCloudRoomToLocal(res.room, { preserveUiState: true });
    if (typeof syncScheduleAfterChange === 'function' && action === 'approve') {
      syncScheduleAfterChange();
      saveState();
    }
    renderAll();
    if (typeof renderMembersModal === 'function') renderMembersModal();
  }
  return res;
}

function finalizeSwitchToApprovedRoom(cloudRoom, targetCode, showNotice) {
  const myPhone = normalizePhone(currentUser.phone);
  const myId = currentUser.id || myPhone;
  delete currentUser.pendingJoinRoomCode;
  currentUser.roomCode = targetCode;
  const acc = accounts.find(a => (currentUser.id && a.id === currentUser.id) || normalizePhone(a.phone) === myPhone);
  if (acc) {
    acc.roomCode = targetCode;
    saveAccounts(accounts);
  }
  saveSession(currentUser);
  syncUserRoomCodeToCloud(currentUser);
  if (typeof applyCloudRoomToLocal === 'function') {
    applyCloudRoomToLocal(cloudRoom, { preserveUiState: false });
  } else {
    state = normalizeRoomState(cloudRoom, currentUser);
  }
  applyTheme();
  renderAll();
  const joinInp = document.getElementById('joinCodeInput');
  if (joinInp) joinInp.value = '';
  if (typeof closeModal === 'function') closeModal('inviteModal');
  if (showNotice) showToast(`Chào mừng ${currentUser.name} đã vào phòng ${state.roomName} (${targetCode})!`, 'success');
  return true;
}

function joinCurrentUserToRoom(code, showNotice = true) {
  if (!currentUser) return false;
  const targetCode = String(code || '').trim().toUpperCase();
  if (!targetCode) {
    if (showNotice) showToast('Vui lòng nhập mã phòng hợp lệ.', 'error');
    return false;
  }

  const myPhone = normalizePhone(currentUser.phone);
  const myId = currentUser.id || myPhone;
  const rooms = loadRoomsMap();
  const localRoom = rooms[targetCode];
  const alreadyLocalMember = !!(localRoom && Array.isArray(localRoom.members) && localRoom.members.some(
    m => (m.userId && m.userId === myId) || (myPhone && normalizePhone(m.phone) === myPhone)
  ));

  // Nếu người dùng đã là thành viên phòng này sẵn -> chuyển phòng ngay
  if (alreadyLocalMember) {
    finalizeSwitchToApprovedRoom(localRoom, targetCode, showNotice);
    return true;
  }

  // Luồng trực tuyến qua Supabase/Apps Script: gửi yêu cầu chờ Chủ phòng / Phó phòng duyệt
  if (showNotice) showToast(`Đang gửi yêu cầu tham gia phòng "${targetCode}"...`, 'dark');
  callCloudAuthApi({
    event: 'request_join_room',
    roomCode: targetCode,
    user: {
      id: myId,
      name: currentUser.name,
      phone: currentUser.phone,
      email: currentUser.email || ''
    }
  }).then(res => {
    if (res && res.ok) {
      if (res.status === 'already_member' || res.status === 'joined') {
        finalizeSwitchToApprovedRoom(res.room, targetCode, showNotice);
        return;
      }
      if (res.status === 'pending') {
        currentUser.pendingJoinRoomCode = targetCode;
        saveSession(currentUser);
        renderPendingJoinStatusBanner();
        const joinInp = document.getElementById('joinCodeInput');
        if (joinInp) joinInp.value = '';
        if (typeof closeModal === 'function') closeModal('inviteModal');
        showToast(
          res.alreadyRequested
            ? `Bạn đã gửi yêu cầu vào phòng ${res.roomName || targetCode} rồi. Vui lòng chờ Chủ phòng hoặc Phó phòng duyệt!`
            : `Đã gửi yêu cầu vào phòng ${res.roomName || targetCode}! Vui lòng chờ Chủ phòng hoặc Phó phòng duyệt.`,
          'success'
        );
        return;
      }
    }

    // Fallback cục bộ nếu mất mạng và phòng có sẵn trên cùng thiết bị
    if (res && res.offline && localRoom) {
      if (localRoom.requireJoinApproval !== false) {
        if (!Array.isArray(localRoom.joinRequests)) localRoom.joinRequests = [];
        if (!localRoom.joinRequests.some(r => (r.userId === myId) || (myPhone && normalizePhone(r.phone) === myPhone))) {
          localRoom.joinRequests.unshift({
            id: generateUid('jr'),
            userId: myId,
            name: currentUser.name,
            phone: currentUser.phone,
            email: currentUser.email || '',
            requestedAt: 'Vừa gửi',
            status: 'pending'
          });
          rooms[targetCode] = localRoom;
          saveRoomsMap(rooms);
        }
        showToast(`Đã gửi yêu cầu vào phòng ${localRoom.roomName} — đang chờ Chủ phòng/Phó phòng duyệt.`, 'success');
        return;
      }
      localRoom.members.push({
        id: generateUid('m'),
        userId: myId,
        name: currentUser.name,
        phone: currentUser.phone,
        email: currentUser.email || '',
        busyDays: [],
        qrImage: ''
      });
      finalizeSwitchToApprovedRoom(localRoom, targetCode, showNotice);
      return;
    }

    if (showNotice) {
      showToast((res && res.error) || `Không tìm thấy mã phòng "${targetCode}". Hãy nhờ chủ phòng mở "Mời QR" trước.`, 'error');
    }
  });
  return false;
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
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const origBtnText = submitBtn ? submitBtn.textContent : '';
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Đang đăng nhập...'; }

    let loggedUser = null;
    try {
      const cloudRes = await callCloudAuthApi({ event: 'login_user', phone, password: pass });
      if (cloudRes && cloudRes.ok && cloudRes.user) {
        loggedUser = { ...cloudRes.user, sessionToken: cloudRes.sessionToken || '' };
        // Đồng bộ cache cục bộ để máy này có thể đăng nhập nhanh kể cả khi mất mạng tạm thời
        const localIdx = accounts.findIndex(a => normalizePhone(a.phone) === phone);
        const salt = generateSalt(16);
        const pHash = await hashSecretAsync(pass, salt);
        const cachedAcc = {
          id: loggedUser.id || generateUid('u'),
          phone: loggedUser.phone || phone,
          name: loggedUser.name || 'Thành viên',
          email: loggedUser.email || '',
          emailVerified: !!loggedUser.emailVerified,
          roomCode: loggedUser.roomCode || '',
          passwordHash: pHash,
          passwordSalt: salt
        };
        if (localIdx !== -1) accounts[localIdx] = { ...accounts[localIdx], ...cachedAcc };
        else accounts.push(cachedAcc);
        saveAccounts(accounts);
      } else if (cloudRes && cloudRes.code === 'wrong_password') {
        showToast('Sai số điện thoại hoặc mật khẩu.', 'error');
        if (typeof triggerShake === 'function') triggerShake(document.querySelector('#authScreen .auth-card'));
        return;
      } else {
        // Fallback cục bộ khi mất mạng hoặc tài khoản cũ tạo trước khi bật Google Sheet Users
        const found = accounts.find(a => normalizePhone(a.phone) === phone);
        const ok = found ? await verifyAccountPassword(found, pass) : false;
        if (!ok) {
          showToast(accounts.length ? 'Sai số điện thoại hoặc mật khẩu.' : 'Sai số điện thoại/mật khẩu hoặc chưa có tài khoản trên hệ thống.', 'error');
          if (typeof triggerShake === 'function') triggerShake(document.querySelector('#authScreen .auth-card'));
          return;
        }
        if (!found.id) {
          found.id = generateUid('u');
          saveAccounts(accounts);
        }
        loggedUser = {
          id: found.id,
          phone: found.phone,
          name: found.name,
          email: found.email || '',
          emailVerified: !!found.emailVerified,
          roomCode: found.roomCode || ''
        };
        // Tự động sao lưu tài khoản cũ lên Google Sheet Users nếu đang có mạng
        if (cloudRes && !cloudRes.offline && found.passwordHash && found.passwordSalt) {
          callCloudAuthApi({
            event: 'register_user',
            upsertIfMissing: true,
            id: found.id,
            name: found.name,
            phone: found.phone,
            email: found.email || '',
            emailVerified: !!found.emailVerified,
            roomCode: found.roomCode || '',
            passwordHash: found.passwordHash,
            passwordSalt: found.passwordSalt
          });
        }
      }

      if (typeof lockFeedbackAdmin === 'function') lockFeedbackAdmin(false);
      currentUser = {
        id: loggedUser.id,
        phone: loggedUser.phone,
        name: loggedUser.name,
        email: loggedUser.email || '',
        emailVerified: !!loggedUser.emailVerified,
        roomCode: loggedUser.roomCode || '',
        sessionToken: loggedUser.sessionToken || ''
      };
      saveSession(currentUser);

      // Nếu tài khoản đã có mã phòng -> ưu tiên đẩy và gộp dữ liệu chờ đồng bộ trên máy trước khi kéo bản mới nhất về
      if (currentUser.roomCode) {
        const roomsMap = typeof loadRoomsMap === 'function' ? loadRoomsMap() : {};
        const localRoom = roomsMap[currentUser.roomCode];
        const hasPending = typeof hasPendingCloudSync === 'function' && hasPendingCloudSync();
        if (hasPending && localRoom && typeof flushCloudRoomSync === 'function') {
          state = localRoom;
          await flushCloudRoomSync();
        } else {
          const cloudRoom = await fetchRoomFromCloud(currentUser.roomCode);
          if (cloudRoom && typeof applyCloudRoomToLocal === 'function') {
            applyCloudRoomToLocal(cloudRoom, { preserveUiState: false });
          }
        }
      }

      hideAuthScreen();
      if (typeof recordAdminLoginEvent === 'function') recordAdminLoginEvent(currentUser, 'Đăng nhập');
      renderAll();
      setTab(state.activeTab || 'dashboard');
      if (typeof startCloudRoomAutoPull === 'function') startCloudRoomAutoPull();
      showToast(`Xin chào ${currentUser.name}!`, 'success');
    } finally {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = origBtnText || 'Đăng nhập'; }
    }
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

    const regSubmitBtn = e.target.querySelector('button[type="submit"]');
    const origRegText = regSubmitBtn ? regSubmitBtn.textContent : '';
    if (regSubmitBtn) { regSubmitBtn.disabled = true; regSubmitBtn.textContent = 'Đang tạo tài khoản...'; }

    try {
      const salt = generateSalt(16);
      const passwordHash = await hashSecretAsync(pass, salt);
      const userId = generateUid('u');
      const emailVerified = !!(normalizedEmail && verifiedRegEmail === normalizedEmail);

      // Lưu tài khoản (chỉ lưu mật khẩu đã băm SHA-256 + salt) lên trang tính Users của Google Sheet
      const cloudReg = await callCloudAuthApi({
        event: 'register_user',
        id: userId,
        phone,
        name,
        email: normalizedEmail,
        emailVerified,
        roomCode: '',
        passwordHash,
        passwordSalt: salt
      });
      if (cloudReg && !cloudReg.ok && !cloudReg.offline) {
        showToast(cloudReg.error || 'Không thể đăng ký tài khoản trên hệ thống.', 'error');
        return;
      }

      const acc = { id: userId, phone, passwordHash, passwordSalt: salt, name, email: normalizedEmail, emailVerified, roomCode: '' };
      accounts.push(acc);
      if (!saveAccounts(accounts)) {
        accounts.pop();
        return;
      }
      if (typeof lockFeedbackAdmin === 'function') lockFeedbackAdmin(false);
      currentUser = { id: userId, phone, name, email: normalizedEmail, emailVerified, roomCode: '', sessionToken: (cloudReg && cloudReg.sessionToken) || '' };
      saveSession(currentUser);
      verifiedRegEmail = '';
      e.target.reset();
      updatePasswordRulesUI('');
      updateRegPhoneLive();
      updateRegEmailLive();
      hideAuthScreen();
      if (state && state.roomCode) {
        currentUser.roomCode = state.roomCode;
        acc.roomCode = state.roomCode;
        saveAccounts(accounts);
        saveSession(currentUser);
        syncUserRoomCodeToCloud(currentUser);
        if (typeof flushCloudRoomSync === 'function') flushCloudRoomSync();
      }
      if (typeof recordAdminLoginEvent === 'function') recordAdminLoginEvent(currentUser, 'Đăng ký');
      renderAll();
      setTab('dashboard');
      if (typeof startCloudRoomAutoPull === 'function') startCloudRoomAutoPull();
      showToast(`Tạo tài khoản thành công! Đã lưu lên Google Sheet và tạo phòng cho ${name}.`, 'success');
      if (typeof triggerConfetti === 'function') triggerConfetti();
    } finally {
      if (regSubmitBtn) { regSubmitBtn.disabled = false; regSubmitBtn.textContent = origRegText || 'Tạo tài khoản'; }
    }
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
    } else {
      if (!isValidVietnamPhone(rawInput)) {
        showToast('Vui lòng nhập số điện thoại hoặc Gmail hợp lệ.', 'error');
        return;
      }
      const phone = normalizePhone(rawInput);
      found = accounts.find(a => normalizePhone(a.phone) === phone);
    }
    if (!found) {
      const cloudFind = await callCloudAuthApi({ event: 'find_user_for_reset', identifier: rawInput });
      if (cloudFind && cloudFind.ok && cloudFind.user) {
        found = cloudFind.user;
        if (!accounts.some(a => normalizePhone(a.phone) === normalizePhone(found.phone))) {
          accounts.push({ id: found.id, name: found.maskedName || found.name || 'Thành viên', phone: found.phone, email: found.email || '', roomCode: '' });
          saveAccounts(accounts);
        }
      }
    }
    if (!found) {
      showToast(isEmailInput ? 'Không tìm thấy tài khoản với Gmail này.' : 'Không tìm thấy tài khoản với số điện thoại này.', 'error');
      return;
    }
    const accountHasEmail = !!(found.email || found.hasEmail);
    if (!accountHasEmail) {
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
        email: found.email || '',
        resetPhone: found.phone,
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
    } else if (!pendingResetNeedsOtp) {
      const matchEmail = acc.email && verifyVal.toLowerCase() === acc.email.trim().toLowerCase();
      if (!matchEmail) {
        showToast('Email đã đăng ký không khớp. Không thể đặt lại mật khẩu.', 'error');
        if (typeof triggerShake === 'function') triggerShake(document.getElementById('forgotOtpInput'));
        return;
      }
    }
    const salt = generateSalt(16);
    const newHash = await hashSecretAsync(newPass, salt);
    const resetResp = await callCloudAuthApi({
      event: 'reset_user_password',
      phone: acc.phone,
      otpCode: verifyVal,
      passwordHash: newHash,
      passwordSalt: salt
    });
    if (!resetResp || !resetResp.ok) {
      const errMsg = resetResp && resetResp.offline
        ? 'Cần có kết nối mạng để xác thực mã OTP Gmail trên máy chủ trước khi đặt lại mật khẩu.'
        : ((resetResp && resetResp.error) || 'Mã OTP Gmail không hợp lệ hoặc đã hết hạn.');
      showToast(errMsg, 'error');
      if (typeof triggerShake === 'function') triggerShake(document.getElementById('forgotOtpInput'));
      return;
    }
    acc.passwordSalt = salt;
    acc.passwordHash = newHash;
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
    if (!window.confirm('Bạn có chắc muốn đăng xuất khỏi tài khoản hiện tại?')) return;
    currentUser = null;
    saveSession(null);
    if (typeof stopCloudRoomAutoSync === 'function') stopCloudRoomAutoSync();
    if (typeof resetAIChatBox === 'function') resetAIChatBox();
    showAuthScreen('login');
  };
  document.getElementById('logoutBtnDesktop').onclick = doLogout;
  document.getElementById('logoutBtnMobile').onclick = doLogout;
}


function handleRemovedFromRoom(reasonMsg) {
  if (!currentUser) return;
  if (typeof stopCloudRoomAutoSync === 'function') stopCloudRoomAutoSync();
  const oldCode = currentUser.roomCode || '';
  currentUser.roomCode = '';
  saveSession(currentUser);
  const myPhone = normalizePhone(currentUser.phone);
  const acc = accounts.find(a => (currentUser.id && a.id === currentUser.id) || normalizePhone(a.phone) === myPhone);
  if (acc && acc.roomCode === oldCode) {
    acc.roomCode = '';
    saveAccounts(accounts);
  }
  if (typeof showToast === 'function') {
    showToast(reasonMsg || 'Bạn đã được xóa khỏi phòng này.', 'error');
  }
  const newCode = generateRoomCode();
  currentUser.roomCode = newCode;
  saveSession(currentUser);
  state = createDefaultState(currentUser, newCode);
  saveState();
  if (typeof renderAll === 'function') renderAll();
}

function renderPendingJoinStatusBanner() {
  const host = document.getElementById('pendingJoinStatusBanner');
  if (!host) return;
  const pendingCode = currentUser && currentUser.pendingJoinRoomCode ? String(currentUser.pendingJoinRoomCode).trim().toUpperCase() : '';
  if (!pendingCode) {
    host.classList.add('hidden');
    host.innerHTML = '';
    return;
  }
  host.classList.remove('hidden');
  host.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 shadow-sm">
      <div class="flex items-center gap-2.5 min-w-0">
        <span class="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
          <i data-lucide="clock-4" class="w-4 h-4"></i>
        </span>
        <div class="min-w-0">
          <p class="text-xs font-bold">Đang chờ duyệt vào phòng <span class="font-mono">${escapeHtml(pendingCode)}</span></p>
          <p class="text-[11px] text-amber-800">Yêu cầu đã gửi tới Chủ phòng / Phó phòng. Bạn sẽ tự động vào phòng ngay khi được duyệt.</p>
        </div>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button type="button" id="checkPendingJoinNowBtn" class="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition">Kiểm tra lại</button>
        <button type="button" id="cancelPendingJoinBannerBtn" class="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-amber-300 text-amber-800 text-xs font-semibold hover:bg-amber-100 transition">Ẩn</button>
      </div>
    </div>
  `;
  if (window.lucide) lucide.createIcons();
  const chkBtn = document.getElementById('checkPendingJoinNowBtn');
  if (chkBtn) {
    chkBtn.onclick = async () => {
      chkBtn.disabled = true;
      chkBtn.textContent = 'Đang kiểm tra...';
      const ok = typeof checkPendingJoinApproval === 'function' ? await checkPendingJoinApproval() : false;
      chkBtn.disabled = false;
      chkBtn.textContent = 'Kiểm tra lại';
      if (!ok) showToast(`Phòng ${pendingCode} vẫn đang chờ Chủ/Phó phòng duyệt.`, 'dark');
      else renderPendingJoinStatusBanner();
    };
  }
  const cancelBtn = document.getElementById('cancelPendingJoinBannerBtn');
  if (cancelBtn) {
    cancelBtn.onclick = () => {
      delete currentUser.pendingJoinRoomCode;
      saveSession(currentUser);
      renderPendingJoinStatusBanner();
    };
  }
}
