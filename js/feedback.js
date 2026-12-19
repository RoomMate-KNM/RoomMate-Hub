/* ==========================================================================
   feedback.js - Góp ý riêng tư (Người khác không thấy Feedback của nhau;
                 chỉ Chủ sở hữu/Quản trị viên mới nhận & mở xem được)
   ========================================================================== */

let fbSelectedType = 'review';
let fbSelectedRating = 5;
let fbFilter = 'all';
let fbAdminUnlocked = false;
let fbShowReceiverConfig = false;

function hashFeedbackPinLegacy(pin) {
  const str = 'rmhub_fb_salt::' + String(pin || '').trim();
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'p_' + (h >>> 0).toString(16);
}

function hashFeedbackPin(pin) {
  if (typeof hashSecretSync === 'function') {
    return 's256_' + hashSecretSync(String(pin || '').trim(), 'rmhub_fb_salt_v2');
  }
  return hashFeedbackPinLegacy(pin);
}

function verifyFeedbackPin(pin, storedHash) {
  if (!storedHash) return false;
  if (storedHash.startsWith('s256_')) {
    return hashFeedbackPin(pin) === storedHash;
  }
  return hashFeedbackPinLegacy(pin) === storedHash;
}

function getFeedbackAdminConfig() {
  if (!state.feedbackAdmin || typeof state.feedbackAdmin !== 'object') {
    state.feedbackAdmin = { ownerPhone: '', ownerEmail: '', webhookUrl: '', pinHash: '' };
  }
  const cfg = (typeof FEEDBACK_OWNER_CONFIG !== 'undefined') ? FEEDBACK_OWNER_CONFIG : {};
  const ownerPhone = normalizePhone(cfg.ownerPhone || state.feedbackAdmin.ownerPhone || '');
  const ownerEmail = (state.feedbackAdmin.ownerEmail || cfg.ownerEmail || '').trim();
  const fixedUrl = (typeof APPS_SCRIPT_URL !== 'undefined' ? APPS_SCRIPT_URL : '').trim();
  const webhookUrl = (fixedUrl || cfg.webhookUrl || state.feedbackAdmin.webhookUrl || '').trim();
  const pinHash = state.feedbackAdmin.pinHash || (cfg.defaultAdminPin ? hashFeedbackPin(cfg.defaultAdminPin) : '');
  return { ownerPhone, ownerEmail, webhookUrl, pinHash };
}

function isCurrentUserFeedbackOwner() {
  if (!currentUser) return false;
  const admin = getFeedbackAdminConfig();
  if (!admin.ownerPhone) return true;
  return normalizePhone(currentUser.phone) === admin.ownerPhone;
}

function lockFeedbackAdmin(shouldRender = true) {
  fbAdminUnlocked = false;
  fbShowReceiverConfig = false;
  const kpiEl = document.getElementById('feedbackKpiGrid');
  const listEl = document.getElementById('feedbackList');
  if (kpiEl) kpiEl.innerHTML = '';
  if (listEl) listEl.innerHTML = '';
  if (shouldRender && state) renderFeedback();
}

function syncFeedbackFormUI() {
  document.querySelectorAll('.fb-type-btn').forEach(btn => {
    const active = btn.dataset.fbType === fbSelectedType;
    btn.className = `fb-type-btn py-2 px-1.5 rounded-xl border text-[11px] font-semibold transition ${
      active ? 'bg-brand-50 border-brand-200 text-brand-700 shadow-xs' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
    }`;
  });
  document.querySelectorAll('.fb-star').forEach(btn => {
    const n = Number(btn.dataset.star);
    btn.className = `fb-star inline-flex items-center justify-center min-w-[40px] min-h-[40px] text-2xl leading-none rounded-lg transition ${n <= fbSelectedRating ? 'text-amber-400' : 'text-slate-300'}`;
  });
  const lbl = document.getElementById('fbStarLabel');
  if (lbl) lbl.textContent = FB_STAR_LABELS[fbSelectedRating] || '';
  const authorEl = document.getElementById('fbAuthor');
  if (authorEl && !authorEl.value && currentUser) authorEl.value = currentUser.name;
}

function renderFeedbackDeliveryBadge() {
  const badge = document.getElementById('fbPrivateDeliveryNote');
  if (!badge) return;
  const admin = getFeedbackAdminConfig();
  if (admin.webhookUrl || admin.ownerEmail) {
    badge.innerHTML = `<i data-lucide="shield-check" class="w-3.5 h-3.5 text-emerald-600 shrink-0"></i><span>Phản hồi sẽ được chuyển qua kênh Webhook/Email đã cấu hình tới Chủ sở hữu.</span>`;
  } else {
    badge.innerHTML = `<i data-lucide="info" class="w-3.5 h-3.5 text-amber-600 shrink-0"></i><span>Chưa gắn Apps Script/Email: phản hồi hiện chỉ lưu cục bộ trên trình duyệt này (chưa gửi ra ngoài).</span>`;
  }
}

function renderFeedbackAdminSection() {
  const admin = getFeedbackAdminConfig();
  const isOwner = isCurrentUserFeedbackOwner();

  const toggleBtn = document.getElementById('openFbAdminBtn');
  const adminPanel = document.getElementById('fbAdminPanel');
  const kpiEl = document.getElementById('feedbackKpiGrid');
  const listEl = document.getElementById('feedbackList');
  const receiverBox = document.getElementById('fbReceiverConfigBox');

  if (!isOwner) {
    fbAdminUnlocked = false;
    if (toggleBtn) toggleBtn.classList.add('hidden');
    if (adminPanel) adminPanel.classList.add('hidden');
    if (kpiEl) kpiEl.innerHTML = '';
    if (listEl) listEl.innerHTML = '';
    return;
  }

  if (toggleBtn) {
    toggleBtn.classList.remove('hidden');
    toggleBtn.innerHTML = fbAdminUnlocked
      ? `<i data-lucide="lock-open" class="w-3.5 h-3.5"></i><span>Đang mở Hộp thư của tôi</span>`
      : `<i data-lucide="key-round" class="w-3.5 h-3.5"></i><span>Hộp thư của tôi (Chủ phòng)</span>`;
  }

  if (!fbAdminUnlocked) {
    if (adminPanel) adminPanel.classList.add('hidden');
    if (kpiEl) kpiEl.innerHTML = '';
    if (listEl) listEl.innerHTML = '';
    return;
  }

  if (adminPanel) adminPanel.classList.remove('hidden');
  if (receiverBox) receiverBox.classList.toggle('hidden', !fbShowReceiverConfig);

  const emailInput = document.getElementById('fbAdminEmailInput');
  const hookInput = document.getElementById('fbAdminWebhookInput');
  const statusPill = document.getElementById('fbDeliveryStatusPill');
  if (emailInput) emailInput.value = admin.ownerEmail || '';
  if (hookInput) hookInput.value = state.feedbackAdmin.webhookUrl || '';
  if (statusPill) {
    if (admin.webhookUrl && admin.ownerEmail) {
      statusPill.textContent = 'Đã bật: Email + Webhook';
      statusPill.className = 'text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200';
    } else if (admin.webhookUrl) {
      statusPill.textContent = 'Đã bật: Webhook riêng';
      statusPill.className = 'text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200';
    } else if (admin.ownerEmail) {
      statusPill.textContent = `Đã bật: Email (${admin.ownerEmail})`;
      statusPill.className = 'text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200';
    } else {
      statusPill.textContent = 'Chỉ lưu cục bộ trên máy này';
      statusPill.className = 'text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200';
    }
  }

  const list = state.feedbacks || [];
  const total = list.length;
  const avg = total ? (list.reduce((s, f) => s + (Number(f.rating) || 0), 0) / total).toFixed(1) : '0.0';
  const satisfiedCount = list.filter(f => (Number(f.rating) || 0) >= 4).length;
  const satisfiedPct = total ? Math.round((satisfiedCount / total) * 100) : 0;
  const bugCount = list.filter(f => f.type === 'bug').length;

  if (kpiEl) {
    kpiEl.innerHTML = `
      <div class="card kpi-card p-3.5">
        <p class="text-[11px] font-medium text-slate-500">Tổng phiếu Feedback</p>
        <p class="text-lg font-extrabold text-slate-900 mt-1 num-tabular" data-count-target="${total}" data-count-format="int" data-count-key="fb_total">${total}</p>
        <p class="text-[11px] text-slate-500 mt-0.5">Chỉ mình bạn xem được</p>
      </div>
      <div class="card kpi-card p-3.5">
        <p class="text-[11px] font-medium text-slate-500">Điểm trung bình</p>
        <p class="text-lg font-extrabold text-amber-500 mt-1 num-tabular" data-count-target="${avg}" data-count-format="star" data-count-key="fb_avg">${avg} / 5 ★</p>
        <p class="text-[11px] text-slate-500 mt-0.5">${total} lượt đánh giá</p>
      </div>
      <div class="card kpi-card p-3.5">
        <p class="text-[11px] font-medium text-slate-500">Tỷ lệ hài lòng (4–5★)</p>
        <p class="text-lg font-extrabold text-brand-700 mt-1 num-tabular" data-count-target="${satisfiedPct}" data-count-format="pct" data-count-key="fb_pct">${satisfiedPct}%</p>
        <p class="text-[11px] text-slate-500 mt-0.5">Mục tiêu: ≥ 85%</p>
      </div>
      <div class="card kpi-card p-3.5">
        <p class="text-[11px] font-medium text-slate-500">Báo lỗi cần xử lý</p>
        <p class="text-lg font-extrabold ${bugCount > 0 ? 'text-rose-600' : 'text-brand-700'} mt-1 num-tabular" data-count-target="${bugCount}" data-count-format="int" data-count-key="fb_bug">${bugCount}</p>
        <p class="text-[11px] text-slate-500 mt-0.5">${list.filter(f => f.type === 'feature').length} đề xuất bổ sung</p>
      </div>
    `;
  }

  document.querySelectorAll('.fb-filter-btn').forEach(btn => {
    const active = btn.dataset.fbFilter === fbFilter;
    btn.className = `fb-filter-btn px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition ${
      active ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
    }`;
  });

  const filtered = fbFilter === 'all' ? list : list.filter(f => f.type === fbFilter);
  if (listEl) {
    if (!filtered.length) {
      listEl.innerHTML = `<p class="text-xs text-slate-500 py-8 text-center">Chưa có phản hồi nào trong hộp thư riêng của bạn.</p>`;
    } else {
      listEl.innerHTML = filtered.map(f => {
        const meta = FB_TYPE_META[f.type] || FB_TYPE_META.review;
        const rating = Math.max(1, Math.min(5, Number(f.rating) || 5));
        const stars = '★'.repeat(rating) + '☆'.repeat(5 - rating);
        const stCls = f.status === 'Đã xử lý'
          ? 'bg-brand-50 text-brand-700 border-brand-200'
          : f.status === 'Đang xem'
            ? 'bg-amber-50 text-amber-700 border-amber-200'
            : 'bg-slate-100 text-slate-600 border-slate-200';
        const deliveryTag = f.deliveredVia
          ? `<span class="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">${escapeHtml(f.deliveredVia)}</span>`
          : `<span class="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">Lưu cục bộ</span>`;
        return `
          <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-2 hover:border-brand-200 transition">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${meta.cls}">${meta.label}</span>
                <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">${escapeHtml(f.feature)}</span>
                <span class="text-xs text-amber-400 tracking-tight">${stars}</span>
                ${deliveryTag}
              </div>
              <span class="text-[11px] text-slate-400">${fmtDateVN(f.createdAt)}</span>
            </div>
            <p class="text-xs text-slate-800 leading-relaxed whitespace-pre-line">${escapeHtml(f.content)}</p>
            <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span class="text-[11px] font-semibold text-slate-600">Người gửi: ${escapeHtml(f.author || 'Ẩn danh')}${f.senderPhone ? ` (${escapeHtml(f.senderPhone)})` : ''}</span>
              <div class="flex items-center gap-2">
                <select data-fb-status="${f.id}" class="text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border ${stCls}">
                  <option value="Mới" ${f.status === 'Mới' ? 'selected' : ''}>Mới</option>
                  <option value="Đang xem" ${f.status === 'Đang xem' ? 'selected' : ''}>Đang xem</option>
                  <option value="Đã xử lý" ${f.status === 'Đã xử lý' ? 'selected' : ''}>Đã xử lý</option>
                </select>
                <button data-del-fb="${f.id}" class="rmh-touch-danger text-xs text-rose-500 hover:bg-rose-50 px-2.5 py-1.5 rounded-lg font-medium transition">Xóa</button>
              </div>
            </div>
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('[data-fb-status]').forEach(sel => {
        sel.onchange = () => {
          const item = state.feedbacks.find(x => x.id === sel.dataset.fbStatus);
          if (item) {
            item.status = sel.value;
            saveState();
            renderFeedbackAdminSection();
          }
        };
      });

      listEl.querySelectorAll('[data-del-fb]').forEach(btn => {
        btn.onclick = () => {
          if (!window.confirm('Xóa phản hồi này khỏi hộp thư?')) return;
          state.feedbacks = state.feedbacks.filter(x => x.id !== btn.dataset.delFb);
          saveState();
          renderFeedbackAdminSection();
          showToast('Đã xóa phản hồi khỏi hộp thư.', 'dark');
        };
      });
    }
  }

  if (typeof animateCountTargetsIn === 'function' && kpiEl) animateCountTargetsIn(kpiEl);
}

function renderFeedback() {
  syncFeedbackFormUI();
  renderFeedbackDeliveryBadge();
  renderFeedbackAdminSection();
  if (window.lucide) lucide.createIcons();
}

function openFeedbackPinModal() {
  if (!isCurrentUserFeedbackOwner()) {
    showToast('Chỉ Chủ sở hữu mới có quyền xem hộp thư Feedback.', 'error');
    return;
  }
  const admin = getFeedbackAdminConfig();
  const isSetup = !admin.pinHash;
  const titleEl = document.getElementById('fbPinModalTitle');
  const descEl = document.getElementById('fbPinModalDesc');
  const confirmWrap = document.getElementById('fbPinConfirmWrap');
  const submitBtn = document.getElementById('fbPinSubmitBtn');
  const pinInput = document.getElementById('fbPinInput');
  const pinConfirm = document.getElementById('fbPinConfirmInput');

  if (pinInput) pinInput.value = '';
  if (pinConfirm) pinConfirm.value = '';
  if (typeof resetAllPasswordVisibility === 'function') resetAllPasswordVisibility();

  if (isSetup) {
    titleEl.textContent = 'Đặt Mã PIN Hộp thư riêng';
    descEl.textContent = 'Tạo mã PIN (tối thiểu 4 ký tự) để bảo vệ hộp thư Feedback (băm SHA-256).';
    confirmWrap.classList.remove('hidden');
    if (pinConfirm) pinConfirm.required = true;
    submitBtn.textContent = 'Lưu PIN & Mở hộp thư';
  } else {
    titleEl.textContent = 'Mở Hộp thư Feedback của tôi';
    descEl.textContent = 'Nhập Mã PIN Quản trị để xem các phản hồi gửi tới bạn.';
    confirmWrap.classList.add('hidden');
    if (pinConfirm) pinConfirm.required = false;
    submitBtn.textContent = 'Mở khóa hộp thư';
  }
  openModal('fbPinModal');
  setTimeout(() => { if (pinInput) pinInput.focus(); }, 60);
}

async function deliverPrivateFeedbackToOwner(fb) {
  const admin = getFeedbackAdminConfig();
  const deliveredChannels = [];

  // Kênh 1: Webhook riêng (Google Apps Script / Formspree) - dùng CORS chuẩn để kiểm tra kết quả thật
  if (admin.webhookUrl) {
    try {
      const isFormspree = admin.webhookUrl.includes('formspree.io');
      const secret = typeof getActiveAppsScriptSecret === 'function' ? getActiveAppsScriptSecret() : '';
      const payload = {
        event: 'private_feedback',
        room: state.roomName,
        roomCode: state.roomCode,
        ownerEmail: admin.ownerEmail,
        typeCode: fb.type,
        type: (FB_TYPE_META[fb.type] || FB_TYPE_META.review).label,
        rating: `${fb.rating}/5 ★`,
        author: fb.author,
        senderPhone: fb.senderPhone || '',
        feature: fb.feature,
        content: fb.content,
        createdAt: fb.createdAt
      };
      if (secret && !isFormspree) payload.secret = secret;

      const res = await fetch(admin.webhookUrl, {
        method: 'POST',
        headers: isFormspree
          ? { 'Content-Type': 'application/json', Accept: 'application/json' }
          : { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        let data = null;
        try { data = await res.json(); } catch (_) { data = null; }
        if (!data || data.ok !== false) {
          deliveredChannels.push('Webhook');
        }
      }
    } catch (e) {}
  }

  // Kênh 2: FormSubmit AJAX về Email riêng của Chủ sở hữu
  if (admin.ownerEmail && !admin.webhookUrl) {
    try {
      const res = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(admin.ownerEmail)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          _subject: `[RoomMate Hub] Feedback mới (${fb.rating}★ - ${(FB_TYPE_META[fb.type] || FB_TYPE_META.review).label})`,
          _captcha: 'false',
          _template: 'table',
          Phong: `${state.roomName} (${state.roomCode})`,
          Loai: (FB_TYPE_META[fb.type] || FB_TYPE_META.review).label,
          Danh_gia: `${fb.rating} / 5 sao`,
          Nguoi_gui: fb.author || 'Ẩn danh',
          SDT_nguoi_gui: fb.senderPhone || 'Không cung cấp',
          Muc_lien_quan: fb.feature,
          Noi_dung: fb.content,
          Ngay_gui: fmtDateVN(fb.createdAt)
        })
      });
      if (res.ok) deliveredChannels.push('Email riêng');
    } catch (e) {}
  }

  return deliveredChannels;
}

function buildGoogleAppsScriptFeedbackSnippet() {
  const admin = getFeedbackAdminConfig();
  const targetEmail = admin.ownerEmail || 'email_cua_ban@gmail.com';
  return `function doPost(e) {
  var data = JSON.parse(e.postData.contents);
  if (data.event === 'private_feedback') {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(['Ngày', 'Phòng', 'Loại', 'Đánh giá', 'Người gửi', 'SĐT', 'Mục', 'Nội dung']);
    }
    sheet.appendRow([
      data.createdAt, data.room, data.type, data.rating,
      data.author, data.senderPhone, data.feature, data.content
    ]);
    MailApp.sendEmail({
      to: '${targetEmail}',
      subject: '[RoomMate Hub] Feedback mới (' + data.rating + ' - ' + data.type + ')',
      body: 'Phòng: ' + data.room + '\\nNgười gửi: ' + data.author + ' (' + data.senderPhone + ')\\nMục: ' + data.feature + '\\nĐánh giá: ' + data.rating + '\\n\\nNội dung:\\n' + data.content
    });
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}`;
}

function exportFeedbackCSV() {
  if (!isCurrentUserFeedbackOwner() || !fbAdminUnlocked) {
    showToast('Vui lòng mở khóa Hộp thư Chủ sở hữu để xuất dữ liệu.', 'error');
    return;
  }
  const rows = [['Ngày', 'Loại', 'Mức độ (1-5)', 'Người gửi', 'SĐT', 'Mục liên quan', 'Nội dung', 'Trạng thái']];
  (state.feedbacks || []).forEach(f => {
    rows.push([
      f.createdAt,
      (FB_TYPE_META[f.type] || FB_TYPE_META.review).label,
      String(f.rating || 5),
      f.author || 'Ẩn danh',
      f.senderPhone || '',
      f.feature || '',
      (f.content || '').replace(/\n/g, ' '),
      f.status || 'Mới'
    ]);
  });
  const safeCell = typeof sanitizeCsvCell === 'function'
    ? sanitizeCsvCell
    : (v => `"${String(v ?? '').replace(/"/g, '""')}"`);
  const csv = '\uFEFF' + rows.map(r => r.map(v => safeCell(v)).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `RoomMate_Hub_Feedback_${isoDate(0)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('Đã xuất file CSV Feedback (đã chống lỗi công thức Excel)!', 'success');
}

function initFeedbackEvents() {
  document.querySelectorAll('.fb-type-btn').forEach(btn => {
    btn.onclick = () => {
      fbSelectedType = btn.dataset.fbType;
      syncFeedbackFormUI();
    };
  });

  document.querySelectorAll('.fb-star').forEach(btn => {
    btn.onclick = () => {
      fbSelectedRating = Number(btn.dataset.star);
      syncFeedbackFormUI();
      if (typeof triggerPop === 'function') triggerPop(btn);
    };
  });

  document.querySelectorAll('.fb-filter-btn').forEach(btn => {
    btn.onclick = () => {
      fbFilter = btn.dataset.fbFilter;
      renderFeedbackAdminSection();
    };
  });

  const exportBtn = document.getElementById('exportFeedbackCsvBtn');
  if (exportBtn) exportBtn.onclick = exportFeedbackCSV;

  const openAdminBtn = document.getElementById('openFbAdminBtn');
  if (openAdminBtn) {
    openAdminBtn.onclick = () => {
      if (fbAdminUnlocked) {
        lockFeedbackAdmin(true);
        showToast('Đã khóa hộp thư Feedback riêng tư.', 'dark');
      } else {
        openFeedbackPinModal();
      }
    };
  }

  const lockAdminBtn = document.getElementById('lockFbAdminBtn');
  if (lockAdminBtn) {
    lockAdminBtn.onclick = () => {
      lockFeedbackAdmin(true);
      showToast('Đã khóa hộp thư Feedback.', 'dark');
    };
  }

  const toggleConfigBtn = document.getElementById('toggleFbReceiverConfigBtn');
  if (toggleConfigBtn) {
    toggleConfigBtn.onclick = () => {
      fbShowReceiverConfig = !fbShowReceiverConfig;
      renderFeedbackAdminSection();
    };
  }

  const fbPinForm = document.getElementById('fbPinForm');
  if (fbPinForm) {
    fbPinForm.onsubmit = (e) => {
      e.preventDefault();
      if (!isCurrentUserFeedbackOwner()) {
        closeModal('fbPinModal');
        return;
      }
      const admin = getFeedbackAdminConfig();
      const pin = document.getElementById('fbPinInput').value.trim();
      const confirmPin = document.getElementById('fbPinConfirmInput').value.trim();

      if (!admin.pinHash) {
        if (pin.length < 4) {
          showToast('Mã PIN cần tối thiểu 4 ký tự.', 'error');
          if (typeof triggerShake === 'function') triggerShake(document.getElementById('fbPinInput'));
          return;
        }
        if (pin !== confirmPin) {
          showToast('Mã PIN xác nhận không khớp.', 'error');
          if (typeof triggerShake === 'function') triggerShake(document.getElementById('fbPinConfirmInput'));
          return;
        }
        state.feedbackAdmin.pinHash = hashFeedbackPin(pin);
        if (currentUser && currentUser.phone && !state.feedbackAdmin.ownerPhone) {
          state.feedbackAdmin.ownerPhone = normalizePhone(currentUser.phone);
        }
        saveState();
        fbAdminUnlocked = true;
        closeModal('fbPinModal');
        renderFeedback();
        showToast('Đã tạo Mã PIN và mở Hộp thư Feedback của bạn!', 'success');
      } else {
        if (!verifyFeedbackPin(pin, admin.pinHash)) {
          showToast('Mã PIN không chính xác.', 'error');
          if (typeof triggerShake === 'function') triggerShake(document.getElementById('fbPinInput'));
          return;
        }
        // Tự nâng cấp hash PIN cũ lên SHA-256
        if (state.feedbackAdmin.pinHash && !state.feedbackAdmin.pinHash.startsWith('s256_')) {
          state.feedbackAdmin.pinHash = hashFeedbackPin(pin);
          saveState();
        }
        fbAdminUnlocked = true;
        closeModal('fbPinModal');
        renderFeedback();
        showToast('Đã mở Hộp thư Feedback riêng của bạn.', 'success');
      }
    };
  }

  const receiverForm = document.getElementById('fbReceiverConfigForm');
  if (receiverForm) {
    receiverForm.onsubmit = (e) => {
      e.preventDefault();
      if (!isCurrentUserFeedbackOwner() || !fbAdminUnlocked) return;
      const newEmail = document.getElementById('fbAdminEmailInput').value.trim();
      const newWebhook = document.getElementById('fbAdminWebhookInput').value.trim();
      const newPin = document.getElementById('fbAdminNewPinInput').value.trim();

      if (newEmail && typeof isValidEmail === 'function' && !isValidEmail(newEmail)) {
        showToast('Email nhận Feedback không hợp lệ.', 'error');
        return;
      }

      state.feedbackAdmin.ownerEmail = newEmail;
      state.feedbackAdmin.webhookUrl = newWebhook;
      if (newPin) {
        if (newPin.length < 4) {
          showToast('Mã PIN mới cần tối thiểu 4 ký tự.', 'error');
          return;
        }
        state.feedbackAdmin.pinHash = hashFeedbackPin(newPin);
        document.getElementById('fbAdminNewPinInput').value = '';
      }
      saveState();
      renderFeedback();
      showToast('Đã lưu cấu hình nhận Feedback riêng tư!', 'success');
    };
  }

  const copyScriptBtn = document.getElementById('copyFbAppsScriptBtn');
  if (copyScriptBtn) {
    copyScriptBtn.onclick = () => {
      copyText(buildGoogleAppsScriptFeedbackSnippet(), 'Đã sao chép mã Google Apps Script nhận Feedback về Email & Sheets!');
    };
  }

  const copyConfigBtn = document.getElementById('copyFbOwnerConfigBtn');
  if (copyConfigBtn) {
    copyConfigBtn.onclick = () => {
      const admin = getFeedbackAdminConfig();
      const snippet = `const FEEDBACK_OWNER_CONFIG = {\n  ownerPhone: '${admin.ownerPhone}',\n  ownerEmail: '${admin.ownerEmail}',\n  webhookUrl: '${state.feedbackAdmin.webhookUrl || ''}',\n  defaultAdminPin: ''\n};`;
      copyText(snippet, 'Đã sao chép đoạn cấu hình! Dán vào js/config.js trước khi chia sẻ web.');
    };
  }

  const sendAnotherBtn = document.getElementById('fbSendAnotherBtn');
  if (sendAnotherBtn) {
    sendAnotherBtn.onclick = () => {
      document.getElementById('fbSubmitSuccessBox').classList.add('hidden');
      document.getElementById('feedbackForm').classList.remove('hidden');
      const contentEl = document.getElementById('fbContent');
      if (contentEl) contentEl.focus();
    };
  }

  document.getElementById('feedbackForm').onsubmit = async (e) => {
    e.preventDefault();
    const author = document.getElementById('fbAuthor').value.trim() || 'Ẩn danh';
    const feature = document.getElementById('fbFeature').value;
    const content = document.getElementById('fbContent').value.trim();
    if (!content) {
      if (typeof triggerShake === 'function') triggerShake(document.getElementById('fbContent'));
      return;
    }

    const submitBtn = document.getElementById('fbSubmitBtn');
    const originalHtml = submitBtn ? submitBtn.innerHTML : '';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin"></i> Đang gửi...`;
      if (window.lucide) lucide.createIcons();
    }

    const fb = {
      id: 'fb_' + Date.now(),
      type: fbSelectedType,
      rating: fbSelectedRating,
      author,
      senderPhone: currentUser ? currentUser.phone : '',
      feature,
      content,
      status: 'Mới',
      createdAt: isoDate(0),
      deliveredVia: ''
    };

    const channels = await deliverPrivateFeedbackToOwner(fb);
    if (channels.length) fb.deliveredVia = `Đã gửi: ${channels.join(' + ')}`;

    if (!Array.isArray(state.feedbacks)) state.feedbacks = [];
    state.feedbacks.unshift(fb);
    if (!saveState()) {
      state.feedbacks.shift();
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalHtml;
      }
      return;
    }

    document.getElementById('fbContent').value = '';
    fbSelectedType = 'review';
    fbSelectedRating = 5;

    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalHtml;
    }

    document.getElementById('feedbackForm').classList.add('hidden');
    const successBox = document.getElementById('fbSubmitSuccessBox');
    successBox.classList.remove('hidden');

    renderFeedback();
    showToast(
      channels.length
        ? `Đã gửi Feedback tới Chủ sở hữu qua ${channels.join(' + ')}!`
        : 'Đã lưu tạm trên trình duyệt này (chưa gắn Google Apps Script/Email nên chưa gửi đi xa).',
      channels.length ? 'success' : 'dark'
    );
    if (channels.length && typeof triggerConfetti === 'function') triggerConfetti();
  };
}
