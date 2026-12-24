/**
 * ============================================================================
 * ROOMMATE HUB - GOOGLE SHEETS (ĐA PHÒNG + 3 TAB FEEDBACK) & GMAIL AUTO-BOT KÈM QR
 * ============================================================================
 * BẢN NÂNG CẤP BẢO MẬT & ĐA PHÒNG (v16):
 * 1. Xác thực API_SECRET từ Script Properties (chặn người lạ gọi spam Gmail).
 * 2. Tách dữ liệu theo `roomCode` (nhiều phòng đồng bộ không ghi đè lẫn nhau).
 * 3. Chống HTML Injection trong email OTP, chống Formula Injection trên Google Sheets.
 * 4. Giới hạn tối đa 5 lần nhập sai OTP, không lộ email chủ web trong doGet().
 * 5. Kiểm tra MailApp.getRemainingDailyQuota() trước khi gửi email hàng loạt.
 * ============================================================================
 */

const CONFIG = {
  SENDER_NAME: 'RoomMate Hub - Thông báo phòng',
  REMIND_DAYS_BEFORE_DUE: 3,
  REMIND_TOMORROW_DUTY: true,
  DEFAULT_QR_IMAGE_URL: '',
  MAX_OTP_ATTEMPTS: 5
};

const FEEDBACK_HEADERS = [
  'Thời gian gửi',
  'Ngày',
  'Mã phòng',
  'Phòng',
  'Đánh giá',
  'Người gửi',
  'SĐT',
  'Mục liên quan',
  'Nội dung chi tiết',
  'Trạng thái'
];

// ============================================================================
// 1. ĐIỂM NHẬN DỮ LIỆU TỪ TRANG WEB (WEB APP) + XÁC THỰC API_SECRET
// ============================================================================

function doGet() {
  // Không trả về Session.getEffectiveUser().getEmail() để tránh lộ Gmail cá nhân chủ web
  return jsonResponse_({
    ok: true,
    service: 'RoomMate Hub - Multi-Room Sheets & Gmail QR Bot (v16)',
    time: new Date().toISOString()
  });
}

function isAuthorizedRequest_(data) {
  const expected = String(PropertiesService.getScriptProperties().getProperty('API_SECRET') || '').trim();
  if (!expected) return true; // Nếu chủ web chưa đặt API_SECRET trong Script Properties
  const provided = String((data && data.secret) || '').trim();
  return provided === expected;
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'Empty body' });
    }
    const data = JSON.parse(e.postData.contents);
    const event = String(data.event || '').trim();

    // Bắt buộc kiểm tra API_SECRET với mọi tác vụ gửi Email / Đồng bộ / OTP
    if (event !== 'private_feedback' && !isAuthorizedRequest_(data)) {
      return jsonResponse_({ ok: false, error: 'Sai hoặc thiếu mã bảo mật API_SECRET.' });
    }

    const warnings = [];
    const supabaseActive = !!getSupabaseConfig_();
    const sheetOnlyLockEvents = ['private_feedback', 'sync_all', 'sync_schedule', 'monthly_fund_report'];
    const hybridLockEvents = ['save_room', 'register_user', 'update_user_room', 'reset_user_password', 'update_user_profile', 'request_join_room', 'review_join_request'];
    const needsSheetLock = sheetOnlyLockEvents.indexOf(event) !== -1 || (!supabaseActive && hybridLockEvents.indexOf(event) !== -1);
    const lock = needsSheetLock ? LockService.getScriptLock() : null;
    if (lock) lock.waitLock(15000);
    try {
      switch (event) {
        case 'private_feedback':
          if (!isAuthorizedRequest_(data)) {
            // Chống spam feedback công khai: giới hạn 1 feedback / 15 giây theo SĐT hoặc mã phòng
            const cache = CacheService.getScriptCache();
            const rlKey = 'fb_rl_' + String(data.senderPhone || data.roomCode || 'anon').slice(0, 32);
            if (cache.get(rlKey)) {
              return jsonResponse_({ ok: false, error: 'Bạn gửi quá nhanh, vui lòng đợi 15 giây.' });
            }
            cache.put(rlKey, '1', 15);
          }
          handlePrivateFeedback_(data);
          break;
        case 'sync_all':
          handleSyncAll_(data, warnings);
          break;
        case 'sync_schedule':
          handleSyncSchedule_(data, warnings);
          break;
        case 'monthly_fund_report':
          handleMonthlyFundReport_(data, warnings);
          break;
        case 'duty_reminder':
          handleDutyReminder_(data);
          break;
        case 'send_email_otp':
          return jsonResponse_(handleSendEmailOtp_(data));
        case 'verify_email_otp':
          return jsonResponse_(handleVerifyEmailOtp_(data));
        case 'save_room':
          return jsonResponse_(handleSaveRoom_(data));
        case 'get_room':
          return jsonResponse_(handleGetRoom_(data));
        case 'request_join_room':
          return jsonResponse_(handleRequestJoinRoom_(data));
        case 'review_join_request':
          return jsonResponse_(handleReviewJoinRequest_(data));
        case 'register_user':
          return jsonResponse_(handleRegisterUser_(data));
        case 'login_user':
          return jsonResponse_(handleLoginUser_(data));
        case 'update_user_room':
          return jsonResponse_(handleUpdateUserRoom_(data));
        case 'find_user_for_reset':
          return jsonResponse_(handleFindUserForReset_(data));
        case 'list_users_admin':
          return jsonResponse_(handleListUsersAdmin_(data));
        case 'reset_user_password':
          return jsonResponse_(handleResetUserPassword_(data));
        case 'update_user_profile':
          return jsonResponse_(handleUpdateUserProfile_(data));
        case 'ai_chat':
          return jsonResponse_(handleAiChat_(data));
        default:
          return jsonResponse_({ ok: false, error: 'Unknown event: ' + event });
      }
    } finally {
      if (lock) lock.releaseLock();
    }

    const res = { ok: true, event: event };
    if (warnings.length) res.warnings = warnings;
    return jsonResponse_(res);
  } catch (err) {
    Logger.log('doPost error: ' + err);
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

// ============================================================================
// 2. XỬ LÝ FEEDBACK -> TỰ ĐỘNG GHI VÀO 3 TRANG TÍNH (CHỐNG FORMULA INJECTION)
// ============================================================================

function handlePrivateFeedback_(data) {
  const typeCode = String(data.typeCode || '').toLowerCase().trim();
  const typeLabel = String(data.type || '').toLowerCase().trim();

  let sheetName = 'Nhận xét';
  let headerColor = '#059669';

  if (typeCode === 'bug' || typeLabel.indexOf('lỗi') !== -1) {
    sheetName = 'Báo lỗi';
    headerColor = '#dc2626';
  } else if (
    typeCode === 'feature'
    || typeLabel.indexOf('đề xuất') !== -1
    || typeLabel.indexOf('bổ sung') !== -1
  ) {
    sheetName = 'Đề xuất mới';
    headerColor = '#0284c7';
  }

  const sheet = getOrCreateSheet_(sheetName, FEEDBACK_HEADERS, headerColor);
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm:ss');

  sheet.appendRow([
    nowStr,
    sanitizeSheetCell_(data.createdAt || ''),
    sanitizeSheetCell_(normalizeRoomCode_(data.roomCode)),
    sanitizeSheetCell_(data.room || ''),
    sanitizeSheetCell_(data.rating || ''),
    sanitizeSheetCell_(data.author || 'Ẩn danh'),
    sanitizeSheetCell_(data.senderPhone || ''),
    sanitizeSheetCell_(data.feature || ''),
    sanitizeSheetCell_(data.content || ''),
    'Mới'
  ]);
}

function khoiTao3TrangTinhFeedback() {
  getOrCreateSheet_('Nhận xét', FEEDBACK_HEADERS, '#059669');
  getOrCreateSheet_('Báo lỗi', FEEDBACK_HEADERS, '#dc2626');
  getOrCreateSheet_('Đề xuất mới', FEEDBACK_HEADERS, '#0284c7');
  Logger.log('✅ Đã tạo sẵn 3 trang tính: Nhận xét, Báo lỗi, Đề xuất mới!');
}

// ============================================================================
// 3. ĐỒNG BỘ DỮ LIỆU ĐA PHÒNG (TÁCH THEO roomCode, KHÔNG GHI ĐÈ PHÒNG KHÁC)
// ============================================================================

function normalizeRoomCode_(code) {
  const clean = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  return clean || 'DEFAULT';
}

function handleSyncAll_(data, warnings) {
  const roomCode = normalizeRoomCode_(data.roomCode);
  saveRoomConfig_(roomCode, {
    roomName: data.room || 'Phòng của tôi',
    paymentDueDay: String(data.paymentDueDay || 5),
    month: data.month || getCurrentMonthKey_(),
    totalFund: String(data.totalFund || 0),
    totalNote: String(data.totalNote || 0),
    grandTotal: String(data.grandTotal || 0),
    perPersonAvg: String(data.perPersonAvg || 0),
    lastSync: Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm')
  });

  if (Array.isArray(data.members)) writeMembersSheet_(roomCode, data.members);
  if (Array.isArray(data.membersQr)) writeQrSheet_(roomCode, data.membersQr, warnings);
  if (Array.isArray(data.schedule)) writeScheduleSheet_(roomCode, data.schedule);
  if (Array.isArray(data.debts)) {
    writeDebtsSheet_(roomCode, data.debts, data.month || getCurrentMonthKey_(), data.paymentDueDay || 5);
  }
}

function handleSyncSchedule_(data, warnings) {
  const roomCode = normalizeRoomCode_(data.roomCode);
  saveRoomConfig_(roomCode, {
    roomName: data.room || 'Phòng của tôi',
    paymentDueDay: String(data.paymentDueDay || getRoomConfigValue_(roomCode, 'paymentDueDay', '5')),
    lastSync: Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm')
  });
  if (Array.isArray(data.members)) writeMembersSheet_(roomCode, data.members);
  if (Array.isArray(data.membersQr)) writeQrSheet_(roomCode, data.membersQr, warnings);
  if (Array.isArray(data.schedule)) writeScheduleSheet_(roomCode, data.schedule);
}

// ============================================================================
// 4. GỬI GMAIL NHẮC ĐÓNG TIỀN (KÈM MÃ QR) & TRỰC NHẬT NGAY KHI BẤM NÚT
// ============================================================================

function handleMonthlyFundReport_(data, warnings) {
  const roomCode = normalizeRoomCode_(data.roomCode);
  const roomName = data.room || getRoomConfigValue_(roomCode, 'roomName', 'Phòng của tôi');
  const dueDay = Number(data.paymentDueDay || getRoomConfigValue_(roomCode, 'paymentDueDay', '5'));
  const monthStr = data.month || getCurrentMonthKey_();
  const grandTotal = Number(data.grandTotal || 0);
  const debts = Array.isArray(data.debts) ? data.debts : [];

  saveRoomConfig_(roomCode, {
    roomName: roomName,
    paymentDueDay: String(dueDay),
    month: monthStr,
    totalFund: String(data.totalFund || 0),
    totalNote: String(data.totalNote || 0),
    grandTotal: String(grandTotal),
    perPersonAvg: String(data.perPersonAvg || 0),
    lastSync: Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm')
  });

  if (Array.isArray(data.membersQr)) writeQrSheet_(roomCode, data.membersQr, warnings);
  writeDebtsSheet_(roomCode, debts, monthStr, dueDay);

  const qrMap = readQrMap_(roomCode);
  sendPaymentEmailsToDebts_(
    roomName,
    monthStr,
    dueDay,
    grandTotal,
    debts,
    `Thông báo đóng tiền phòng tháng ${monthStr}`,
    qrMap
  );
}

function handleDutyReminder_(data) {
  const roomCode = normalizeRoomCode_(data.roomCode);
  const roomName = data.room || getRoomConfigValue_(roomCode, 'roomName', 'Phòng của tôi');
  if (!data.memberEmail) return;
  if (MailApp.getRemainingDailyQuota() < 1) {
    throw new Error('Đã hết hạn mức gửi Gmail hôm nay.');
  }
  sendDutyEmail_(
    data.memberEmail,
    data.memberName || 'bạn',
    roomName,
    data.date || getTodayIso_(0),
    data.task || 'Trực nhật phòng',
    false
  );
}

// ============================================================================
// 5. GỬI GMAIL TỰ ĐỘNG THEO LỊCH HẰNG NGÀY CHO TẤT CẢ CÁC PHÒNG (TIME-DRIVEN)
// ============================================================================

function loadAllRoomsFromSupabase_() {
  const sb = getSupabaseConfig_();
  if (!sb) return null;
  const res = supabaseRequest_(sb, 'get', 'rm_rooms?select=room_code,room_name,payment_due_day,members,room_state&limit=200');
  if (!res.ok || !Array.isArray(res.data)) return null;
  return res.data.map(function (row) {
    const st = (row.room_state && typeof row.room_state === 'object') ? row.room_state : {};
    return Object.assign({}, st, {
      roomCode: normalizeRoomCode_(row.room_code || st.roomCode),
      roomName: st.roomName || row.room_name || 'Phòng của tôi',
      paymentDueDay: Number(st.paymentDueDay || row.payment_due_day || 5),
      members: Array.isArray(st.members) ? st.members : (Array.isArray(row.members) ? row.members : [])
    });
  });
}

function computeRoomDebtsFromState_(room) {
  const members = Array.isArray(room.members) ? room.members : [];
  const expenses = Array.isArray(room.expenses) ? room.expenses : [];
  const byId = {};
  members.forEach(function (m) {
    if (m && m.id) byId[m.id] = { member: m, totalOwes: 0, count: 0 };
  });
  let grandTotal = 0;
  expenses.forEach(function (exp) {
    if (!exp || !Array.isArray(exp.participants) || !exp.participants.length) return;
    grandTotal += Number(exp.amount || 0);
    const parts = exp.participants;
    const paidMap = (exp.paidMap && typeof exp.paidMap === 'object') ? exp.paidMap : {};
    parts.forEach(function (pid) {
      if (!byId[pid]) return;
      if (paidMap[pid] === true) return;
      let share = 0;
      if (exp.customShares && exp.customShares[pid] != null) {
        share = Number(exp.customShares[pid]) || 0;
      } else {
        share = Math.round((Number(exp.amount || 0)) / parts.length);
      }
      if (share > 0) {
        byId[pid].totalOwes += share;
        byId[pid].count += 1;
      }
    });
  });
  const owner = members.find(function (m) { return m && m.id === room.ownerMemberId; }) || members[0];
  const qrMap = {};
  members.forEach(function (m) {
    if (m && m.name && m.qrImage) qrMap[m.name] = m.qrImage;
  });
  const debts = Object.keys(byId).map(function (id) { return byId[id]; }).filter(function (x) { return x.totalOwes > 0; }).map(function (x) {
    return {
      memberName: x.member.name || 'Thành viên',
      memberEmail: String(x.member.email || '').trim().toLowerCase(),
      amountOwed: Math.round(x.totalOwes),
      unpaidCount: x.count,
      payeeName: (owner && owner.name) || 'Chủ phòng',
      qrImage: (owner && owner.qrImage) || ''
    };
  });
  return { debts: debts, grandTotal: Math.round(grandTotal), qrMap: qrMap };
}

function guiEmailTrucNhatHangNgay() {
  const todayIso = getTodayIso_(0);
  const tomorrowIso = getTodayIso_(1);
  const sbRooms = loadAllRoomsFromSupabase_();
  if (sbRooms) {
    for (let r = 0; r < sbRooms.length; r++) {
      if (MailApp.getRemainingDailyQuota() < 2) break;
      const room = sbRooms[r];
      const membersById = {};
      (room.members || []).forEach(function (m) { if (m && m.id) membersById[m.id] = m; });
      const sched = Array.isArray(room.schedule) ? room.schedule : [];
      sched.filter(function (item) { return item && item.date === todayIso && !item.done; }).forEach(function (item) {
        const m = membersById[item.memberId];
        if (m && m.email) {
          sendDutyEmail_(m.email, m.name || 'Bạn', room.roomName, item.date, item.taskName || 'Trực nhật', false);
        }
      });
      if (CONFIG.REMIND_TOMORROW_DUTY) {
        sched.filter(function (item) { return item && item.date === tomorrowIso && !item.done; }).forEach(function (item) {
          const m = membersById[item.memberId];
          if (m && m.email) {
            sendDutyEmail_(m.email, m.name || 'Bạn', room.roomName, item.date, item.taskName || 'Trực nhật', true);
          }
        });
      }
    }
    return;
  }
  const allRooms = getAllConfiguredRooms_();

  for (let r = 0; r < allRooms.length; r++) {
    if (MailApp.getRemainingDailyQuota() < 2) {
      Logger.log('⚠️ Dừng sớm guiEmailTrucNhatHangNgay vì sắp hết hạn mức Gmail trong ngày.');
      break;
    }
    const roomCode = allRooms[r];
    const roomName = getRoomConfigValue_(roomCode, 'roomName', 'Phòng của tôi');
    const schedule = readScheduleSheet_(roomCode);

    const todayItem = schedule.find(function (item) { return item.date === todayIso; });
    const tomorrowItem = schedule.find(function (item) { return item.date === tomorrowIso; });

    if (todayItem && !todayItem.done && todayItem.memberEmail) {
      sendDutyEmail_(
        todayItem.memberEmail,
        todayItem.memberName,
        roomName,
        todayItem.date,
        todayItem.taskName,
        false
      );
    }

    if (CONFIG.REMIND_TOMORROW_DUTY && tomorrowItem && tomorrowItem.memberEmail) {
      sendDutyEmail_(
        tomorrowItem.memberEmail,
        tomorrowItem.memberName,
        roomName,
        tomorrowItem.date,
        tomorrowItem.taskName,
        true
      );
    }
  }
}

function guiEmailDongTienDinhKy() {
  const now = new Date();
  const todayIso = getTodayIso_(0);
  const sbRooms = loadAllRoomsFromSupabase_();
  if (sbRooms) {
    const fmtIso = function (d) { return Utilities.formatDate(d, 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd'); };
    for (let r = 0; r < sbRooms.length; r++) {
      if (MailApp.getRemainingDailyQuota() < 2) break;
      const room = sbRooms[r];
      const dueDay = Number(room.paymentDueDay || 5);
      const dueThisMonth = new Date(now.getFullYear(), now.getMonth(), dueDay);
      const dueNextMonth = new Date(now.getFullYear(), now.getMonth() + 1, dueDay);
      const remindBeforeThis = new Date(dueThisMonth.getTime()); remindBeforeThis.setDate(remindBeforeThis.getDate() - CONFIG.REMIND_DAYS_BEFORE_DUE);
      const remindBeforeNext = new Date(dueNextMonth.getTime()); remindBeforeNext.setDate(remindBeforeNext.getDate() - CONFIG.REMIND_DAYS_BEFORE_DUE);
      const overdueDate = new Date(dueThisMonth.getTime()); overdueDate.setDate(overdueDate.getDate() + 2);
      const isRemindBefore = todayIso === fmtIso(remindBeforeThis) || todayIso === fmtIso(remindBeforeNext);
      const isDueDay = todayIso === fmtIso(dueThisMonth);
      const isOverdue = todayIso === fmtIso(overdueDate);
      if (!isRemindBefore && !isDueDay && !isOverdue) continue;
      const computed = computeRoomDebtsFromState_(room);
      if (!computed.debts.length) continue;
      let urgency = 'Sắp đến hạn đóng tiền (Còn ' + CONFIG.REMIND_DAYS_BEFORE_DUE + ' ngày)';
      if (isDueDay) urgency = 'Hôm nay là hạn chót đóng tiền (Ngày ' + dueDay + ')';
      else if (isOverdue) urgency = 'Nhắc lại: Đã quá hạn đóng tiền (Ngày ' + dueDay + ')';
      const monthStr = getCurrentMonthKey_();
      sendPaymentEmailsToDebts_(room.roomName, monthStr, dueDay, computed.grandTotal, computed.debts, urgency, computed.qrMap);
    }
    return;
  }
  const allRooms = getAllConfiguredRooms_();

  for (let r = 0; r < allRooms.length; r++) {
    if (MailApp.getRemainingDailyQuota() < 2) {
      Logger.log('⚠️ Dừng sớm guiEmailDongTienDinhKy vì sắp hết hạn mức Gmail trong ngày.');
      break;
    }
    const roomCode = allRooms[r];
    const dueDay = Number(getRoomConfigValue_(roomCode, 'paymentDueDay', '5'));

    // Tính chính xác ngày nhắc trước hạn (kể cả khi dueDay = 1 hoặc 2, tự lùi sang cuối tháng trước)
    const dueThisMonth = new Date(now.getFullYear(), now.getMonth(), dueDay);
    const dueNextMonth = new Date(now.getFullYear(), now.getMonth() + 1, dueDay);
    const remindBeforeThis = new Date(dueThisMonth.getTime());
    remindBeforeThis.setDate(remindBeforeThis.getDate() - CONFIG.REMIND_DAYS_BEFORE_DUE);
    const remindBeforeNext = new Date(dueNextMonth.getTime());
    remindBeforeNext.setDate(remindBeforeNext.getDate() - CONFIG.REMIND_DAYS_BEFORE_DUE);
    const overdueDate = new Date(dueThisMonth.getTime());
    overdueDate.setDate(overdueDate.getDate() + 2);

    const fmtIso = function (d) { return Utilities.formatDate(d, 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd'); };
    const isRemindBefore = todayIso === fmtIso(remindBeforeThis) || todayIso === fmtIso(remindBeforeNext);
    const isDueDay = todayIso === fmtIso(dueThisMonth);
    const isOverdue = todayIso === fmtIso(overdueDate);

    if (!isRemindBefore && !isDueDay && !isOverdue) continue;

    const debts = readDebtsSheet_(roomCode);
    if (!debts.length) continue;

    const roomName = getRoomConfigValue_(roomCode, 'roomName', 'Phòng của tôi');
    const monthStr = getRoomConfigValue_(roomCode, 'month', getCurrentMonthKey_());
    const grandTotal = Number(getRoomConfigValue_(roomCode, 'grandTotal', '0'));
    const qrMap = readQrMap_(roomCode);

    let urgency = `Sắp đến hạn đóng tiền (Còn ${CONFIG.REMIND_DAYS_BEFORE_DUE} ngày)`;
    if (isDueDay) urgency = `Hôm nay là hạn chót đóng tiền (Ngày ${dueDay})`;
    else if (isOverdue) urgency = `Nhắc lại: Đã quá hạn đóng tiền (Ngày ${dueDay})`;

    sendPaymentEmailsToDebts_(roomName, monthStr, dueDay, grandTotal, debts, urgency, qrMap);
  }
}

// ============================================================================
// 6. HÀM CÀI ĐẶT NHANH (CHẠY 1 LẦN TRONG APPS SCRIPT)
// ============================================================================

function caiDatLichTuDong() {
  khoiTao3TrangTinhFeedback();

  ScriptApp.getProjectTriggers().forEach(function (t) {
    const fn = t.getHandlerFunction();
    if (fn === 'guiEmailTrucNhatHangNgay' || fn === 'guiEmailDongTienDinhKy') {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger('guiEmailTrucNhatHangNgay')
    .timeBased()
    .everyDays(1)
    .atHour(7)
    .nearMinute(30)
    .create();

  ScriptApp.newTrigger('guiEmailDongTienDinhKy')
    .timeBased()
    .everyDays(1)
    .atHour(8)
    .nearMinute(0)
    .create();

  Logger.log('✅ Đã tạo 3 trang tính Feedback & bật lịch gửi Gmail tự động mỗi sáng!');
}

// ============================================================================
// 7. GỬI EMAIL HTML KÈM NHÚNG ẢNH MÃ QR CHUYỂN KHOẢN (INLINE CID)
// ============================================================================

function sendPaymentEmailsToDebts_(roomName, monthStr, dueDay, grandTotal, debts, headline, qrMap) {
  debts.forEach(function (d) {
    if (!d.memberEmail) return;
    if (MailApp.getRemainingDailyQuota() < 1) return;

    const inlineImages = {};
    const payees = Array.isArray(d.payees) && d.payees.length
      ? d.payees
      : [{
          payerName: d.payeeName || 'Chủ phòng / Người ứng trước',
          amount: d.amountOwed,
          items: [],
          qrImage: d.qrImage || ''
        }];

    let qrBlocksHtml = '';
    payees.forEach(function (p, idx) {
      const qrData = (p.qrImage || (qrMap && qrMap[p.payerName]) || '').trim();
      let imgTag = '';

      if (qrData.indexOf('data:image/') === 0) {
        const blob = dataUrlToBlob_(qrData, 'qr_chuyen_khoan_' + idx);
        if (blob) {
          const cid = 'qr_img_' + idx;
          inlineImages[cid] = blob;
          imgTag = `<div style="margin-top:10px;text-align:center"><img src="cid:${cid}" alt="Mã QR chuyển khoản ${escapeHtml_(p.payerName)}" style="width:220px;max-width:100%;height:auto;border-radius:12px;border:1px solid #e2e8f0;padding:6px;background:#ffffff" /></div>`;
        }
      } else if (qrData.indexOf('http') === 0 || CONFIG.DEFAULT_QR_IMAGE_URL) {
        const imgUrl = qrData.indexOf('http') === 0 ? qrData : CONFIG.DEFAULT_QR_IMAGE_URL;
        imgTag = `<div style="margin-top:10px;text-align:center"><img src="${escapeHtml_(imgUrl)}" alt="Mã QR chuyển khoản" style="width:220px;max-width:100%;height:auto;border-radius:12px;border:1px solid #e2e8f0;padding:6px;background:#ffffff" /></div>`;
      } else {
        imgTag = `<p style="margin:8px 0 0;font-size:12px;color:#64748b"><i>(${escapeHtml_(p.payerName)} chưa tải ảnh QR lên web — bạn có thể hỏi trực tiếp hoặc xem trên RoomMate Hub)</i></p>`;
      }

      const itemsLine = Array.isArray(p.items) && p.items.length
        ? `<div style="font-size:12px;color:#475569;margin-top:3px">Các khoản: ${escapeHtml_(p.items.join(', '))}</div>`
        : '';

      qrBlocksHtml += `
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px;margin-top:12px">
          <div style="font-size:13px;font-weight:700;color:#0f172a">
            🏦 Chuyển cho: <span style="color:#1d4ed8">${escapeHtml_(p.payerName)}</span> — <span style="color:#c2410c">${formatVND_(p.amount)}</span>
          </div>
          ${itemsLine}
          ${imgTag}
        </div>`;
    });

    const subject = `[RoomMate Hub] ${headline} — Cần đóng ${formatVND_(d.amountOwed)}`;
    const html = buildEmailCard_(
      `💰 ${escapeHtml_(headline)}`,
      '#ea580c',
      `<p style="margin:0 0 12px">Chào <b>${escapeHtml_(d.memberName)}</b>,</p>
       <p style="margin:0 0 14px">Dưới đây là thông báo đóng tiền phòng <b>${escapeHtml_(roomName)}</b> kỳ <b>tháng ${escapeHtml_(monthStr)}</b>:</p>
       <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:14px 16px;margin-bottom:14px">
         <div style="font-size:12px;color:#9a3412;font-weight:600;text-transform:uppercase">Tổng số tiền bạn cần đóng</div>
         <div style="font-size:22px;font-weight:800;color:#c2410c;margin-top:4px">${formatVND_(d.amountOwed)}</div>
         <div style="font-size:13px;color:#475569;margin-top:6px">
           • Hạn đóng tiền: <b>Ngày ${dueDay} hàng tháng</b><br>
           • Số khoản chưa thanh toán: <b>${d.itemCount || 1} khoản</b><br>
           • Tổng chi cả phòng tháng ${escapeHtml_(monthStr)}: <b>${formatVND_(grandTotal)}</b>
         </div>
       </div>
       <div style="font-size:13px;font-weight:700;color:#0f172a;margin-top:6px">Quét mã QR bên dưới để chuyển khoản:</div>
       ${qrBlocksHtml}
       <p style="margin:14px 0 0;color:#475569;font-size:13px">Chuyển khoản xong bạn nhớ báo trên RoomMate Hub để đánh dấu đã đóng nhé! ❤️</p>`
    );

    const options = {
      to: String(d.memberEmail).trim(),
      subject: subject,
      name: CONFIG.SENDER_NAME,
      body: stripHtml_(html),
      htmlBody: html
    };
    if (Object.keys(inlineImages).length > 0) {
      options.inlineImages = inlineImages;
    }
    MailApp.sendEmail(options);
  });
}

function sendDutyEmail_(toEmail, memberName, roomName, dateIso, taskName, isTomorrow) {
  const whenText = isTomorrow
    ? `ngày mai (${formatDateVN_(dateIso)})`
    : `hôm nay (${formatDateVN_(dateIso)})`;
  const title = isTomorrow ? '📅 Nhắc trước lịch trực nhật ngày mai' : '🧹 Hôm nay đến lượt bạn trực nhật!';
  const color = isTomorrow ? '#0284c7' : '#1d4ed8';
  const subject = `[RoomMate Hub] ${isTomorrow ? 'Nhắc trước: Ngày mai' : 'Hôm nay'} đến lượt trực nhật: ${taskName}`;

  const html = buildEmailCard_(
    title,
    color,
    `<p style="margin:0 0 12px">Chào <b>${escapeHtml_(memberName)}</b>,</p>
     <p style="margin:0 0 14px">Nhắc nhẹ từ <b>${escapeHtml_(roomName)}</b>: ${whenText} đến lượt bạn thực hiện công việc trực nhật dưới đây:</p>
     <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:14px 16px;margin-bottom:14px">
       <div style="font-size:12px;color:#1e40af;font-weight:600;text-transform:uppercase">Công việc trực nhật</div>
       <div style="font-size:16px;font-weight:800;color:#0f172a;margin-top:4px">${escapeHtml_(taskName)}</div>
       <div style="font-size:12px;color:#475569;margin-top:4px">Ngày thực hiện: <b>${formatDateVN_(dateIso)}</b></div>
     </div>
     <p style="margin:0;color:#475569;font-size:13px">Sau khi làm xong, bạn nhớ mở RoomMate Hub tick hoàn thành nhé! ❤️</p>`
  );

  MailApp.sendEmail({
    to: String(toEmail).trim(),
    subject: subject,
    name: CONFIG.SENDER_NAME,
    body: stripHtml_(html),
    htmlBody: html
  });
}

function dataUrlToBlob_(dataUrl, baseName) {
  try {
    const match = String(dataUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) return null;
    const mime = match[1];
    const b64 = match[2];
    const ext = mime.indexOf('png') !== -1 ? '.png' : '.jpg';
    const bytes = Utilities.base64Decode(b64);
    return Utilities.newBlob(bytes, mime, baseName + ext);
  } catch (e) {
    Logger.log('dataUrlToBlob_ error: ' + e);
    return null;
  }
}

function buildEmailCard_(title, accentColor, innerHtml) {
  return `
    <div style="font-family:'Segoe UI',Arial,sans-serif;background:#f1f5f9;padding:24px 12px">
      <div style="max-width:540px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
        <div style="background:${accentColor};color:#ffffff;padding:16px 20px;font-size:15px;font-weight:700">
          ${title}
        </div>
        <div style="padding:20px;color:#1e293b;font-size:14px;line-height:1.6">
          ${innerHtml}
        </div>
        <div style="padding:12px 20px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b">
          Email được gửi tự động từ hệ thống quản lý phòng RoomMate Hub.
        </div>
      </div>
    </div>`;
}

// ============================================================================
// 8. TIỆN ÍCH GOOGLE SHEETS ĐA PHÒNG (CẬP NHẬT THEO roomCode, KHÔNG XÓA PHÒNG KHÁC)
// ============================================================================

function getOrCreateSheet_(name, headers, headerBg) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0 && headers && headers.length) {
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground(headerBg || '#1d4ed8')
      .setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function replaceRoomRows_(sheet, colCount, roomCode, newRows) {
  const lastRow = sheet.getLastRow();
  const kept = [];
  if (lastRow > 1) {
    const existing = sheet.getRange(2, 1, lastRow - 1, colCount).getValues();
    for (let i = 0; i < existing.length; i++) {
      if (String(existing[i][0] || '').trim().toUpperCase() !== roomCode) {
        kept.push(existing[i]);
      }
    }
    sheet.getRange(2, 1, lastRow - 1, colCount).clearContent();
  }
  const combined = kept.concat(newRows);
  if (combined.length) {
    sheet.getRange(2, 1, combined.length, colCount).setValues(combined);
  }
}

function saveRoomConfig_(roomCode, kv) {
  const sheet = getOrCreateSheet_('CauHinh', ['Mã phòng', 'Khóa', 'Giá trị'], '#1d4ed8');
  const lastRow = sheet.getLastRow();
  const kept = [];
  const roomMap = {};
  if (lastRow > 1) {
    const values = sheet.getRange(2, 1, lastRow - 1, 3).getValues();
    for (let i = 0; i < values.length; i++) {
      const rc = String(values[i][0] || '').trim().toUpperCase();
      const k = String(values[i][1] || '');
      const v = values[i][2];
      if (!rc || !k) continue;
      if (rc === roomCode) {
        roomMap[k] = (v !== '' && v !== null && v !== undefined) ? String(v) : '';
      } else {
        kept.push([rc, k, v]);
      }
    }
    sheet.getRange(2, 1, lastRow - 1, 3).clearContent();
  }
  Object.keys(kv).forEach(function (k) { roomMap[k] = sanitizeSheetCell_(kv[k]); });
  const newRows = Object.keys(roomMap).map(function (k) { return [roomCode, k, roomMap[k]]; });
  const combined = kept.concat(newRows);
  if (combined.length) {
    sheet.getRange(2, 1, combined.length, 3).setValues(combined);
  }
}

function getAllConfiguredRooms_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('CauHinh');
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  const seen = {};
  const list = [];
  values.forEach(function (r) {
    const rc = String(r[0] || '').trim().toUpperCase();
    if (rc && !seen[rc]) {
      seen[rc] = true;
      list.push(rc);
    }
  });
  return list;
}

function getRoomConfigValue_(roomCode, key, fallback) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('CauHinh');
  if (!sheet || sheet.getLastRow() < 2) return fallback;
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0] || '').trim().toUpperCase() === roomCode && String(values[i][1]) === key) {
      const val = values[i][2];
      return (val !== '' && val !== null && val !== undefined) ? String(val) : fallback;
    }
  }
  return fallback;
}

function writeMembersSheet_(roomCode, members) {
  const sheet = getOrCreateSheet_('ThanhVien', ['Mã phòng', 'Họ tên', 'SĐT', 'Email'], '#1d4ed8');
  const rows = members.map(function (m) {
    return [roomCode, sanitizeSheetCell_(m.name || ''), sanitizeSheetCell_(m.phone || ''), sanitizeSheetCell_(m.email || '')];
  });
  replaceRoomRows_(sheet, 4, roomCode, rows);
}

function writeQrSheet_(roomCode, membersQr, warnings) {
  const sheet = getOrCreateSheet_('MaQR', ['Mã phòng', 'Thành viên nhận tiền', 'Ảnh QR (DataURL / Link)'], '#0f766e');
  const validRows = [];
  membersQr.forEach(function (m) {
    if (!m.name || !m.qrImage) return;
    if (String(m.qrImage).length >= 48000) {
      if (Array.isArray(warnings)) warnings.push(`Ảnh QR của ${m.name} vượt 48.000 ký tự nên chưa lưu vào Google Sheet.`);
      return;
    }
    validRows.push([roomCode, sanitizeSheetCell_(m.name), String(m.qrImage)]);
  });
  replaceRoomRows_(sheet, 3, roomCode, validRows);
}

function readQrMap_(roomCode) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('MaQR');
  const map = {};
  if (!sheet || sheet.getLastRow() < 2) return map;
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getValues();
  values.forEach(function (r) {
    if (String(r[0] || '').trim().toUpperCase() === roomCode && r[1] && r[2]) {
      map[String(r[1]).trim()] = String(r[2]).trim();
    }
  });
  return map;
}

function writeScheduleSheet_(roomCode, schedule) {
  const sheet = getOrCreateSheet_('LichTrucNhat', [
    'Mã phòng', 'Ngày (YYYY-MM-DD)', 'Thứ', 'Người trực', 'SĐT', 'Email', 'Công việc', 'Đã xong'
  ], '#1d4ed8');
  const rows = schedule.map(function (s) {
    return [
      roomCode,
      sanitizeSheetCell_(s.date || ''),
      sanitizeSheetCell_(s.dayLabel || ''),
      sanitizeSheetCell_(s.memberName || ''),
      sanitizeSheetCell_(s.memberPhone || ''),
      sanitizeSheetCell_(s.memberEmail || ''),
      sanitizeSheetCell_(s.taskName || ''),
      s.done ? 'Có' : 'Chưa'
    ];
  });
  replaceRoomRows_(sheet, 8, roomCode, rows);
}

function readScheduleSheet_(roomCode) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('LichTrucNhat');
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
  return values.filter(function (r) {
    return String(r[0] || '').trim().toUpperCase() === roomCode && r[1];
  }).map(function (r) {
    const dateVal = r[1] instanceof Date
      ? Utilities.formatDate(r[1], 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd')
      : String(r[1]).trim();
    return {
      date: dateVal,
      dayLabel: String(r[2] || ''),
      memberName: String(r[3] || ''),
      memberPhone: String(r[4] || ''),
      memberEmail: String(r[5] || ''),
      taskName: String(r[6] || ''),
      done: String(r[7] || '').toLowerCase() === 'có'
    };
  });
}

function writeDebtsSheet_(roomCode, debts, monthStr, dueDay) {
  const sheet = getOrCreateSheet_('CongNo', [
    'Mã phòng', 'Tháng', 'Thành viên', 'SĐT', 'Email', 'Số tiền cần đóng (VNĐ)', 'Số khoản chưa đóng', 'Hạn đóng tiền', 'Chi tiết người nhận (JSON)'
  ], '#ea580c');
  const rows = debts.map(function (d) {
    const lightPayees = Array.isArray(d.payees)
      ? d.payees.map(function (p) {
          return { payerName: p.payerName, amount: p.amount, items: p.items || [] };
        })
      : [];
    return [
      roomCode,
      sanitizeSheetCell_(monthStr),
      sanitizeSheetCell_(d.memberName || ''),
      sanitizeSheetCell_(d.memberPhone || ''),
      sanitizeSheetCell_(d.memberEmail || ''),
      Number(d.amountOwed || 0),
      Number(d.itemCount || 1),
      'Ngày ' + dueDay + ' hàng tháng',
      JSON.stringify(lightPayees)
    ];
  });
  replaceRoomRows_(sheet, 9, roomCode, rows);
}

function readDebtsSheet_(roomCode) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('CongNo');
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 9).getValues();
  return values.filter(function (r) {
    return String(r[0] || '').trim().toUpperCase() === roomCode && r[2] && Number(r[5]) > 0;
  }).map(function (r) {
    let payees = [];
    try {
      if (r[8]) payees = JSON.parse(String(r[8]));
    } catch (e) {}
    return {
      month: String(r[1] || ''),
      memberName: String(r[2] || ''),
      memberPhone: String(r[3] || ''),
      memberEmail: String(r[4] || ''),
      amountOwed: Number(r[5] || 0),
      itemCount: Number(r[6] || 1),
      payees: payees
    };
  });
}

function sanitizeSheetCell_(val) {
  const s = String(val === null || val === undefined ? '' : val);
  if (/^[\s]*[=+\-@\t\r]/.test(s)) return "'" + s;
  return s;
}

function formatVND_(amount) {
  const num = Math.round(Number(amount) || 0);
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ';
}

function getTodayIso_(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + (offsetDays || 0));
  return Utilities.formatDate(d, 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd');
}

function getCurrentMonthKey_() {
  return Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM');
}

function formatDateVN_(iso) {
  const parts = String(iso || '').split('-');
  if (parts.length !== 3) return iso;
  return parts[2] + '/' + parts[1] + '/' + parts[0];
}

function escapeHtml_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripHtml_(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ============================================================================
// 9. XÁC MINH GMAIL BẰNG MÃ OTP 6 SỐ (CHỐNG HTML INJECTION & CHỐNG DÒ MÃ)
// ============================================================================

function handleSendEmailOtp_(data) {
  let email = String(data.email || '').trim().toLowerCase();
  let rawName = String(data.name || 'bạn').trim();
  const rawPurpose = String(data.purpose || 'Xác minh Email RoomMate Hub').trim();

  // Nếu gửi OTP đặt lại mật khẩu qua resetPhone -> tự tra email thật trên máy chủ để không lộ email ra client
  if (!email && data && data.resetPhone) {
    const rPhone = normalizePhoneServer_(data.resetPhone);
    const sbCfg = getSupabaseConfig_();
    if (sbCfg && rPhone) {
      const uRes = supabaseRequest_(sbCfg, 'get', 'rm_users?select=name,email&phone=eq.' + encodeURIComponent(rPhone) + '&limit=1');
      if (uRes.ok && Array.isArray(uRes.data) && uRes.data.length) {
        email = String(uRes.data[0].email || '').trim().toLowerCase();
        if (uRes.data[0].name) rawName = String(uRes.data[0].name).trim();
      }
    } else if (rPhone) {
      const sheet = getOrCreateSheet_('Users', USERS_HEADERS, '#0f172a');
      const vals = sheet.getDataRange().getValues();
      for (let i = 1; i < vals.length; i++) {
        if (normalizePhoneServer_(vals[i][2]) === rPhone) {
          email = String(vals[i][3] || '').trim().toLowerCase();
          if (vals[i][1]) rawName = String(vals[i][1]).trim();
          break;
        }
      }
    }
  }

  // Nếu là OTP sửa hồ sơ -> bắt buộc đã đăng nhập
  if (data && data.requireAuth && !verifySessionToken_(data.sessionToken)) {
    return { ok: false, code: 'auth_required', error: 'Vui lòng đăng nhập lại để yêu cầu mã OTP.' };
  }

  const name = escapeHtml_(rawName);
  const purpose = escapeHtml_(rawPurpose);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return { ok: false, error: 'Địa chỉ Email không hợp lệ hoặc tài khoản chưa gắn Email.' };
  }
  if (MailApp.getRemainingDailyQuota() < 1) {
    return { ok: false, error: 'Hệ thống đã chạm giới hạn gửi Gmail hôm nay. Vui lòng thử lại ngày mai.' };
  }

  const cache = CacheService.getScriptCache();
  const rateKey = 'otp_rate_' + email;
  if (cache.get(rateKey)) {
    return { ok: false, error: 'Vui lòng chờ 60 giây trước khi yêu cầu gửi lại mã OTP.' };
  }
  const globalCount = Number(cache.get('otp_global_10m') || '0');
  if (globalCount >= 20) {
    return { ok: false, error: 'Hệ thống đang nhận quá nhiều yêu cầu OTP. Vui lòng thử lại sau ít phút.' };
  }
  cache.put('otp_global_10m', String(globalCount + 1), 600);

  const code = String(Math.floor(100000 + Math.random() * 900000));
  cache.put('otp_code_' + email, code, 600);
  cache.put('otp_tries_' + email, '0', 600);
  cache.put(rateKey, '1', 60);

  const subject = `[RoomMate Hub] Mã xác minh Gmail: ${code}`;
  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;">
      <h2 style="margin:0 0 12px;color:#1d4ed8;">RoomMate Hub</h2>
      <p style="font-size:14px;color:#334155;">Chào <strong>${name}</strong>,</p>
      <p style="font-size:14px;color:#334155;">Mã xác minh cho yêu cầu <strong>${purpose}</strong> của bạn là:</p>
      <div style="margin:20px 0;padding:16px;background:#eff6ff;border:1px dashed #3b82f6;border-radius:12px;text-align:center;">
        <span style="font-size:28px;font-weight:bold;letter-spacing:6px;color:#1e3a8a;">${code}</span>
      </div>
      <p style="font-size:12px;color:#64748b;">Mã này có hiệu lực trong <strong>10 phút</strong> (tối đa ${CONFIG.MAX_OTP_ATTEMPTS} lần nhập sai). Nếu bạn không yêu cầu, hãy bỏ qua email này.</p>
    </div>
  `;

  MailApp.sendEmail({
    to: email,
    subject: subject,
    name: CONFIG.SENDER_NAME,
    body: `Mã xác minh RoomMate Hub của bạn là: ${code} (hiệu lực 10 phút).`,
    htmlBody: htmlBody
  });

  return { ok: true, sent: true };
}


// ============================================================================
// SESSION TOKEN BẢO MẬT (HMAC-SHA256 KÝ BẰNG KHÓA CHỈ CÓ TRÊN SERVER)
// ============================================================================
function getSessionSigningSecret_() {
  const props = PropertiesService.getScriptProperties();
  return String(
    props.getProperty('SESSION_SECRET') ||
    props.getProperty('SUPABASE_SERVICE_ROLE_KEY') ||
    props.getProperty('SUPABASE_SECRET_KEY') ||
    props.getProperty('API_SECRET') ||
    'rmh_fallback_secret'
  ).trim();
}

function hmacSha256Hex_(message, secret) {
  const sigBytes = Utilities.computeHmacSha256Signature(String(message || ''), String(secret || ''), Utilities.Charset.UTF_8);
  return sigBytes.map(function (b) {
    return ('0' + (b & 0xFF).toString(16)).slice(-2);
  }).join('');
}

function issueSessionToken_(user) {
  if (!user) return '';
  const payloadObj = {
    uid: String(user.id || '').trim(),
    phone: normalizePhoneServer_(user.phone || ''),
    email: String(user.email || '').trim().toLowerCase(),
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000
  };
  const payloadB64 = Utilities.base64EncodeWebSafe(JSON.stringify(payloadObj));
  const sig = hmacSha256Hex_(payloadB64, getSessionSigningSecret_());
  return payloadB64 + '.' + sig;
}

function verifySessionToken_(token) {
  const raw = String(token || '').trim();
  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  const payloadB64 = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = hmacSha256Hex_(payloadB64, getSessionSigningSecret_());
  if (sig !== expected) return null;
  try {
    const jsonStr = Utilities.newBlob(Utilities.base64DecodeWebSafe(payloadB64)).getDataAsString('UTF-8');
    const obj = JSON.parse(jsonStr);
    if (!obj || !obj.exp || Number(obj.exp) < Date.now()) return null;
    return {
      uid: String(obj.uid || '').trim(),
      phone: normalizePhoneServer_(obj.phone || ''),
      email: String(obj.email || '').trim().toLowerCase()
    };
  } catch (e) {
    return null;
  }
}

function isActorMemberOfRoom_(room, actor) {
  if (!room || !actor) return false;
  const members = Array.isArray(room.members) ? room.members : [];
  return members.some(function (m) {
    if (!m) return false;
    const mPhone = normalizePhoneServer_(m.phone || '');
    const mUid = String(m.userId || '').trim();
    return (actor.uid && mUid && mUid === actor.uid) || (actor.phone && mPhone && mPhone === actor.phone);
  });
}

const SERVER_ADMIN_PHONES_ = ['0812097193', '0942231599', '0372009446'];
const SERVER_ADMIN_EMAILS_ = ['anhvutuan19112007@gmail.com'];

function isActorServerAdmin_(actor) {
  if (!actor) return false;
  if (actor.phone && SERVER_ADMIN_PHONES_.indexOf(actor.phone) !== -1) return true;
  if (actor.email && SERVER_ADMIN_EMAILS_.indexOf(actor.email) !== -1) return true;
  return false;
}

function handleVerifyEmailOtp_(data) {
  const email = String(data.email || '').trim().toLowerCase();
  const code = String(data.code || '').trim();
  if (!email || !/^\d{6}$/.test(code)) {
    return { ok: false, verified: false, error: 'Mã OTP không đúng định dạng.' };
  }
  const cache = CacheService.getScriptCache();
  const key = 'otp_code_' + email;
  const triesKey = 'otp_tries_' + email;
  const saved = cache.get(key);
  if (!saved) {
    return { ok: false, verified: false, error: 'Mã OTP đã hết hạn hoặc bị khóa do nhập sai quá nhiều lần. Hãy bấm gửi lại.' };
  }
  if (saved !== code) {
    const tries = Number(cache.get(triesKey) || '0') + 1;
    if (tries >= CONFIG.MAX_OTP_ATTEMPTS) {
      cache.remove(key);
      cache.remove(triesKey);
      return { ok: false, verified: false, error: 'Nhập sai quá 5 lần. Mã OTP đã bị hủy, vui lòng gửi lại mã mới.' };
    }
    cache.put(triesKey, String(tries), 600);
    return { ok: false, verified: false, error: `Mã OTP không chính xác (còn ${CONFIG.MAX_OTP_ATTEMPTS - tries} lần thử).` };
  }
  cache.remove(key);
  cache.remove(triesKey);
  return { ok: true, verified: true };
}

// ============================================================================
// 10. LƯU & ĐỒNG BỘ PHÒNG ĐA THIẾT BỊ (VERSION + TỰ ĐỘNG GỘP CHỐNG GHI ĐÈ)
// ============================================================================

const ROOMS_HEADERS = [
  'Mã phòng',
  'Tên phòng',
  'Ngày hạn đóng',
  'Thành viên (JSON)',
  'Cập nhật lần cuối',
  'Phiên bản',
  'Dữ liệu phòng (JSON)',
  'Người sửa cuối'
];

const USERS_HEADERS = [
  'User ID',
  'Họ và tên',
  'Số điện thoại',
  'Email',
  'Đã xác minh Email',
  'Mã phòng',
  'Password Hash (SHA-256)',
  'Password Salt',
  'Ngày tạo',
  'Đăng nhập gần nhất'
];

const GEMINI_KEYS_HEADERS = [
  'API Key',
  'Trạng thái (ON/OFF)',
  'Ghi chú'
];

function khoiTaoHeThongMultiUser() {
  khoiTao3TrangTinhFeedback();
  getOrCreateSheet_('Users', USERS_HEADERS, '#0f172a');
  ensureRoomsSheetColumns_();
  getOrCreateSheet_('Gemini_Keys', GEMINI_KEYS_HEADERS, '#7c3aed');
  Logger.log('✅ Đã khởi tạo đầy đủ các trang tính: Users, Rooms, Gemini_Keys và 3 tab Feedback!');
}

function ensureRoomsSheetColumns_() {
  const sheet = getOrCreateSheet_('Rooms', ROOMS_HEADERS, '#1d4ed8');
  // Nếu sheet Rooms cũ chỉ có 5 cột -> tự bổ sung 3 cột mới ở hàng tiêu đề mà không mất dữ liệu cũ
  const lastCol = Math.max(sheet.getLastColumn(), 5);
  if (lastCol < ROOMS_HEADERS.length) {
    const headerRange = sheet.getRange(1, 1, 1, ROOMS_HEADERS.length);
    headerRange.setValues([ROOMS_HEADERS]);
    headerRange.setFontWeight('bold');
    headerRange.setBackground('#1d4ed8');
    headerRange.setFontColor('#ffffff');
  }
  return sheet;
}

function normalizePhoneServer_(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.indexOf('84') === 0 && digits.length === 11) {
    digits = '0' + digits.slice(2);
  }
  return digits;
}

function sha256SaltedServer_(secret, salt) {
  const payload = String(salt || 'rmhub_v2') + '::' + String(secret || '');
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, payload, Utilities.Charset.UTF_8);
  const hex = bytes.map(function (b) {
    const v = b < 0 ? b + 256 : b;
    return (v < 16 ? '0' : '') + v.toString(16);
  }).join('');
  return 'sha256_' + hex;
}

function mergeArrayById_(serverArr, incomingArr, deletedMap, mergeItemFn) {
  const sArr = Array.isArray(serverArr) ? serverArr : [];
  const iArr = Array.isArray(incomingArr) ? incomingArr : [];
  const byId = {};
  const order = [];

  sArr.forEach(function (item) {
    if (!item || typeof item !== 'object') return;
    const id = String(item.id || '');
    if (id && deletedMap[id]) return;
    if (id) {
      byId[id] = item;
      order.push(id);
    }
  });

  iArr.forEach(function (item) {
    if (!item || typeof item !== 'object') return;
    const id = String(item.id || '');
    if (id && deletedMap[id]) return;
    if (!id) return;
    if (byId[id]) {
      byId[id] = mergeItemFn ? mergeItemFn(byId[id], item) : item;
    } else {
      byId[id] = item;
      order.push(id);
    }
  });

  return order.map(function (id) { return byId[id]; });
}

function mergeExpenseItems_(serverExp, incomingExp) {
  const mergedPaid = {};
  const sPaid = (serverExp && serverExp.paidMap && typeof serverExp.paidMap === 'object') ? serverExp.paidMap : {};
  const iPaid = (incomingExp && incomingExp.paidMap && typeof incomingExp.paidMap === 'object') ? incomingExp.paidMap : {};
  Object.keys(sPaid).forEach(function (k) { mergedPaid[k] = sPaid[k]; });
  const iProofsCheck = (incomingExp && incomingExp.paymentProofs && typeof incomingExp.paymentProofs === 'object') ? incomingExp.paymentProofs : {};
  Object.keys(iPaid).forEach(function (k) {
    const pStatus = iProofsCheck[k] && iProofsCheck[k].status;
    if (iPaid[k] === false && (pStatus === 'reverted' || pStatus === 'rejected')) {
      mergedPaid[k] = false;
    } else if (iPaid[k] === true || mergedPaid[k] !== true) {
      mergedPaid[k] = iPaid[k];
    }
  });

  const mergedProofs = {};
  const sProofs = (serverExp && serverExp.paymentProofs && typeof serverExp.paymentProofs === 'object') ? serverExp.paymentProofs : {};
  const iProofs = (incomingExp && incomingExp.paymentProofs && typeof incomingExp.paymentProofs === 'object') ? incomingExp.paymentProofs : {};
  Object.keys(sProofs).forEach(function (k) { mergedProofs[k] = sProofs[k]; });
  Object.keys(iProofs).forEach(function (k) { mergedProofs[k] = iProofs[k]; });

  return Object.assign({}, serverExp, incomingExp, {
    paidMap: mergedPaid,
    paymentProofs: mergedProofs
  });
}

function maskName_(name) {
  const s = String(name || '').trim();
  if (!s) return '***';
  return s.split(/\s+/).map(function (w) {
    return w.length <= 1 ? '*' : (w.charAt(0) + '***');
  }).join(' ');
}

function maskEmail_(email) {
  const s = String(email || '').trim().toLowerCase();
  const idx = s.indexOf('@');
  if (idx <= 0) return '';
  const local = s.slice(0, idx);
  const domain = s.slice(idx);
  return (local.length <= 2 ? local.charAt(0) + '***' : local.slice(0, 2) + '***') + domain;
}

function isActorRoomOwner_(room, actor) {
  if (!room || !actor) return false;
  const members = Array.isArray(room.members) ? room.members : [];
  if (!members.length) return false;
  const owner = members.find(function (m) { return m && m.id === room.ownerMemberId; }) || members[0];
  if (!owner) return false;
  const aId = String(actor.uid || actor.id || '').trim();
  const aPhone = normalizePhoneServer_(actor.phone || '');
  if (aId && owner.userId && String(owner.userId).trim() === aId) return true;
  const oPhone = normalizePhoneServer_(owner.phone || '');
  return !!(aPhone && oPhone && oPhone === aPhone);
}

function enforceRoomWritePermissions_(serverRoom, finalRoom, actor) {
  if (!serverRoom || !finalRoom || !actor) return finalRoom;
  const isOwner = isActorRoomOwner_(serverRoom, actor);
  const isOwnerOrDeputy = isActorOwnerOrDeputy_(serverRoom, { id: actor.uid, phone: actor.phone });
  const aId = String(actor.uid || '').trim();
  const aPhone = normalizePhoneServer_(actor.phone || '');

  // Chỉ Chủ phòng mới được đổi quyền Chủ phòng / Phó phòng / feedbackAdmin
  if (!isOwner) {
    if (serverRoom.ownerMemberId !== undefined) finalRoom.ownerMemberId = serverRoom.ownerMemberId;
    if (serverRoom.deputyMemberId !== undefined) finalRoom.deputyMemberId = serverRoom.deputyMemberId;
    if (serverRoom.deputyMemberIds !== undefined) finalRoom.deputyMemberIds = serverRoom.deputyMemberIds;
    if (serverRoom.feedbackAdmin !== undefined) finalRoom.feedbackAdmin = serverRoom.feedbackAdmin;
  }

  // Chỉ Chủ phòng / Phó phòng mới được đổi cài đặt phòng
  if (!isOwnerOrDeputy) {
    if (serverRoom.roomName !== undefined) finalRoom.roomName = serverRoom.roomName;
    if (serverRoom.monthlyBudget !== undefined) finalRoom.monthlyBudget = serverRoom.monthlyBudget;
    if (serverRoom.paymentDueDay !== undefined) finalRoom.paymentDueDay = serverRoom.paymentDueDay;
    if (serverRoom.requireJoinApproval !== undefined) finalRoom.requireJoinApproval = serverRoom.requireJoinApproval;

    // Thành viên thường không được sửa ngày bận / QR / thông tin của thành viên khác hoặc xóa thành viên khác
    if (Array.isArray(serverRoom.members) && Array.isArray(finalRoom.members)) {
      const incomingById = {};
      finalRoom.members.forEach(function (m) { if (m && m.id) incomingById[m.id] = m; });
      finalRoom.members = serverRoom.members.map(function (sm) {
        if (!sm || !sm.id) return sm;
        const isSelf = (aId && sm.userId && String(sm.userId).trim() === aId) ||
                       (aPhone && normalizePhoneServer_(sm.phone) === aPhone);
        if (isSelf && incomingById[sm.id]) {
          return Object.assign({}, sm, incomingById[sm.id]);
        }
        return sm;
      });
    }
  }
  return finalRoom;
}

function filterRoomForViewer_(room, actor) {
  if (!room || typeof room !== 'object') return room;
  const isOwner = actor ? isActorRoomOwner_(room, actor) : false;
  const isAdmin = actor ? isActorServerAdmin_(actor) : false;
  if (isOwner || isAdmin) return room;
  const copy = Object.assign({}, room);
  delete copy.feedbackAdmin;
  if (Array.isArray(copy.feedbacks)) {
    const aPhone = actor ? normalizePhoneServer_(actor.phone || '') : '';
    copy.feedbacks = copy.feedbacks.filter(function (f) {
      if (!f) return false;
      const isPriv = !!(f.isPrivate || f.privateOnly || f.visibility === 'private');
      if (!isPriv) return true;
      const fPhone = normalizePhoneServer_(f.senderPhone || f.authorPhone || '');
      return !!(aPhone && fPhone && fPhone === aPhone);
    });
  }
  return copy;
}

function sanitizeQrImage_(val) {
  const s = typeof val === 'string' ? val.trim() : '';
  return (s.indexOf('data:image/') === 0 && s.length <= 220000) ? s : '';
}

function mergeRoomStates_(serverRoom, incomingRoom, deletedIds) {
  const deletedMap = {};
  const existingTombs = Array.isArray(serverRoom && serverRoom._tombstones) ? serverRoom._tombstones : [];
  const incomingTombs = Array.isArray(incomingRoom && incomingRoom._tombstones) ? incomingRoom._tombstones : [];
  existingTombs.concat(incomingTombs, Array.isArray(deletedIds) ? deletedIds : []).forEach(function (id) {
    if (id) deletedMap[String(id)] = true;
  });

  const merged = Object.assign({}, serverRoom, incomingRoom);
  merged.members = mergeArrayById_(serverRoom.members, incomingRoom.members, deletedMap, function (sM, iM) {
    const nextQr = sanitizeQrImage_(iM && iM.qrImage) || sanitizeQrImage_(sM && sM.qrImage);
    return Object.assign({}, sM, iM, { qrImage: nextQr });
  });
  merged.expenses = mergeArrayById_(serverRoom.expenses, incomingRoom.expenses, deletedMap, mergeExpenseItems_);
  merged.quickNotes = mergeArrayById_(serverRoom.quickNotes, incomingRoom.quickNotes, deletedMap);
  merged.trips = mergeArrayById_(serverRoom.trips, incomingRoom.trips, deletedMap);
  merged.tasks = mergeArrayById_(serverRoom.tasks, incomingRoom.tasks, deletedMap);
  delete merged.theme;
  merged.roomChatMessages = mergeArrayById_(serverRoom.roomChatMessages, incomingRoom.roomChatMessages, deletedMap).slice(-120).map(function (msg) {
    if (!msg || typeof msg !== 'object') return msg;
    const cleanMsg = Object.assign({}, msg);
    delete cleanMsg.html;
    return cleanMsg;
  });
  merged.history = mergeArrayById_(serverRoom.history, incomingRoom.history, deletedMap).slice(0, 60);
  merged.feedbacks = mergeArrayById_(serverRoom.feedbacks, incomingRoom.feedbacks, deletedMap).slice(0, 80);
  merged.joinRequests = mergeArrayById_(serverRoom.joinRequests, incomingRoom.joinRequests, deletedMap).slice(0, 50);

  if (Array.isArray(incomingRoom.schedule) && incomingRoom.schedule.length) {
    // Gộp trạng thái đã hoàn thành (done) theo từng ngày trực nhật để không mất tích xanh của người khác
    const sByDate = {};
    (Array.isArray(serverRoom.schedule) ? serverRoom.schedule : []).forEach(function (s) {
      if (s && s.date) sByDate[s.date] = s;
    });
    merged.schedule = incomingRoom.schedule.map(function (s) {
      const old = s && s.date ? sByDate[s.date] : null;
      if (old && old.done && !s.done && old.memberId === s.memberId) {
        return Object.assign({}, s, { done: true });
      }
      return s;
    });
  } else if (Array.isArray(serverRoom.schedule)) {
    merged.schedule = serverRoom.schedule;
  }

  merged._tombstones = Object.keys(deletedMap).slice(-120);
  return merged;
}

function sanitizeRoomForSheet_(roomObj, keepQrImages) {
  const copy = Object.assign({}, roomObj || {});
  if (Array.isArray(copy.members)) {
    copy.members = copy.members.map(function (m) {
      return {
        id: m.id || '',
        userId: m.userId || '',
        name: String(m.name || '').trim(),
        phone: String(m.phone || '').trim(),
        email: String(m.email || '').trim(),
        busyDays: Array.isArray(m.busyDays) ? m.busyDays : [],
        qrImage: keepQrImages ? sanitizeQrImage_(m.qrImage) : ''
      };
    });
  }
  // Giao diện Sáng/Tối là cài đặt riêng từng máy — không đồng bộ lên server
  delete copy.theme;
  if (Array.isArray(copy.roomChatMessages)) {
    copy.roomChatMessages = copy.roomChatMessages.map(function (msg) {
      if (!msg || typeof msg !== 'object') return msg;
      const cleanMsg = Object.assign({}, msg);
      delete cleanMsg.html; // Chặn XSS qua tin nhắn bot giả
      return cleanMsg;
    });
  }
  if (Array.isArray(copy.expenses)) {
    copy.expenses = copy.expenses.map(function (e) {
      if (!e || typeof e !== 'object') return e;
      const cleanProofs = {};
      if (e.paymentProofs && typeof e.paymentProofs === 'object') {
        Object.keys(e.paymentProofs).forEach(function (k) {
          const p = e.paymentProofs[k];
          if (!p || typeof p !== 'object') return;
          const keepFull = !!keepQrImages;
          cleanProofs[k] = Object.assign({}, p, {
            image: (!keepFull && typeof p.image === 'string' && p.image.length > 2000) ? '' : (p.image || ''),
            proofImage: (!keepFull && typeof p.proofImage === 'string' && p.proofImage.length > 2000) ? '' : (p.proofImage || '')
          });
        });
      }
      return Object.assign({}, e, { paymentProofs: cleanProofs });
    });
  }
  delete copy._deletedIds;
  return copy;
}

function stringifyRoomSafely_(roomObj) {
  let clean = sanitizeRoomForSheet_(roomObj);
  let json = JSON.stringify(clean);
  if (json.length > 45000 && Array.isArray(clean.roomChatMessages)) {
    clean.roomChatMessages = clean.roomChatMessages.slice(-40);
    json = JSON.stringify(clean);
  }
  if (json.length > 45000 && Array.isArray(clean.history)) {
    clean.history = clean.history.slice(0, 20);
    json = JSON.stringify(clean);
  }
  if (json.length > 48000 && Array.isArray(clean.feedbacks)) {
    clean.feedbacks = clean.feedbacks.slice(0, 20);
    json = JSON.stringify(clean);
  }
  return json;
}

// ============================================================================
// 10A. KẾT NỐI SUPABASE POSTGRESQL (ƯU TIÊN NẾU CÓ SUPABASE_URL & SERVICE_ROLE_KEY)
// ============================================================================

function getSupabaseConfig_() {
  const props = PropertiesService.getScriptProperties();
  const url = String(props.getProperty('SUPABASE_URL') || '').trim().replace(/\/+$/, '');
  const key = String(
    props.getProperty('SUPABASE_SERVICE_ROLE_KEY') ||
    props.getProperty('SUPABASE_SECRET_KEY') ||
    ''
  ).trim();
  if (!url || !key) return null;
  return { url: url, key: key };
}

function supabaseRequest_(cfg, method, pathAndQuery, bodyObj, extraHeaders) {
  const baseHeaders = {
    'apikey': cfg.key,
    'Content-Type': 'application/json'
  };
  // Chỉ gửi Authorization: Bearer với key JWT cũ (eyJ...); key mới sb_secret_... CHỈ gửi qua header apikey theo chuẩn Supabase
  if (cfg.key.indexOf('eyJ') === 0) {
    baseHeaders['Authorization'] = 'Bearer ' + cfg.key;
  }
  const headers = Object.assign(baseHeaders, extraHeaders || {});
  const opts = {
    method: String(method || 'get').toLowerCase(),
    headers: headers,
    muteHttpExceptions: true
  };
  if (bodyObj !== undefined && bodyObj !== null) {
    opts.payload = JSON.stringify(bodyObj);
  }
  const resp = UrlFetchApp.fetch(cfg.url + '/rest/v1/' + pathAndQuery, opts);
  const status = resp.getResponseCode();
  const raw = resp.getContentText() || '';
  let parsed = null;
  if (raw) {
    try { parsed = JSON.parse(raw); } catch (e) { parsed = raw; }
  }
  return { ok: status >= 200 && status < 300, status: status, data: parsed, raw: raw };
}

function handleSaveRoomSupabase_(cfg, roomCode, incomingRoom, baseVersion, updatedBy, deletedIds, hasFullState, actor, forceReplace, isInternalSave) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const getRes = supabaseRequest_(
      cfg,
      'get',
      'rm_rooms?select=room_code,room_name,payment_due_day,version,members,room_state&room_code=eq.' + encodeURIComponent(roomCode) + '&limit=1'
    );
    if (!getRes.ok) {
      return { ok: false, error: 'Lỗi đọc phòng từ Supabase (HTTP ' + getRes.status + ').' };
    }
    const rows = Array.isArray(getRes.data) ? getRes.data : [];

    if (!rows.length) {
      incomingRoom.version = 1;
      const cleanNew = sanitizeRoomForSheet_(incomingRoom, true);
      const ins = supabaseRequest_(cfg, 'post', 'rm_rooms', {
        room_code: roomCode,
        room_name: cleanNew.roomName || 'Phòng của tôi',
        payment_due_day: Number(cleanNew.paymentDueDay || 5),
        version: 1,
        members: cleanNew.members || [],
        room_state: cleanNew,
        updated_by: updatedBy
      }, { 'Prefer': 'return=representation' });
      if (ins.ok) {
        return { ok: true, storage: 'supabase', roomCode: roomCode, created: true, version: 1, merged: false };
      }
      if (ins.status === 409 && attempt === 0) continue; // Phòng vừa được tạo đồng thời -> đọc lại để gộp
      return { ok: false, error: 'Lỗi tạo phòng trên Supabase (HTTP ' + ins.status + ').' };
    }

    const row = rows[0];
    const serverVersion = Number(row.version || 1);
    const serverRoom = (row.room_state && typeof row.room_state === 'object' && Object.keys(row.room_state).length)
      ? row.room_state
      : {
          roomCode: roomCode,
          roomName: row.room_name || 'Phòng của tôi',
          paymentDueDay: Number(row.payment_due_day || 5),
          members: Array.isArray(row.members) ? row.members : []
        };

    // Chặn người ngoài hoặc thành viên đã bị xóa ghi đè dữ liệu phòng
    if (!isInternalSave && actor && !isActorMemberOfRoom_(serverRoom, actor)) {
      return { ok: false, code: 'not_member', error: 'Bạn không còn là thành viên của phòng ' + roomCode + ' nên không thể lưu dữ liệu.' };
    }

    let finalRoom = incomingRoom;
    let merged = false;
    const isOwnerActor = actor ? isActorRoomOwner_(serverRoom, actor) : false;
    if (forceReplace && isOwnerActor) {
      finalRoom = Object.assign({}, incomingRoom, { _tombstones: [] });
      merged = false;
    } else if ((baseVersion > 0 && baseVersion < serverVersion) || !hasFullState || attempt > 0) {
      finalRoom = mergeRoomStates_(serverRoom, incomingRoom, deletedIds);
      merged = (baseVersion > 0 && baseVersion < serverVersion) || attempt > 0;
    } else if (Array.isArray(deletedIds) && deletedIds.length) {
      const mergedTombs = Array.from(new Set((Array.isArray(serverRoom._tombstones) ? serverRoom._tombstones : []).concat(deletedIds))).slice(-120);
      finalRoom = Object.assign({}, incomingRoom, { _tombstones: mergedTombs });
    } else if (Array.isArray(serverRoom._tombstones) && serverRoom._tombstones.length) {
      finalRoom = Object.assign({}, incomingRoom, { _tombstones: serverRoom._tombstones.slice(-120) });
    }

    // Bảo toàn ảnh QR của thành viên đã có trên Supabase nếu client gửi lên chưa có bản QR mới
    if (serverRoom && Array.isArray(serverRoom.members) && Array.isArray(finalRoom.members)) {
      const serverQrById = {};
      serverRoom.members.forEach(function (sm) {
        const q = sanitizeQrImage_(sm && sm.qrImage);
        if (sm && sm.id && q) serverQrById[sm.id] = q;
      });
      finalRoom.members = finalRoom.members.map(function (m) {
        if (!m || typeof m !== 'object') return m;
        const ownQr = sanitizeQrImage_(m.qrImage);
        if (!ownQr && m.id && serverQrById[m.id]) {
          return Object.assign({}, m, { qrImage: serverQrById[m.id] });
        }
        return m;
      });
    }

    if (!isInternalSave && actor) finalRoom = enforceRoomWritePermissions_(serverRoom, finalRoom, actor);
    const nextVersion = serverVersion + 1;
    finalRoom.version = nextVersion;
    const cleanFinal = sanitizeRoomForSheet_(finalRoom, true);

    // Optimistic locking: chỉ cập nhật nếu version trên Supabase vẫn bằng serverVersion
    const patch = supabaseRequest_(
      cfg,
      'patch',
      'rm_rooms?room_code=eq.' + encodeURIComponent(roomCode) + '&version=eq.' + serverVersion,
      {
        room_name: cleanFinal.roomName || 'Phòng của tôi',
        payment_due_day: Number(cleanFinal.paymentDueDay || 5),
        version: nextVersion,
        members: cleanFinal.members || [],
        room_state: cleanFinal,
        updated_by: updatedBy
      },
      { 'Prefer': 'return=representation' }
    );
    if (!patch.ok) {
      return { ok: false, error: 'Lỗi lưu phòng lên Supabase (HTTP ' + patch.status + ').' };
    }
    const updatedRows = Array.isArray(patch.data) ? patch.data : [];
    if (updatedRows.length > 0) {
      const resp = { ok: true, storage: 'supabase', roomCode: roomCode, updated: true, version: nextVersion, merged: merged };
      if (merged) resp.room = cleanFinal;
      return resp;
    }
    // Nếu updatedRows rỗng -> vừa có người khác lưu trong cùng 1 mili-giây -> lặp lần 2 để tự động gộp
  }
  return { ok: false, error: 'Phòng đang có quá nhiều thao tác đồng thời, vui lòng thử lại sau 1 giây.' };
}

function handleGetRoomSupabase_(cfg, roomCode, sinceVersion, data) {
  const res = supabaseRequest_(
    cfg,
    'get',
    'rm_rooms?select=room_code,room_name,payment_due_day,version,members,room_state&room_code=eq.' + encodeURIComponent(roomCode) + '&limit=1'
  );
  if (!res.ok) {
    const sbMsg = (res.data && (res.data.message || res.data.error || res.data.hint)) || String(res.raw || '').slice(0, 180);
    return { ok: false, error: 'Lỗi tải phòng từ Supabase (HTTP ' + res.status + (sbMsg ? ': ' + sbMsg : '') + ').' };
  }
  const rows = Array.isArray(res.data) ? res.data : [];
  if (!rows.length) {
    return { ok: false, error: 'Không tìm thấy mã phòng ' + roomCode + ' trên Supabase.' };
  }
  const row = rows[0];
  const serverVersion = Number(row.version || 1);
  const fullRoom = (row.room_state && typeof row.room_state === 'object' && Object.keys(row.room_state).length)
    ? Object.assign({}, row.room_state, { roomCode: roomCode, version: serverVersion })
    : {
        roomCode: roomCode,
        roomName: row.room_name || 'Phòng của tôi',
        paymentDueDay: Number(row.payment_due_day || 5),
        members: Array.isArray(row.members) ? row.members : [],
        version: serverVersion
      };

  const actor = verifySessionToken_(data && data.sessionToken);
  if (data && data.previewOnly) {
    const isMem = actor ? isActorMemberOfRoom_(fullRoom, actor) : false;
    const reqs = Array.isArray(fullRoom.joinRequests) ? fullRoom.joinRequests : [];
    const pendingReq = actor ? reqs.find(function (r) {
      if (!r || r.status !== 'pending') return false;
      const rPhone = normalizePhoneServer_(r.phone || '');
      return (actor.uid && r.userId === actor.uid) || (actor.phone && rPhone === actor.phone);
    }) : null;
    return {
      ok: true,
      storage: 'supabase',
      preview: true,
      roomCode: roomCode,
      roomName: fullRoom.roomName || 'Phòng của tôi',
      requireJoinApproval: fullRoom.requireJoinApproval !== false,
      memberCount: Array.isArray(fullRoom.members) ? fullRoom.members.length : 0,
      isMember: isMem,
      pendingStatus: pendingReq ? 'pending' : ''
    };
  }

  if (!(data && data._internal)) {
    if (!actor) {
      return { ok: false, code: 'auth_required', error: 'Vui lòng đăng nhập lại để truy cập dữ liệu phòng.' };
    }
    if (!isActorMemberOfRoom_(fullRoom, actor)) {
      return { ok: false, code: 'not_member', error: 'Bạn không phải thành viên của phòng ' + roomCode + ' hoặc đã được xóa khỏi phòng.' };
    }
  }

  if (sinceVersion > 0 && sinceVersion >= serverVersion) {
    return { ok: true, storage: 'supabase', unchanged: true, version: serverVersion, roomCode: roomCode };
  }
  delete fullRoom.theme;
  const safeRoom = (data && data._internal) ? fullRoom : filterRoomForViewer_(fullRoom, actor);
  return { ok: true, storage: 'supabase', version: serverVersion, room: safeRoom };
}

function handleRegisterUserSupabase_(cfg, data) {
  const phone = normalizePhoneServer_(data.phone);
  const email = String(data.email || '').trim().toLowerCase();
  const name = String(data.name || '').trim();
  const userId = String(data.id || ('u_' + Date.now())).trim();
  const passwordHash = String(data.passwordHash || '').trim();
  const passwordSalt = String(data.passwordSalt || '').trim();
  const roomCode = data.roomCode ? normalizeRoomCode_(data.roomCode) : '';
  const emailVerified = !!data.emailVerified;
  const upsertIfMissing = !!data.upsertIfMissing;

  if (!phone || !name || !passwordHash || !passwordSalt) {
    return { ok: false, error: 'Thiếu thông tin đăng ký bắt buộc.' };
  }

  const checkPhone = supabaseRequest_(
    cfg,
    'get',
    'rm_users?select=id,name,phone,email,email_verified,room_code&phone=eq.' + encodeURIComponent(phone) + '&limit=1'
  );
  if (checkPhone.ok && Array.isArray(checkPhone.data) && checkPhone.data.length) {
    const u = checkPhone.data[0];
    if (upsertIfMissing) {
      return {
        ok: true,
        storage: 'supabase',
        existed: true,
        user: {
          id: u.id,
          name: u.name,
          phone: u.phone,
          email: u.email || '',
          emailVerified: !!u.email_verified,
          roomCode: u.room_code || ''
        }
      };
    }
    return { ok: false, error: 'Số điện thoại này đã được đăng ký tài khoản trên hệ thống.' };
  }

  if (email) {
    const checkEmail = supabaseRequest_(
      cfg,
      'get',
      'rm_users?select=id&email=ilike.' + encodeURIComponent(email) + '&limit=1'
    );
    if (checkEmail.ok && Array.isArray(checkEmail.data) && checkEmail.data.length) {
      if (upsertIfMissing) return { ok: true, storage: 'supabase', existed: true };
      return { ok: false, error: 'Email này đã được đăng ký cho tài khoản khác.' };
    }
  }

  const ins = supabaseRequest_(cfg, 'post', 'rm_users', {
    id: userId,
    name: name,
    phone: phone,
    email: email || null,
    email_verified: emailVerified,
    room_code: roomCode,
    password_hash: passwordHash,
    password_salt: passwordSalt
  }, { 'Prefer': 'return=representation' });

  if (!ins.ok) {
    if (ins.status === 409) {
      return { ok: false, error: 'Số điện thoại hoặc Email này đã được đăng ký.' };
    }
    return { ok: false, error: 'Lỗi lưu tài khoản lên Supabase (HTTP ' + ins.status + ').' };
  }

  const newUserObj = {
    id: userId,
    name: name,
    phone: phone,
    email: email,
    emailVerified: emailVerified,
    roomCode: roomCode
  };
  return {
    ok: true,
    storage: 'supabase',
    sessionToken: issueSessionToken_(newUserObj),
    user: newUserObj
  };
}

function handleLoginUserSupabase_(cfg, data) {
  const phone = normalizePhoneServer_(data.phone);
  const password = String(data.password || '');
  if (!phone || !password) {
    return { ok: false, error: 'Vui lòng nhập số điện thoại và mật khẩu.' };
  }

  const res = supabaseRequest_(
    cfg,
    'get',
    'rm_users?select=id,name,phone,email,email_verified,room_code,password_hash,password_salt&phone=eq.' + encodeURIComponent(phone) + '&limit=1'
  );
  if (!res.ok) {
    return { ok: false, error: 'Lỗi kiểm tra tài khoản trên Supabase (HTTP ' + res.status + ').' };
  }
  const rows = Array.isArray(res.data) ? res.data : [];
  if (!rows.length) {
    return { ok: false, code: 'not_found', error: 'Không tìm thấy tài khoản trên hệ thống.' };
  }
  const u = rows[0];
  const computed = sha256SaltedServer_(password, u.password_salt || '');
  if (!u.password_hash || computed !== u.password_hash) {
    return { ok: false, code: 'wrong_password', error: 'Sai số điện thoại hoặc mật khẩu.' };
  }

  supabaseRequest_(cfg, 'patch', 'rm_users?id=eq.' + encodeURIComponent(u.id), {
    last_login_at: new Date().toISOString()
  });

  const userObj = {
    id: u.id,
    name: u.name,
    phone: u.phone,
    email: u.email || '',
    emailVerified: !!u.email_verified,
    roomCode: String(u.room_code || '').trim().toUpperCase()
  };
  return {
    ok: true,
    storage: 'supabase',
    sessionToken: issueSessionToken_(userObj),
    user: userObj
  };
}

function handleUpdateUserRoomSupabase_(cfg, data) {
  const phone = normalizePhoneServer_(data.phone);
  const userId = String(data.userId || '').trim();
  const roomCode = data.roomCode ? normalizeRoomCode_(data.roomCode) : '';
  if (!phone && !userId) return { ok: false, error: 'Thiếu thông tin người dùng.' };

  const filter = userId
    ? ('id=eq.' + encodeURIComponent(userId))
    : ('phone=eq.' + encodeURIComponent(phone));
  const res = supabaseRequest_(cfg, 'patch', 'rm_users?' + filter, { room_code: roomCode });
  if (!res.ok) return { ok: false, error: 'Lỗi cập nhật mã phòng trên Supabase.' };
  return { ok: true, storage: 'supabase', roomCode: roomCode };
}

function handleFindUserForResetSupabase_(cfg, data) {
  const raw = String(data.identifier || '').trim();
  if (!raw) return { ok: false, error: 'Thiếu SĐT hoặc Email.' };
  const isEmail = raw.indexOf('@') !== -1;
  const query = isEmail
    ? ('email=ilike.' + encodeURIComponent(raw.toLowerCase()))
    : ('phone=eq.' + encodeURIComponent(normalizePhoneServer_(raw)));

  const res = supabaseRequest_(cfg, 'get', 'rm_users?select=id,name,phone,email&' + query + '&limit=1');
  if (!res.ok) return { ok: false, error: 'Lỗi tra cứu tài khoản trên Supabase.' };
  const rows = Array.isArray(res.data) ? res.data : [];
  if (!rows.length) return { ok: false, error: 'Không tìm thấy tài khoản trên hệ thống.' };
  const u = rows[0];
  return {
    ok: true,
    storage: 'supabase',
    user: { id: u.id, phone: u.phone, maskedName: maskName_(u.name), maskedEmail: maskEmail_(u.email || ''), hasEmail: !!String(u.email || '').trim() }
  };
}

function handleResetUserPasswordSupabase_(cfg, data) {
  const phone = normalizePhoneServer_(data.phone);
  const passwordHash = String(data.passwordHash || '').trim();
  const passwordSalt = String(data.passwordSalt || '').trim();
  const otpCode = String(data.otpCode || data.code || '').trim();
  if (!phone || !passwordHash || !passwordSalt) {
    return { ok: false, error: 'Thiếu dữ liệu đặt lại mật khẩu.' };
  }
  if (!/^\d{6}$/.test(otpCode)) {
    return { ok: false, error: 'Bắt buộc phải có mã OTP 6 số gửi qua Gmail để đặt lại mật khẩu.' };
  }
  const uRes = supabaseRequest_(cfg, 'get', 'rm_users?select=id,phone,email&phone=eq.' + encodeURIComponent(phone) + '&limit=1');
  if (!uRes.ok || !Array.isArray(uRes.data) || !uRes.data.length) {
    return { ok: false, error: 'Không tìm thấy tài khoản trên hệ thống.' };
  }
  const userEmail = String(uRes.data[0].email || '').trim().toLowerCase();
  if (!userEmail) {
    return { ok: false, error: 'Tài khoản này chưa liên kết Gmail để xác thực OTP.' };
  }
  const otpCheck = handleVerifyEmailOtp_({ email: userEmail, code: otpCode });
  if (!otpCheck.ok || !otpCheck.verified) {
    return { ok: false, error: otpCheck.error || 'Mã OTP Gmail không hợp lệ hoặc đã hết hạn.' };
  }
  const res = supabaseRequest_(cfg, 'patch', 'rm_users?phone=eq.' + encodeURIComponent(phone), {
    password_hash: passwordHash,
    password_salt: passwordSalt
  });
  if (!res.ok) return { ok: false, error: 'Lỗi đặt lại mật khẩu trên Supabase.' };
  return { ok: true, storage: 'supabase' };
}

function handleSaveRoom_(data) {
  const roomCode = normalizeRoomCode_(data.roomCode);
  if (!roomCode || roomCode === 'DEFAULT') {
    return { ok: false, error: 'Mã phòng không hợp lệ.' };
  }
  const baseVersion = Number(data.baseVersion || 0);
  const updatedBy = String(data.updatedBy || '').trim();
  const deletedIds = Array.isArray(data.deletedIds) ? data.deletedIds : [];

  const incomingMembers = Array.isArray(data.members)
    ? data.members.map(function (m) {
        return {
          id: m.id || '',
          userId: m.userId || '',
          name: String(m.name || '').trim(),
          phone: String(m.phone || '').trim(),
          email: String(m.email || '').trim(),
          busyDays: Array.isArray(m.busyDays) ? m.busyDays : [],
          qrImage: sanitizeQrImage_(m.qrImage)
        };
      })
    : [];

  let incomingRoom = (data.roomState && typeof data.roomState === 'object')
    ? Object.assign({}, data.roomState)
    : {
        roomCode: roomCode,
        roomName: String(data.roomName || 'Phòng của tôi').trim(),
        paymentDueDay: Number(data.paymentDueDay || 5),
        monthlyBudget: Number(data.monthlyBudget || 1500000),
        ownerMemberId: String(data.ownerMemberId || ''),
        members: incomingMembers
      };
  incomingRoom.roomCode = roomCode;
  if (!incomingRoom.roomName) incomingRoom.roomName = String(data.roomName || 'Phòng của tôi').trim();
  if (!incomingRoom.paymentDueDay) incomingRoom.paymentDueDay = Number(data.paymentDueDay || 5);
  if (!Array.isArray(incomingRoom.members)) incomingRoom.members = incomingMembers;

  const isInternalSave = !!(data && data._internalSave);
  const sb = getSupabaseConfig_();
  if (sb) {
    const actor = isInternalSave ? null : verifySessionToken_(data.sessionToken);
    if (!isInternalSave && !actor) {
      return { ok: false, code: 'auth_required', error: 'Phiên đăng nhập đã hết hạn hoặc cần xác thực lại. Vui lòng đăng nhập lại.' };
    }
    return handleSaveRoomSupabase_(sb, roomCode, incomingRoom, baseVersion, updatedBy, deletedIds, !!(data.roomState && typeof data.roomState === 'object'), actor, !!(data && data.forceReplace), isInternalSave);
  }

  const sheetActor = isInternalSave ? null : verifySessionToken_(data.sessionToken);
  if (!isInternalSave && !sheetActor) {
    return { ok: false, code: 'auth_required', error: 'Phiên đăng nhập đã hết hạn hoặc cần xác thực lại. Vui lòng đăng nhập lại.' };
  }
  const sheet = ensureRoomsSheetColumns_();
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm:ss');
  const values = sheet.getDataRange().getValues();

  for (let i = 1; i < values.length; i++) {
    if (normalizeRoomCode_(values[i][0]) === roomCode) {
      const serverVersion = Number(values[i][5] || 1);
      let serverRoom = null;
      try {
        if (values[i][6]) serverRoom = JSON.parse(String(values[i][6]));
      } catch (e) {
        serverRoom = null;
      }

      if (!isInternalSave && serverRoom && !isActorMemberOfRoom_(serverRoom, sheetActor)) {
        return { ok: false, code: 'not_member', error: 'Bạn không còn là thành viên của phòng ' + roomCode + ' nên không thể lưu dữ liệu.' };
      }
      let finalRoom = incomingRoom;
      let merged = false;
      const isSheetOwner = serverRoom && sheetActor && isActorRoomOwner_(serverRoom, sheetActor);
      if (data.forceReplace && isSheetOwner) {
        finalRoom = Object.assign({}, incomingRoom, { _tombstones: [] });
        merged = false;
      } else if (serverRoom && baseVersion > 0 && baseVersion < serverVersion) {
        finalRoom = mergeRoomStates_(serverRoom, incomingRoom, deletedIds);
        merged = true;
      } else if (serverRoom && !data.roomState) {
        // Giữ nguyên các khoản chi/note/lịch trực đã có trên Sheet nếu gọi save_room dạng gọn (chỉ cập nhật thành viên)
        finalRoom = mergeRoomStates_(serverRoom, incomingRoom, deletedIds);
      }

      const nextVersion = serverVersion + 1;
      finalRoom.version = nextVersion;
      if (!isInternalSave && serverRoom && sheetActor) finalRoom = enforceRoomWritePermissions_(serverRoom, finalRoom, sheetActor);
      const cleanFinal = sanitizeRoomForSheet_(finalRoom);
      const roomJson = stringifyRoomSafely_(cleanFinal);
      const rowData = [
        sanitizeSheetCell_(roomCode),
        sanitizeSheetCell_(cleanFinal.roomName || 'Phòng của tôi'),
        Number(cleanFinal.paymentDueDay || 5),
        JSON.stringify(cleanFinal.members || []),
        nowStr,
        nextVersion,
        roomJson,
        sanitizeSheetCell_(updatedBy)
      ];
      sheet.getRange(i + 1, 1, 1, rowData.length).setValues([rowData]);
      const resp = { ok: true, roomCode: roomCode, updated: true, version: nextVersion, merged: merged };
      if (merged) resp.room = cleanFinal;
      return resp;
    }
  }

  // Tạo mới phòng trên Google Sheet
  incomingRoom.version = 1;
  const cleanNew = sanitizeRoomForSheet_(incomingRoom);
  const newJson = stringifyRoomSafely_(cleanNew);
  sheet.appendRow([
    sanitizeSheetCell_(roomCode),
    sanitizeSheetCell_(cleanNew.roomName || 'Phòng của tôi'),
    Number(cleanNew.paymentDueDay || 5),
    JSON.stringify(cleanNew.members || []),
    nowStr,
    1,
    newJson,
    sanitizeSheetCell_(updatedBy)
  ]);
  return { ok: true, roomCode: roomCode, created: true, version: 1, merged: false };
}

function handleGetRoom_(data) {
  const roomCode = normalizeRoomCode_(data.roomCode);
  if (!roomCode || roomCode === 'DEFAULT') {
    return { ok: false, error: 'Mã phòng không hợp lệ.' };
  }
  const sinceVersion = Number(data.sinceVersion || 0);
  const sb = getSupabaseConfig_();
  if (sb) {
    return handleGetRoomSupabase_(sb, roomCode, sinceVersion, data);
  }
  const sheet = ensureRoomsSheetColumns_();
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (normalizeRoomCode_(values[i][0]) === roomCode) {
      const serverVersion = Number(values[i][5] || 1);
      if (sinceVersion > 0 && sinceVersion >= serverVersion) {
        return { ok: true, unchanged: true, version: serverVersion, roomCode: roomCode };
      }

      let fullRoom = null;
      try {
        if (values[i][6]) fullRoom = JSON.parse(String(values[i][6]));
      } catch (e) {
        fullRoom = null;
      }

      if (fullRoom && typeof fullRoom === 'object') {
        fullRoom.roomCode = roomCode;
        fullRoom.version = serverVersion;
        const sheetActor = verifySessionToken_(data && data.sessionToken);
        if (data && data.previewOnly) {
          const isMem = sheetActor ? isActorMemberOfRoom_(fullRoom, sheetActor) : false;
          const reqs = Array.isArray(fullRoom.joinRequests) ? fullRoom.joinRequests : [];
          const pendingReq = sheetActor ? reqs.find(function (r) {
            if (!r || r.status !== 'pending') return false;
            return (sheetActor.uid && r.userId === sheetActor.uid) || (sheetActor.phone && normalizePhoneServer_(r.phone || '') === sheetActor.phone);
          }) : null;
          return { ok: true, preview: true, roomCode: roomCode, roomName: fullRoom.roomName || 'Phòng của tôi', requireJoinApproval: fullRoom.requireJoinApproval !== false, memberCount: Array.isArray(fullRoom.members) ? fullRoom.members.length : 0, isMember: isMem, pendingStatus: pendingReq ? 'pending' : '' };
        }
        if (!(data && data._internal)) {
          if (!sheetActor) return { ok: false, code: 'auth_required', error: 'Vui lòng đăng nhập lại để truy cập dữ liệu phòng.' };
          if (!isActorMemberOfRoom_(fullRoom, sheetActor)) return { ok: false, code: 'not_member', error: 'Bạn không phải thành viên của phòng ' + roomCode + ' hoặc đã được xóa khỏi phòng.' };
        }
        const safeRoom = (data && data._internal) ? fullRoom : filterRoomForViewer_(fullRoom, sheetActor);
        return { ok: true, version: serverVersion, room: safeRoom };
      }

      let members = [];
      try {
        members = JSON.parse(String(values[i][3] || '[]'));
      } catch (e) {
        members = [];
      }
      return {
        ok: true,
        version: serverVersion,
        room: {
          roomCode: roomCode,
          roomName: String(values[i][1] || 'Phòng của tôi'),
          paymentDueDay: Number(values[i][2] || 5),
          members: Array.isArray(members) ? members : [],
          version: serverVersion
        }
      };
    }
  }
  return { ok: false, error: 'Không tìm thấy mã phòng ' + roomCode + ' trên Google Sheet.' };
}


function isActorOwnerOrDeputy_(roomObj, actor) {
  if (!roomObj || !Array.isArray(roomObj.members) || !roomObj.members.length || !actor) return false;
  const aId = String(actor.userId || actor.id || '').trim();
  const aPhone = normalizePhoneServer_(actor.phone || '');
  if (!aId && !aPhone) return false;

  const owner = (roomObj.ownerMemberId && roomObj.members.find(function (m) { return m.id === roomObj.ownerMemberId; }))
    || roomObj.members[0];
  const deputy = (roomObj.deputyMemberId && roomObj.deputyMemberId !== (owner && owner.id))
    ? roomObj.members.find(function (m) { return m.id === roomObj.deputyMemberId; })
    : null;

  function matches(m) {
    if (!m) return false;
    if (aId && m.userId && String(m.userId).trim() === aId) return true;
    const mPhone = normalizePhoneServer_(m.phone || '');
    return !!(aPhone && mPhone && mPhone === aPhone);
  }
  return matches(owner) || matches(deputy);
}

function handleRequestJoinRoom_(data) {
  const roomCode = normalizeRoomCode_(data.roomCode);
  const user = (data && data.user && typeof data.user === 'object') ? data.user : null;
  const tokenActor = verifySessionToken_(data && data.sessionToken);
  if (!tokenActor) {
    return { ok: false, code: 'auth_required', error: 'Vui lòng đăng nhập lại trước khi tham gia phòng.' };
  }
  if (!roomCode || roomCode === 'DEFAULT') {
    return { ok: false, error: 'Thiếu mã phòng hợp lệ.' };
  }

  const getRes = handleGetRoom_({ roomCode: roomCode, sinceVersion: 0, _internal: true });
  if (!getRes || !getRes.ok || !getRes.room) {
    return { ok: false, error: (getRes && getRes.error) || ('Không tìm thấy mã phòng ' + roomCode + '.') };
  }

  const room = getRes.room;
  const serverVersion = Number(getRes.version || room.version || 1);
  // Luôn lấy danh tính từ sessionToken đã ký để chặn giả mạo SĐT thành viên khác
  const uId = String(tokenActor.uid || '').trim();
  const uPhone = normalizePhoneServer_(tokenActor.phone || '');
  const uName = String((user && user.name) || 'Thành viên').trim();
  const uEmail = String(tokenActor.email || (user && user.email) || '').trim().toLowerCase();

  const members = Array.isArray(room.members) ? room.members : [];
  const alreadyMember = members.some(function (m) {
    return (uId && m.userId === uId) || (uPhone && normalizePhoneServer_(m.phone) === uPhone);
  });
  if (alreadyMember) {
    return { ok: true, status: 'already_member', storage: getRes.storage || 'sheets', version: serverVersion, room: filterRoomForViewer_(room, tokenActor) };
  }

  const requireApproval = room.requireJoinApproval !== false;
  if (!requireApproval) {
    const newMember = {
      id: 'm_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      userId: uId || uPhone,
      name: uName,
      phone: uPhone,
      email: uEmail,
      busyDays: [],
      qrImage: ''
    };
    room.members = members.concat([newMember]);
    if (!Array.isArray(room.history)) room.history = [];
    room.history.unshift({
      id: 'h_' + Date.now(),
      time: Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'HH:mm • dd/MM'),
      text: uName + ' đã tham gia phòng qua mã mời ' + roomCode + '.'
    });
    const saveRes = handleSaveRoom_({
      roomCode: roomCode,
      baseVersion: serverVersion,
      updatedBy: uName,
      roomState: room,
      _internalSave: true
    });
    if (!saveRes.ok) return saveRes;
    handleUpdateUserRoom_({ userId: uId, phone: uPhone, roomCode: roomCode });
    return { ok: true, status: 'joined', storage: saveRes.storage || 'sheets', version: saveRes.version, room: saveRes.room || room };
  }

  const reqs = Array.isArray(room.joinRequests) ? room.joinRequests : [];
  const existingReq = reqs.find(function (r) {
    return r && ((uId && r.userId === uId) || (uPhone && normalizePhoneServer_(r.phone) === uPhone));
  });
  if (existingReq) {
    return {
      ok: true,
      status: 'pending',
      alreadyRequested: true,
      storage: getRes.storage || 'sheets',
      roomCode: roomCode,
      roomName: room.roomName || 'Phòng của tôi',
      requestId: existingReq.id
    };
  }

  const newReq = {
    id: 'jr_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
    userId: uId || uPhone,
    name: uName,
    phone: uPhone,
    email: uEmail,
    requestedAt: Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'HH:mm dd/MM/yyyy'),
    status: 'pending'
  };
  room.joinRequests = [newReq].concat(reqs).slice(0, 50);

  const saveRes = handleSaveRoom_({
    roomCode: roomCode,
    baseVersion: serverVersion,
    updatedBy: uName,
    roomState: room,
    _internalSave: true
  });
  if (!saveRes.ok) return saveRes;

  return {
    ok: true,
    status: 'pending',
    alreadyRequested: false,
    storage: saveRes.storage || 'sheets',
    roomCode: roomCode,
    roomName: room.roomName || 'Phòng của tôi',
    requestId: newReq.id
  };
}

function handleReviewJoinRequest_(data) {
  const roomCode = normalizeRoomCode_(data.roomCode);
  const requestId = String(data.requestId || '').trim();
  const action = String(data.action || '').trim().toLowerCase();
  const tokenActor = verifySessionToken_(data && data.sessionToken);
  if (!tokenActor) {
    return { ok: false, code: 'auth_required', error: 'Vui lòng đăng nhập lại để duyệt thành viên.' };
  }
  const actor = { id: tokenActor.uid, phone: tokenActor.phone };

  if (!roomCode || !requestId || (action !== 'approve' && action !== 'reject')) {
    return { ok: false, error: 'Yêu cầu duyệt không hợp lệ.' };
  }

  const getRes = handleGetRoom_({ roomCode: roomCode, sinceVersion: 0, _internal: true });
  if (!getRes || !getRes.ok || !getRes.room) {
    return { ok: false, error: (getRes && getRes.error) || 'Không tìm thấy phòng.' };
  }

  const room = getRes.room;
  const serverVersion = Number(getRes.version || room.version || 1);

  if (!isActorOwnerOrDeputy_(room, actor)) {
    return { ok: false, error: 'Chỉ Chủ phòng hoặc Phó phòng mới có quyền duyệt thành viên tham gia.' };
  }

  const reqs = Array.isArray(room.joinRequests) ? room.joinRequests : [];
  const target = reqs.find(function (r) { return r && String(r.id) === requestId; });
  if (!target) {
    return { ok: false, error: 'Yêu cầu này đã được xử lý hoặc không còn tồn tại.' };
  }

  room.joinRequests = reqs.filter(function (r) { return r && String(r.id) !== requestId; });
  const nowStamp = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'HH:mm • dd/MM');
  const actorName = String((actor && actor.name) || 'Chủ/Phó phòng').trim();
  if (!Array.isArray(room.history)) room.history = [];

  if (action === 'approve') {
    const members = Array.isArray(room.members) ? room.members : [];
    const tPhone = normalizePhoneServer_(target.phone || '');
    const exists = members.some(function (m) {
      return (target.userId && m.userId === target.userId) || (tPhone && normalizePhoneServer_(m.phone) === tPhone);
    });
    if (!exists) {
      members.push({
        id: 'm_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        userId: target.userId || tPhone,
        name: target.name || 'Thành viên mới',
        phone: tPhone,
        email: target.email || '',
        busyDays: [],
        qrImage: ''
      });
      room.members = members;
    }
    room.history.unshift({
      id: 'h_' + Date.now(),
      time: nowStamp,
      text: actorName + ' đã duyệt ' + (target.name || 'thành viên mới') + ' gia nhập phòng.'
    });
  } else {
    room.history.unshift({
      id: 'h_' + Date.now(),
      time: nowStamp,
      text: actorName + ' đã từ chối yêu cầu tham gia của ' + (target.name || 'người dùng') + '.'
    });
  }

  const saveRes = handleSaveRoom_({
    roomCode: roomCode,
    baseVersion: serverVersion,
    updatedBy: actorName,
    deletedIds: [requestId],
    roomState: room,
    _internalSave: true
  });
  if (!saveRes.ok) return saveRes;

  if (action === 'approve') {
    handleUpdateUserRoom_({ userId: target.userId || '', phone: target.phone || '', roomCode: roomCode });
  }

  return {
    ok: true,
    action: action,
    storage: saveRes.storage || 'sheets',
    version: saveRes.version,
    approvedUser: action === 'approve' ? { name: target.name, phone: target.phone } : null,
    room: saveRes.room || room
  };
}

// ============================================================================
// 10B. QUẢN LÝ TÀI KHOẢN & MẬT KHẨU (BĂM SHA-256) TRÊN GOOGLE SHEET `Users`
// ============================================================================

function handleRegisterUser_(data) {
  const sb = getSupabaseConfig_();
  if (sb) return handleRegisterUserSupabase_(sb, data);
  const phone = normalizePhoneServer_(data.phone);
  const email = String(data.email || '').trim().toLowerCase();
  const name = String(data.name || '').trim();
  const userId = String(data.id || ('u_' + Date.now())).trim();
  const passwordHash = String(data.passwordHash || '').trim();
  const passwordSalt = String(data.passwordSalt || '').trim();
  const roomCode = data.roomCode ? normalizeRoomCode_(data.roomCode) : '';
  const emailVerified = data.emailVerified ? 'YES' : 'NO';
  const upsertIfMissing = !!data.upsertIfMissing;

  if (!phone || !name || !passwordHash || !passwordSalt) {
    return { ok: false, error: 'Thiếu thông tin đăng ký bắt buộc.' };
  }

  const sheet = getOrCreateSheet_('Users', USERS_HEADERS, '#0f172a');
  const values = sheet.getDataRange().getValues();

  for (let i = 1; i < values.length; i++) {
    const rowPhone = normalizePhoneServer_(values[i][2]);
    const rowEmail = String(values[i][3] || '').trim().toLowerCase();
    if (rowPhone === phone) {
      if (upsertIfMissing) {
        return {
          ok: true,
          existed: true,
          user: {
            id: String(values[i][0] || userId),
            name: String(values[i][1] || name),
            phone: rowPhone,
            email: rowEmail,
            emailVerified: String(values[i][4] || '') === 'YES',
            roomCode: String(values[i][5] || '')
          }
        };
      }
      return { ok: false, error: 'Số điện thoại này đã được đăng ký tài khoản trên hệ thống.' };
    }
    if (email && rowEmail && rowEmail === email) {
      if (upsertIfMissing) return { ok: true, existed: true };
      return { ok: false, error: 'Email này đã được đăng ký cho tài khoản khác.' };
    }
  }

  const nowStr = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm:ss');
  sheet.appendRow([
    sanitizeSheetCell_(userId),
    sanitizeSheetCell_(name),
    "'" + phone,
    sanitizeSheetCell_(email),
    emailVerified,
    sanitizeSheetCell_(roomCode),
    sanitizeSheetCell_(passwordHash),
    sanitizeSheetCell_(passwordSalt),
    nowStr,
    nowStr
  ]);

  const regUserObj = {
    id: userId,
    name: name,
    phone: phone,
    email: email,
    emailVerified: emailVerified === 'YES',
    roomCode: roomCode
  };
  return {
    ok: true,
    user: regUserObj,
    sessionToken: issueSessionToken_(regUserObj)
  };
}

function handleLoginUser_(data) {
  const sb = getSupabaseConfig_();
  if (sb) return handleLoginUserSupabase_(sb, data);
  const phone = normalizePhoneServer_(data.phone);
  const password = String(data.password || '');
  if (!phone || !password) {
    return { ok: false, error: 'Vui lòng nhập số điện thoại và mật khẩu.' };
  }

  const sheet = getOrCreateSheet_('Users', USERS_HEADERS, '#0f172a');
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    const rowPhone = normalizePhoneServer_(values[i][2]);
    if (rowPhone === phone) {
      const storedHash = String(values[i][6] || '').trim();
      const storedSalt = String(values[i][7] || '').trim();
      const computed = sha256SaltedServer_(password, storedSalt);
      if (!storedHash || computed !== storedHash) {
        return { ok: false, code: 'wrong_password', error: 'Sai số điện thoại hoặc mật khẩu.' };
      }

      const nowStr = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm:ss');
      sheet.getRange(i + 1, 10).setValue(nowStr);

      const loginUserObj = {
        id: String(values[i][0] || ''),
        name: String(values[i][1] || ''),
        phone: rowPhone,
        email: String(values[i][3] || '').trim().toLowerCase(),
        emailVerified: String(values[i][4] || '') === 'YES',
        roomCode: String(values[i][5] || '').trim().toUpperCase()
      };
      return {
        ok: true,
        user: loginUserObj,
        sessionToken: issueSessionToken_(loginUserObj)
      };
    }
  }
  return { ok: false, code: 'not_found', error: 'Không tìm thấy tài khoản trên hệ thống.' };
}

function handleUpdateUserRoom_(data) {
  const sb = getSupabaseConfig_();
  if (sb) return handleUpdateUserRoomSupabase_(sb, data);
  const phone = normalizePhoneServer_(data.phone);
  const userId = String(data.userId || '').trim();
  const roomCode = data.roomCode ? normalizeRoomCode_(data.roomCode) : '';
  if (!phone && !userId) return { ok: false, error: 'Thiếu thông tin người dùng.' };

  const sheet = getOrCreateSheet_('Users', USERS_HEADERS, '#0f172a');
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    const rowId = String(values[i][0] || '').trim();
    const rowPhone = normalizePhoneServer_(values[i][2]);
    if ((userId && rowId === userId) || (phone && rowPhone === phone)) {
      sheet.getRange(i + 1, 6).setValue(sanitizeSheetCell_(roomCode));
      return { ok: true, roomCode: roomCode };
    }
  }
  return { ok: false, error: 'Không tìm thấy tài khoản.' };
}

function handleFindUserForReset_(data) {
  const sb = getSupabaseConfig_();
  if (sb) return handleFindUserForResetSupabase_(sb, data);
  const raw = String(data.identifier || '').trim();
  if (!raw) return { ok: false, error: 'Thiếu SĐT hoặc Email.' };
  const isEmail = raw.indexOf('@') !== -1;
  const targetEmail = isEmail ? raw.toLowerCase() : '';
  const targetPhone = isEmail ? '' : normalizePhoneServer_(raw);

  const sheet = getOrCreateSheet_('Users', USERS_HEADERS, '#0f172a');
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    const rowPhone = normalizePhoneServer_(values[i][2]);
    const rowEmail = String(values[i][3] || '').trim().toLowerCase();
    if ((isEmail && rowEmail === targetEmail) || (!isEmail && rowPhone === targetPhone)) {
      return {
        ok: true,
        user: {
          id: String(values[i][0] || ''),
          phone: rowPhone,
          maskedName: maskName_(values[i][1] || ''),
          maskedEmail: maskEmail_(rowEmail),
          hasEmail: !!rowEmail
        }
      };
    }
  }
  return { ok: false, error: 'Không tìm thấy tài khoản trên hệ thống.' };
}


function handleListUsersAdmin_(data) {
  const actor = verifySessionToken_(data && data.sessionToken);
  if (!actor || !isActorServerAdmin_(actor)) {
    return { ok: false, error: 'Chỉ quản trị viên mới có quyền xem danh sách tài khoản hệ thống.' };
  }
  const sb = getSupabaseConfig_();
  if (sb) {
    const res = supabaseRequest_(sb, 'get', 'rm_users?select=id,name,phone,email,email_verified,room_code,created_at,last_login_at&order=created_at.desc&limit=500');
    if (!res.ok) return { ok: false, error: 'Không thể tải danh sách tài khoản từ Supabase.' };
    const users = (Array.isArray(res.data) ? res.data : []).map(function (u) {
      return {
        id: u.id,
        name: u.name,
        phone: u.phone,
        email: u.email || '',
        emailVerified: !!u.email_verified,
        roomCode: u.room_code || '',
        createdAt: u.created_at || '',
        lastLoginAt: u.last_login_at || ''
      };
    });
    return { ok: true, storage: 'supabase', count: users.length, users: users };
  }
  const sheet = getOrCreateSheet_('Users', USERS_HEADERS, '#0f172a');
  const values = sheet.getDataRange().getValues();
  const users = [];
  for (let i = 1; i < values.length; i++) {
    if (!values[i][2]) continue;
    users.push({
      id: String(values[i][0] || ''),
      name: String(values[i][1] || ''),
      phone: normalizePhoneServer_(values[i][2]),
      email: String(values[i][3] || ''),
      emailVerified: String(values[i][4]) === 'TRUE',
      roomCode: String(values[i][5] || '')
    });
  }
  return { ok: true, storage: 'sheets', count: users.length, users: users };
}

function handleResetUserPassword_(data) {
  const sb = getSupabaseConfig_();
  if (sb) return handleResetUserPasswordSupabase_(sb, data);
  const phone = normalizePhoneServer_(data.phone);
  const passwordHash = String(data.passwordHash || '').trim();
  const passwordSalt = String(data.passwordSalt || '').trim();
  const otpCode = String(data.otpCode || data.code || '').trim();
  if (!phone || !passwordHash || !passwordSalt) {
    return { ok: false, error: 'Thiếu dữ liệu đặt lại mật khẩu.' };
  }
  if (!/^\d{6}$/.test(otpCode)) {
    return { ok: false, error: 'Bắt buộc phải có mã OTP 6 số gửi qua Gmail để đặt lại mật khẩu.' };
  }

  const sheet = getOrCreateSheet_('Users', USERS_HEADERS, '#0f172a');
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (normalizePhoneServer_(values[i][2]) === phone) {
      const userEmail = String(values[i][3] || '').trim().toLowerCase();
      if (!userEmail) return { ok: false, error: 'Tài khoản này chưa liên kết Gmail để xác thực OTP.' };
      const otpCheck = handleVerifyEmailOtp_({ email: userEmail, code: otpCode });
      if (!otpCheck.ok || !otpCheck.verified) {
        return { ok: false, error: otpCheck.error || 'Mã OTP Gmail không hợp lệ hoặc đã hết hạn.' };
      }
      sheet.getRange(i + 1, 7, 1, 2).setValues([[sanitizeSheetCell_(passwordHash), sanitizeSheetCell_(passwordSalt)]]);
      return { ok: true };
    }
  }
  return { ok: false, error: 'Không tìm thấy tài khoản để đặt lại mật khẩu.' };
}


function handleUpdateUserProfile_(data) {
  const actor = verifySessionToken_(data && data.sessionToken);
  if (!actor) {
    return { ok: false, code: 'auth_required', error: 'Vui lòng đăng nhập lại để cập nhật thông tin tài khoản.' };
  }
  const userId = String(data.userId || actor.uid || '').trim();
  const oldPhone = normalizePhoneServer_(data.oldPhone || actor.phone || '');
  // Chặn tuyệt đối việc sửa hồ sơ của tài khoản khác
  const isSelf = (actor.uid && userId && actor.uid === userId) || (actor.phone && oldPhone && actor.phone === oldPhone);
  if (!isSelf) {
    return { ok: false, error: 'Bạn chỉ có thể chỉnh sửa thông tin của chính tài khoản đang đăng nhập.' };
  }
  const newName = String(data.name || '').trim();
  const newPhone = normalizePhoneServer_(data.phone || '');
  const newEmail = String(data.email || '').trim().toLowerCase();
  const otpCode = String(data.otpCode || '').trim();

  if (!newName || !newPhone) {
    return { ok: false, error: 'Thiếu họ tên hoặc số điện thoại hợp lệ.' };
  }
  if (!/^\d{6}$/.test(otpCode)) {
    return { ok: false, error: 'Bắt buộc nhập đủ 6 chữ số OTP gửi về Gmail để xác thực thay đổi.' };
  }

  // Luôn lấy Gmail HIỆN CÓ trên server để kiểm tra OTP (chống kẻ lạ tự gửi OTP về Gmail của họ để chiếm tài khoản)
  let verifiedTargetEmail = '';
  const sbCheck = getSupabaseConfig_();
  if (sbCheck) {
    const fKey = userId ? ('id=eq.' + encodeURIComponent(userId)) : ('phone=eq.' + encodeURIComponent(oldPhone));
    const curU = supabaseRequest_(sbCheck, 'get', 'rm_users?select=id,phone,email&' + fKey + '&limit=1');
    if (curU.ok && Array.isArray(curU.data) && curU.data.length) {
      verifiedTargetEmail = String(curU.data[0].email || '').trim().toLowerCase();
    }
  } else {
    const sh = getOrCreateSheet_('Users', USERS_HEADERS, '#0f172a');
    const vals = sh.getDataRange().getValues();
    for (let i = 1; i < vals.length; i++) {
      if ((userId && String(vals[i][0] || '').trim() === userId) || (oldPhone && normalizePhoneServer_(vals[i][2]) === oldPhone)) {
        verifiedTargetEmail = String(vals[i][3] || '').trim().toLowerCase();
        break;
      }
    }
  }
  // Nếu tài khoản chưa từng có email -> xác thực bằng email mới nhập
  const requiredOtpEmail = verifiedTargetEmail || newEmail;
  if (!requiredOtpEmail) {
    return { ok: false, error: 'Cần có địa chỉ Gmail hợp lệ để xác thực OTP.' };
  }

  const otpRes = handleVerifyEmailOtp_({ email: requiredOtpEmail, code: otpCode });
  if (!otpRes || !otpRes.ok || !otpRes.verified) {
    return { ok: false, error: (otpRes && otpRes.error) || ('Mã OTP phải được gửi và xác thực từ Gmail ' + requiredOtpEmail + '.') };
  }

  const sb = getSupabaseConfig_();
  if (sb) {
    // Kiểm tra trùng SĐT mới với tài khoản khác
    if (newPhone && newPhone !== oldPhone) {
      const dupP = supabaseRequest_(sb, 'get', 'rm_users?select=id&phone=eq.' + encodeURIComponent(newPhone) + '&limit=1');
      if (dupP.ok && Array.isArray(dupP.data) && dupP.data.length && String(dupP.data[0].id) !== userId) {
        return { ok: false, error: 'Số điện thoại mới đã được tài khoản khác sử dụng.' };
      }
    }
    if (newEmail) {
      const dupE = supabaseRequest_(sb, 'get', 'rm_users?select=id&email=ilike.' + encodeURIComponent(newEmail) + '&limit=1');
      if (dupE.ok && Array.isArray(dupE.data) && dupE.data.length && String(dupE.data[0].id) !== userId) {
        return { ok: false, error: 'Email này đã được đăng ký cho tài khoản khác.' };
      }
    }

    const filter = userId
      ? ('id=eq.' + encodeURIComponent(userId))
      : ('phone=eq.' + encodeURIComponent(oldPhone));
    const patch = supabaseRequest_(sb, 'patch', 'rm_users?' + filter, {
      name: newName,
      phone: newPhone,
      email: newEmail || null,
      email_verified: !!newEmail
    }, { 'Prefer': 'return=representation' });
    if (!patch.ok) {
      return { ok: false, error: 'Lỗi cập nhật tài khoản trên Supabase (HTTP ' + patch.status + ').' };
    }
    return {
      ok: true,
      storage: 'supabase',
      verified: true,
      sessionToken: issueSessionToken_({ id: userId, name: newName, phone: newPhone, email: newEmail }),
      user: { id: userId, name: newName, phone: newPhone, email: newEmail, emailVerified: !!newEmail }
    };
  }

  // Fallback Google Sheet Users
  const sheet = getOrCreateSheet_('Users', USERS_HEADERS, '#0f172a');
  const values = sheet.getDataRange().getValues();
  let targetRow = -1;
  for (let i = 1; i < values.length; i++) {
    const rId = String(values[i][0] || '').trim();
    const rPhone = normalizePhoneServer_(values[i][2]);
    const rEmail = String(values[i][3] || '').trim().toLowerCase();
    const isTarget = (userId && rId === userId) || (oldPhone && rPhone === oldPhone);
    if (isTarget) {
      targetRow = i + 1;
      continue;
    }
    if (newPhone && rPhone === newPhone) {
      return { ok: false, error: 'Số điện thoại mới đã được tài khoản khác sử dụng.' };
    }
    if (newEmail && rEmail && rEmail === newEmail) {
      return { ok: false, error: 'Email này đã được đăng ký cho tài khoản khác.' };
    }
  }
  if (targetRow !== -1) {
    sheet.getRange(targetRow, 2, 1, 4).setValues([[
      sanitizeSheetCell_(newName),
      "'" + newPhone,
      sanitizeSheetCell_(newEmail),
      newEmail ? 'YES' : 'NO'
    ]]);
  }
  return {
    ok: true,
    storage: 'sheets',
    verified: true,
    user: { id: userId, name: newName, phone: newPhone, email: newEmail, emailVerified: !!newEmail }
  };
}

// ============================================================================
// 11. PROXY GỌI AI BẢO MẬT: XOAY VÒNG 30+ GEMINI KEY (KHÔNG GIỚI HẠN) -> CLAUDE
// ============================================================================

function getSheetGeminiKeys_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('gem_sheet_keys_v1');
  if (cached) {
    try {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed)) return parsed;
    } catch (e) {}
  }

  const out = [];
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss ? ss.getSheetByName('Gemini_Keys') : null;
    if (sheet && sheet.getLastRow() > 1) {
      const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
      for (let i = 0; i < values.length; i++) {
        const k = String(values[i][0] || '').trim();
        const st = String(values[i][1] || 'ON').trim().toUpperCase();
        if (k && st !== 'OFF' && st !== '0' && st !== 'FALSE') {
          out.push({ label: 'Sheet:Gemini_Keys#' + (i + 1), key: k });
        }
      }
    }
  } catch (e) {}

  try {
    cache.put('gem_sheet_keys_v1', JSON.stringify(out), 60);
  } catch (e) {}
  return out;
}

function getConfiguredGeminiKeys_(props) {
  const list = [];
  const seen = {};

  function addKey(label, rawVal) {
    const k = String(rawVal || '').trim();
    if (!k || seen[k]) return;
    seen[k] = true;
    list.push({ label: label, key: k });
  }

  // 1. Quét toàn bộ Script Properties dạng GEMINI_API_KEY, GEMINI_API_KEY_1..50+ (tự sắp xếp theo số)
  const allProps = typeof props.getProperties === 'function' ? props.getProperties() : {};
  const numberedNames = Object.keys(allProps)
    .filter(function (k) { return /^GEMINI_API_KEY(_\d+)?$/i.test(k); })
    .sort(function (a, b) {
      const na = a.indexOf('_') !== -1 && /\d+$/.test(a) ? Number(a.match(/\d+$/)[0]) : 0;
      const nb = b.indexOf('_') !== -1 && /\d+$/.test(b) ? Number(b.match(/\d+$/)[0]) : 0;
      return na - nb;
    });

  if (numberedNames.length) {
    numberedNames.forEach(function (name) {
      addKey(name, allProps[name]);
    });
  } else {
    addKey('GEMINI_API_KEY', props.getProperty('GEMINI_API_KEY'));
    for (let i = 1; i <= 50; i++) {
      addKey('GEMINI_API_KEY_' + i, props.getProperty('GEMINI_API_KEY_' + i));
    }
  }

  // 2. Quét các thuộc tính danh sách gộp: GEMINI_API_KEYS, GEMINI_API_KEYS_2, GEMINI_API_KEYS_3... (dán 30+ key ngăn cách dấu phẩy/xuống dòng)
  const bulkNames = Object.keys(allProps)
    .filter(function (k) { return /^GEMINI_API_KEYS(_\d+)?$/i.test(k); })
    .sort();
  if (!bulkNames.length) bulkNames.push('GEMINI_API_KEYS');

  bulkNames.forEach(function (bName) {
    const bulk = String((allProps[bName] !== undefined ? allProps[bName] : props.getProperty(bName)) || '').trim();
    if (!bulk) return;
    bulk.split(/[\s,;]+/).forEach(function (part, idx) {
      addKey(bName + '[' + (idx + 1) + ']', part);
    });
  });

  // 3. Quét thêm danh sách key trong tab Google Sheet `Gemini_Keys` (nếu có — hỗ trợ hàng trăm key dễ quản lý)
  getSheetGeminiKeys_().forEach(function (item) {
    addKey(item.label, item.key);
  });

  return list;
}

function getKeyCooldownCacheName_(apiKey) {
  const clean = String(apiKey || '').replace(/[^a-zA-Z0-9]/g, '');
  const head = clean.slice(0, 6);
  const tail = clean.slice(-8);
  return 'gem_cd_' + head + '_' + tail;
}

function isGeminiQuotaOrKeyError_(status, errMsg) {
  if (status === 429 || status === 401 || status === 403) return true;
  const low = String(errMsg || '').toLowerCase();
  return low.indexOf('quota') !== -1 ||
    low.indexOf('resource_exhausted') !== -1 ||
    low.indexOf('rate limit') !== -1 ||
    low.indexOf('api key not valid') !== -1 ||
    low.indexOf('api_key_invalid') !== -1;
}

function callClaudeFallback_(apiKey, claudeModel, claudeBaseUrl, systemText, geminiContents, maxTokens) {
  const messages = [];
  (Array.isArray(geminiContents) ? geminiContents : []).forEach(function (turn) {
    if (!turn) return;
    const role = turn.role === 'model' || turn.role === 'assistant' ? 'assistant' : 'user';
    const text = Array.isArray(turn.parts)
      ? turn.parts.map(function (p) { return (p && p.text) || ''; }).join('').trim()
      : String(turn.content || turn.text || '').trim();
    if (!text) return;
    if (messages.length && messages[messages.length - 1].role === role) {
      messages[messages.length - 1].content += '\n' + text;
    } else {
      messages.push({ role: role, content: text });
    }
  });
  while (messages.length && messages[0].role !== 'user') {
    messages.shift();
  }
  if (!messages.length) {
    return { ok: false, error: 'Nội dung câu hỏi trống.' };
  }

  const payload = {
    model: claudeModel,
    max_tokens: maxTokens,
    messages: messages
  };
  if (systemText) {
    payload.system = systemText;
  }

  const base = String(claudeBaseUrl || '').replace(/\/+$/, '');
  const endpoint = base ? (base + '/v1/messages') : 'https://api.anthropic.com/v1/messages';
  const response = UrlFetchApp.fetch(endpoint, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-api-key': apiKey,
      'Authorization': 'Bearer ' + apiKey,
      'anthropic-version': '2023-06-01'
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  const status = response.getResponseCode();
  const rawBody = response.getContentText() || '{}';
  let parsed = {};
  try {
    parsed = JSON.parse(rawBody);
  } catch (e) {
    return { ok: false, error: 'Phản hồi Claude không hợp lệ (HTTP ' + status + ').' };
  }

  if (status < 200 || status >= 300) {
    const errMsg = (parsed.error && parsed.error.message) || ('Claude HTTP ' + status);
    return { ok: false, error: errMsg };
  }

  const blocks = Array.isArray(parsed.content) ? parsed.content : [];
  const replyText = blocks
    .filter(function (b) { return b && b.type === 'text' && b.text; })
    .map(function (b) { return b.text; })
    .join('')
    .trim();

  if (!replyText) {
    return { ok: false, error: 'Claude không trả về nội dung.' };
  }
  return {
    ok: true,
    reply: replyText,
    model: claudeModel,
    provider: 'claude',
    keySlot: 'CLAUDE_API_KEY',
    usage: parsed.usage || null
  };
}

function handleAiChat_(data) {
  const aiActor = verifySessionToken_(data && data.sessionToken);
  if (!aiActor) {
    return { ok: false, code: 'auth_required', error: 'Vui lòng đăng nhập lại để sử dụng Trợ lý AI.' };
  }
  const props = PropertiesService.getScriptProperties();
  const geminiKeys = getConfiguredGeminiKeys_(props);
  const claudeKey = String(props.getProperty('CLAUDE_API_KEY') || '').trim();

  if (!geminiKeys.length && !claudeKey) {
    return { ok: false, error: 'Chưa cấu hình GEMINI_API_KEY / GEMINI_API_KEYS hoặc CLAUDE_API_KEY trong Apps Script.' };
  }

  const serverModel = String(props.getProperty('GEMINI_MODEL') || '').replace(/[^a-zA-Z0-9._-]/g, '').trim();
  const clientModel = String((data && (data.model || data.fallbackModel)) || '').replace(/[^a-zA-Z0-9._-]/g, '').trim();
  const model = serverModel || clientModel || 'gemini-3.5-flash-lite';

  const isBeeknoeeKey = claudeKey.indexOf('sk-bee') === 0;
  const defaultClaudeBase = isBeeknoeeKey ? 'https://platform.beeknoee.com/api' : 'https://api.anthropic.com';
  const claudeBaseUrl = String(props.getProperty('CLAUDE_BASE_URL') || defaultClaudeBase).trim();
  const defaultClaudeModel = 'claude-haiku-5-5';
  const claudeModel = String(props.getProperty('CLAUDE_MODEL') || defaultClaudeModel).replace(/[^a-zA-Z0-9._-]/g, '').trim() || defaultClaudeModel;

  const serverSkill = String(props.getProperty('GEMINI_SKILL') || '').trim();
  const clientSystem = String((data && data.systemInstruction) || '').trim();
  const systemText = serverSkill
    ? (clientSystem ? serverSkill + '\n\n' + clientSystem : serverSkill)
    : clientSystem;

  const contents = Array.isArray(data && data.contents) && data.contents.length
    ? data.contents
    : [{ role: 'user', parts: [{ text: String((data && data.question) || '').trim() }] }];

  const rawGen = (data && data.generationConfig && typeof data.generationConfig === 'object')
    ? data.generationConfig
    : {};
  const maxOut = Number(rawGen.maxOutputTokens);
  const safeMaxOut = isFinite(maxOut) && maxOut > 0 ? Math.min(Math.round(maxOut), 1024) : 512;

  const geminiErrors = [];

  // 1. Ưu tiên xoay vòng toàn bộ 30+ key Gemini (bắt đầu từ key gần nhất còn sống để phản hồi tức thì)
  if (geminiKeys.length) {
    const mLower = model.toLowerCase();
    const noMinimal = mLower.indexOf('3.8-flash') !== -1 ||
      mLower.indexOf('3.7-flash') !== -1 ||
      mLower.indexOf('4-hydrogen') !== -1 ||
      mLower.indexOf('4-carbon') !== -1 ||
      mLower.indexOf('4-neon') !== -1 ||
      mLower.indexOf('3.1-pro') !== -1;

    let thinkingLevel = String(
      (rawGen.thinkingConfig && rawGen.thinkingConfig.thinkingLevel) || 'MINIMAL'
    ).toUpperCase();
    if (noMinimal && thinkingLevel === 'MINIMAL') {
      thinkingLevel = 'LOW';
    }

    const payload = {
      contents: contents,
      generationConfig: {
        maxOutputTokens: safeMaxOut,
        thinkingConfig: { thinkingLevel: thinkingLevel }
      }
    };
    if (systemText) {
      payload.systemInstruction = { parts: [{ text: systemText }] };
    }

    const payloadStr = JSON.stringify(payload);
    const cache = CacheService.getScriptCache();
    const savedIdx = Number(cache.get('gem_active_idx') || '0');
    const startIdx = (isFinite(savedIdx) && savedIdx >= 0 && savedIdx < geminiKeys.length) ? savedIdx : 0;
    const startMs = Date.now();
    const maxAttemptsPerReq = Math.min(geminiKeys.length, 12);
    let liveAttempts = 0;

    for (let offset = 0; offset < geminiKeys.length; offset++) {
      if (liveAttempts >= maxAttemptsPerReq || (Date.now() - startMs) > 14000) {
        geminiErrors.push('Đã thử ' + liveAttempts + '/' + geminiKeys.length + ' key Gemini khả dụng trong giới hạn thời gian');
        break;
      }

      const idx = (startIdx + offset) % geminiKeys.length;
      const item = geminiKeys[idx];
      const cdKey = getKeyCooldownCacheName_(item.key);
      if (cache.get(cdKey)) {
        continue;
      }

      liveAttempts++;
      const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
        encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(item.key);

      let singleErr = '';
      let status = 0;

      try {
        const response = UrlFetchApp.fetch(url, {
          method: 'post',
          contentType: 'application/json',
          payload: payloadStr,
          muteHttpExceptions: true
        });

        status = response.getResponseCode();
        const rawBody = response.getContentText() || '{}';
        let parsed = {};
        try {
          parsed = JSON.parse(rawBody);
        } catch (e) {
          singleErr = 'Phản hồi Gemini không hợp lệ (HTTP ' + status + ')';
        }

        if (!singleErr && status >= 200 && status < 300) {
          const parts = (((parsed.candidates || [])[0] || {}).content || {}).parts || [];
          const replyText = parts.map(function (p) { return p.text || ''; }).join('').trim();
          if (replyText) {
            try { cache.put('gem_active_idx', String(idx), 600); } catch (e) {}
            return {
              ok: true,
              reply: replyText,
              model: model,
              provider: 'gemini',
              keySlot: item.label,
              totalGeminiKeys: geminiKeys.length,
              triedGeminiKeys: liveAttempts,
              usage: parsed.usageMetadata || null
            };
          }
          singleErr = 'Gemini không trả về nội dung';
        } else if (!singleErr) {
          singleErr = (parsed.error && parsed.error.message) || ('Gemini HTTP ' + status);
        }
      } catch (err) {
        singleErr = String(err || 'Gemini fetch error');
      }

      if (isGeminiQuotaOrKeyError_(status, singleErr)) {
        const cdSec = (status === 400 || status === 401 || status === 403) ? 300 : 180;
        try { cache.put(cdKey, '1', cdSec); } catch (e) {}
      }
      geminiErrors.push(item.label + ': ' + singleErr);
    }

    if (!geminiErrors.length) {
      geminiErrors.push('Tất cả ' + geminiKeys.length + ' key Gemini đang tạm nghỉ do hết hạn mức');
    }
  } else {
    geminiErrors.push('Chưa có GEMINI_API_KEY');
  }

  const geminiSummary = geminiErrors.slice(0, 4).join(' ; ') + (geminiErrors.length > 4 ? ' (+' + (geminiErrors.length - 4) + ' key khác)' : '');

  // 2. Chỉ khi TOÀN BỘ key Gemini đều hết token/lỗi -> tự động chuyển sang Claude dự phòng
  if (claudeKey) {
    const claudeRes = callClaudeFallback_(claudeKey, claudeModel, claudeBaseUrl, systemText, contents, safeMaxOut);
    if (claudeRes.ok) {
      claudeRes.fallbackFrom = geminiSummary;
      claudeRes.totalGeminiKeys = geminiKeys.length;
      return claudeRes;
    }
    return {
      ok: false,
      error: 'Gemini (' + geminiKeys.length + ' key) lỗi: ' + geminiSummary + ' | Claude dự phòng cũng lỗi (' + claudeRes.error + ')'
    };
  }

  return { ok: false, error: geminiSummary || 'Không thể gọi Gemini API.' };
}
