/**
 * ============================================================================
 * ROOMMATE HUB - GOOGLE SHEETS & GMAIL AUTO-BOT (KHÔNG CẦN BACKEND)
 * ============================================================================
 * Toàn bộ hệ thống chỉ chạy bằng DUY NHẤT 1 tài khoản Gmail của bạn (Chủ phòng):
 *  1. Nhận Feedback (Báo lỗi & Bổ sung tính năng) từ Web -> tự động ghi vào
 *     tab "Feedback" trong Google Sheet (tô màu phân loại) + gửi Email báo ngay cho bạn.
 *  2. Đồng bộ danh sách thành viên, hạn đóng tiền, công nợ & lịch trực 7 ngày
 *     từ Web sang Google Sheet.
 *  3. Tự động gửi Email mỗi sáng từ chính Gmail của bạn tới từng thành viên:
 *     - 07:30 sáng: Nhắc thành viên đến lượt trực nhật hôm nay (+ nhắc trước người ngày mai).
 *     - 08:00 sáng: Kiểm tra hạn đóng tiền (trước 3 ngày, đúng hạn, quá hạn) và gửi
 *       Email báo rõ Hạn đóng tiền + Số tiền chính xác từng người cần đóng.
 * ============================================================================
 */

const CONFIG = {
  // Chỉ ghi vào Sheet "Feedback" khi người dùng chọn Báo lỗi (bug) hoặc Bổ sung (feature).
  // Đổi thành false nếu bạn muốn lưu cả Nhận xét chung (review).
  ONLY_LOG_BUG_AND_FEATURE: flase,

  // Email nhận thông báo khi có Báo lỗi / Bổ sung tính năng mới.
  // Để trống ('') hệ thống sẽ tự lấy chính địa chỉ Gmail đang triển khai Apps Script này.
  OWNER_EMAIL: '',

  // Tên hiển thị của người gửi trong hộp thư thành viên
  SENDER_NAME: 'RoomMate Hub - Nhắc việc tự động',

  // Nhắc đóng tiền trước hạn bao nhiêu ngày (VD: 3 = nhắc trước 3 ngày, đúng ngày hạn và quá hạn 2 ngày)
  REMIND_DAYS_BEFORE_DUE: 3,

  // Có gửi thêm 1 email nhắc chuẩn bị cho người trực nhật NGÀY MAI hay không
  REMIND_TOMORROW_DUTY: true
};

// ============================================================================
// 1. ĐIỂM NHẬN DỮ LIỆU TỪ TRANG WEB (WEB APP)
// ============================================================================

function doGet() {
  return jsonResponse_({
    ok: true,
    service: 'RoomMate Hub - Google Sheets & Gmail Auto-Bot',
    senderGmail: getOwnerEmail_(),
    time: new Date().toISOString()
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'Empty body' });
    }
    const data = JSON.parse(e.postData.contents);

    switch (data.event) {
      case 'private_feedback':
        handlePrivateFeedback_(data);
        break;
      case 'sync_all':
        handleSyncAll_(data);
        break;
      case 'sync_schedule':
        handleSyncSchedule_(data);
        break;
      case 'monthly_fund_report':
        handleMonthlyFundReport_(data);
        break;
      case 'duty_reminder':
        handleDutyReminder_(data);
        break;
      default:
        return jsonResponse_({ ok: false, error: 'Unknown event: ' + data.event });
    }

    return jsonResponse_({ ok: true, event: data.event });
  } catch (err) {
    Logger.log('doPost error: ' + err);
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

// ============================================================================
// 2. XỬ LÝ FEEDBACK (BÁO LỖI & BỔ SUNG TÍNH NĂNG -> GOOGLE SHEET + GMAIL)
// ============================================================================

function handlePrivateFeedback_(data) {
  const typeCode = String(data.typeCode || '').toLowerCase();
  const typeLabel = String(data.type || 'Nhận xét');
  const isBug = typeCode === 'bug' || typeLabel.toLowerCase().indexOf('lỗi') !== -1;
  const isFeature = typeCode === 'feature'
    || typeLabel.toLowerCase().indexOf('bổ sung') !== -1
    || typeLabel.toLowerCase().indexOf('đề xuất') !== -1;

  if (CONFIG.ONLY_LOG_BUG_AND_FEATURE && !isBug && !isFeature) {
    return;
  }

  const sheet = getOrCreateSheet_('Feedback', [
    'Thời gian gửi',
    'Ngày',
    'Phòng',
    'Mã loại',
    'Loại phản hồi',
    'Đánh giá',
    'Người gửi',
    'SĐT',
    'Mục liên quan',
    'Nội dung chi tiết',
    'Trạng thái'
  ]);

  const nowStr = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm:ss');
  sheet.appendRow([
    nowStr,
    data.createdAt || '',
    data.room || '',
    typeCode || (isBug ? 'bug' : isFeature ? 'feature' : 'review'),
    typeLabel,
    data.rating || '',
    data.author || 'Ẩn danh',
    data.senderPhone || '',
    data.feature || '',
    data.content || '',
    'Mới'
  ]);

  // Tô màu dòng Báo lỗi (đỏ nhạt) và Bổ sung tính năng (xanh nhạt)
  const lastRow = sheet.getLastRow();
  if (isBug) {
    sheet.getRange(lastRow, 1, 1, 11).setBackground('#fee2e2');
  } else if (isFeature) {
    sheet.getRange(lastRow, 1, 1, 11).setBackground('#e0f2fe');
  }

  // Gửi Email báo ngay về chính Gmail của bạn
  const ownerEmail = getOwnerEmail_();
  if (ownerEmail) {
    const badgeColor = isBug ? '#dc2626' : isFeature ? '#0284c7' : '#059669';
    const subject = `[RoomMate Hub] ${typeLabel} mới: ${data.feature || 'Tổng thể'} (${data.author || 'Ẩn danh'})`;
    const htmlBody = buildEmailCard_(
      `${isBug ? '🐞 Báo lỗi mới' : isFeature ? '✨ Đề xuất bổ sung tính năng' : '💬 Góp ý mới'}`,
      badgeColor,
      `<p style="margin:0 0 12px">Bạn vừa nhận được một phản hồi mới từ <b>${escapeHtml_(data.room || 'RoomMate Hub')}</b> và hệ thống đã lưu vào Google Sheet <b>Feedback</b>.</p>
       <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:14px">
         <tr><td style="padding:6px 0;color:#64748b;width:120px">Loại phản hồi:</td><td style="padding:6px 0;font-weight:700;color:${badgeColor}">${escapeHtml_(typeLabel)}</td></tr>
         <tr><td style="padding:6px 0;color:#64748b">Mục liên quan:</td><td style="padding:6px 0;font-weight:600">${escapeHtml_(data.feature || 'Tổng thể')}</td></tr>
         <tr><td style="padding:6px 0;color:#64748b">Người gửi:</td><td style="padding:6px 0">${escapeHtml_(data.author || 'Ẩn danh')} ${data.senderPhone ? '(' + escapeHtml_(data.senderPhone) + ')' : ''}</td></tr>
         <tr><td style="padding:6px 0;color:#64748b">Đánh giá:</td><td style="padding:6px 0">${escapeHtml_(data.rating || '')}</td></tr>
         <tr><td style="padding:6px 0;color:#64748b">Thời gian:</td><td style="padding:6px 0">${escapeHtml_(nowStr)}</td></tr>
       </table>
       <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;white-space:pre-line;font-size:13px;color:#0f172a">${escapeHtml_(data.content || '')}</div>`
    );
    sendHtmlEmail_(ownerEmail, subject, htmlBody);
  }
}

// ============================================================================
// 3. ĐỒNG BỘ DỮ LIỆU TỪ WEB APP SANG GOOGLE SHEETS
// ============================================================================

function handleSyncAll_(data) {
  saveConfigMap_({
    roomName: data.room || 'Phòng của tôi',
    paymentDueDay: String(data.paymentDueDay || 5),
    month: data.month || getCurrentMonthKey_(),
    totalFund: String(data.totalFund || 0),
    totalNote: String(data.totalNote || 0),
    grandTotal: String(data.grandTotal || 0),
    perPersonAvg: String(data.perPersonAvg || 0),
    lastSync: Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm')
  });

  if (Array.isArray(data.members)) writeMembersSheet_(data.members);
  if (Array.isArray(data.schedule)) writeScheduleSheet_(data.schedule);
  if (Array.isArray(data.debts)) {
    writeDebtsSheet_(data.debts, data.month || getCurrentMonthKey_(), data.paymentDueDay || 5);
  }
}

function handleSyncSchedule_(data) {
  saveConfigMap_({
    roomName: data.room || 'Phòng của tôi',
    paymentDueDay: String(data.paymentDueDay || getConfigValue_('paymentDueDay', '5')),
    lastSync: Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm')
  });
  if (Array.isArray(data.members)) writeMembersSheet_(data.members);
  if (Array.isArray(data.schedule)) writeScheduleSheet_(data.schedule);
}

// ============================================================================
// 4. GỬI EMAIL NHẮC ĐÓNG TIỀN & TRỰC NHẬT NGAY KHI BẤM NÚT TRÊN WEB
// ============================================================================

function handleMonthlyFundReport_(data) {
  const roomName = data.room || getConfigValue_('roomName', 'Phòng của tôi');
  const dueDay = Number(data.paymentDueDay || getConfigValue_('paymentDueDay', '5'));
  const monthStr = data.month || getCurrentMonthKey_();
  const grandTotal = Number(data.grandTotal || 0);
  const debts = Array.isArray(data.debts) ? data.debts : [];

  saveConfigMap_({
    roomName: roomName,
    paymentDueDay: String(dueDay),
    month: monthStr,
    totalFund: String(data.totalFund || 0),
    totalNote: String(data.totalNote || 0),
    grandTotal: String(grandTotal),
    perPersonAvg: String(data.perPersonAvg || 0),
    lastSync: Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm')
  });

  writeDebtsSheet_(debts, monthStr, dueDay);

  sendPaymentEmailsToDebts_(roomName, monthStr, dueDay, grandTotal, debts, `Thông báo đóng tiền phòng tháng ${monthStr}`);
}

function handleDutyReminder_(data) {
  const roomName = data.room || getConfigValue_('roomName', 'Phòng của tôi');
  if (!data.memberEmail) return;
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
// 5. GỬI EMAIL TỰ ĐỘNG THEO LỊCH HẰNG NGÀY (TIME-DRIVEN TRIGGERS)
// ============================================================================

/**
 * Tự động chạy 07:30 sáng mỗi ngày:
 * Gửi Email nhắc người trực nhật hôm nay (và nhắc chuẩn bị cho người ngày mai).
 */
function guiEmailTrucNhatHangNgay() {
  const roomName = getConfigValue_('roomName', 'Phòng của tôi');
  const todayIso = getTodayIso_(0);
  const tomorrowIso = getTodayIso_(1);
  const schedule = readScheduleSheet_();

  const todayItem = schedule.find(function (r) { return r.date === todayIso; });
  const tomorrowItem = schedule.find(function (r) { return r.date === tomorrowIso; });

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

/**
 * Tự động chạy 08:00 sáng mỗi ngày:
 * Nhắc đóng tiền trước hạn REMIND_DAYS_BEFORE_DUE ngày, đúng ngày hạn, và quá hạn 2 ngày.
 */
function guiEmailDongTienDinhKy() {
  const dueDay = Number(getConfigValue_('paymentDueDay', '5'));
  const dayOfMonth = new Date().getDate();
  const remindBeforeDay = Math.max(1, dueDay - CONFIG.REMIND_DAYS_BEFORE_DUE);
  const overdueDay = Math.min(28, dueDay + 2);

  if (dayOfMonth !== remindBeforeDay && dayOfMonth !== dueDay && dayOfMonth !== overdueDay) {
    return;
  }

  const debts = readDebtsSheet_();
  if (!debts.length) return;

  const roomName = getConfigValue_('roomName', 'Phòng của tôi');
  const monthStr = getConfigValue_('month', getCurrentMonthKey_());
  const grandTotal = Number(getConfigValue_('grandTotal', '0'));

  let urgency = `Sắp đến hạn đóng tiền (Còn ${CONFIG.REMIND_DAYS_BEFORE_DUE} ngày)`;
  if (dayOfMonth === dueDay) urgency = `Hôm nay là hạn chót đóng tiền (Ngày ${dueDay})`;
  else if (dayOfMonth === overdueDay) urgency = `Nhắc lại: Đã quá hạn đóng tiền (Ngày ${dueDay})`;

  sendPaymentEmailsToDebts_(roomName, monthStr, dueDay, grandTotal, debts, urgency);
}

// ============================================================================
// 6. HÀM CÀI ĐẶT NHANH & KIỂM TRA GMAIL (CHẠY TRỰC TIẾP TRONG APPS SCRIPT)
// ============================================================================

/**
 * Chạy hàm này 1 LẦN DUY NHẤT để tự động bật lịch gửi Email mỗi sáng:
 * - 07:30 sáng: Nhắc trực nhật hằng ngày
 * - 08:00 sáng: Kiểm tra hạn đóng tiền & gửi email nhắc các bạn chưa đóng
 */
function caiDatLichTuDong() {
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

  Logger.log('✅ Đã bật lịch tự động gửi Email trực nhật (07:30) và kiểm tra đóng tiền (08:00) mỗi ngày!');
}

/**
 * Chạy hàm này để gửi thử 1 Email vào chính Gmail của bạn kiểm tra kết nối.
 */
function guiEmailThuNghiem() {
  const email = getOwnerEmail_();
  if (!email) throw new Error('Không tìm thấy địa chỉ Gmail của bạn.');
  const html = buildEmailCard_(
    '✅ Kết nối RoomMate Hub thành công!',
    '#059669',
    `<p style="margin:0">Hệ thống <b>Google Sheets + Gmail Auto-Bot</b> đã sẵn sàng hoạt động dưới tài khoản <b>${escapeHtml_(email)}</b>.</p>`
  );
  sendHtmlEmail_(email, '[RoomMate Hub] Kiểm tra gửi Email tự động thành công', html);
  Logger.log('Đã gửi email thử nghiệm tới: ' + email);
}

// ============================================================================
// 7. MẪU EMAIL HTML & CÁC HÀM TIỆN ÍCH NỘI BỘ
// ============================================================================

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

  sendHtmlEmail_(toEmail, subject, html);
}

function sendPaymentEmailsToDebts_(roomName, monthStr, dueDay, grandTotal, debts, headline) {
  debts.forEach(function (d) {
    if (!d.memberEmail) return;
    const subject = `[RoomMate Hub] ${headline} — Cần đóng ${formatVND_(d.amountOwed)}`;
    const html = buildEmailCard_(
      `💰 ${escapeHtml_(headline)}`,
      '#ea580c',
      `<p style="margin:0 0 12px">Chào <b>${escapeHtml_(d.memberName)}</b>,</p>
       <p style="margin:0 0 14px">Dưới đây là thông báo đóng tiền quỹ phòng <b>${escapeHtml_(roomName)}</b> kỳ <b>tháng ${escapeHtml_(monthStr)}</b>:</p>
       <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:14px 16px;margin-bottom:14px">
         <div style="font-size:12px;color:#9a3412;font-weight:600;text-transform:uppercase">Số tiền bạn cần đóng</div>
         <div style="font-size:22px;font-weight:800;color:#c2410c;margin-top:4px">${formatVND_(d.amountOwed)}</div>
         <div style="font-size:13px;color:#475569;margin-top:6px">
           • Hạn đóng tiền: <b>Ngày ${dueDay} hàng tháng</b><br>
           • Số khoản chưa thanh toán: <b>${d.itemCount || 1} khoản</b><br>
           • Tổng chi cả phòng tháng ${escapeHtml_(monthStr)}: <b>${formatVND_(grandTotal)}</b>
         </div>
       </div>
       <p style="margin:0;color:#475569;font-size:13px">Bạn mở trang web RoomMate Hub để quét mã QR chuyển khoản đúng hạn nhé! ❤️</p>`
    );
    sendHtmlEmail_(d.memberEmail, subject, html);
  });
}

function buildEmailCard_(title, accentColor, innerHtml) {
  return `
    <div style="font-family:'Segoe UI',Arial,sans-serif;background:#f1f5f9;padding:24px 12px">
      <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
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

function sendHtmlEmail_(to, subject, htmlBody) {
  if (!to) return;
  MailApp.sendEmail({
    to: String(to).trim(),
    subject: subject,
    name: CONFIG.SENDER_NAME,
    body: stripHtml_(htmlBody),
    htmlBody: htmlBody
  });
}

function getOwnerEmail_() {
  return (CONFIG.OWNER_EMAIL || Session.getEffectiveUser().getEmail() || '').trim();
}

function getOrCreateSheet_(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0 && headers && headers.length) {
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#1d4ed8')
      .setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function saveConfigMap_(kv) {
  const sheet = getOrCreateSheet_('CauHinh', ['Khóa', 'Giá trị']);
  const values = sheet.getDataRange().getValues();
  const map = {};
  for (let i = 1; i < values.length; i++) {
    if (values[i][0]) map[String(values[i][0])] = String(values[i][1] || '');
  }
  Object.keys(kv).forEach(function (k) { map[k] = String(kv[k]); });
  sheet.clearContents();
  sheet.appendRow(['Khóa', 'Giá trị']);
  sheet.getRange(1, 1, 1, 2).setFontWeight('bold').setBackground('#1d4ed8').setFontColor('#ffffff');
  Object.keys(map).forEach(function (k) { sheet.appendRow([k, map[k]]); });
}

function getConfigValue_(key, fallback) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('CauHinh');
  if (!sheet) return fallback;
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === key) return String(values[i][1] || fallback);
  }
  return fallback;
}

function writeMembersSheet_(members) {
  const sheet = getOrCreateSheet_('ThanhVien', ['Họ tên', 'SĐT', 'Email']);
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).clearContent();
  if (!members.length) return;
  const rows = members.map(function (m) {
    return [m.name || '', m.phone || '', m.email || ''];
  });
  sheet.getRange(2, 1, rows.length, 3).setValues(rows);
}

function writeScheduleSheet_(schedule) {
  const sheet = getOrCreateSheet_('LichTrucNhat', [
    'Ngày (YYYY-MM-DD)', 'Thứ', 'Người trực', 'SĐT', 'Email', 'Công việc', 'Đã xong'
  ]);
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).clearContent();
  if (!schedule.length) return;
  const rows = schedule.map(function (s) {
    return [
      s.date || '',
      s.dayLabel || '',
      s.memberName || '',
      s.memberPhone || '',
      s.memberEmail || '',
      s.taskName || '',
      s.done ? 'Có' : 'Chưa'
    ];
  });
  sheet.getRange(2, 1, rows.length, 7).setValues(rows);
}

function readScheduleSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('LichTrucNhat');
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues();
  return values.filter(function (r) { return r[0]; }).map(function (r) {
    const dateVal = r[0] instanceof Date
      ? Utilities.formatDate(r[0], 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd')
      : String(r[0]).trim();
    return {
      date: dateVal,
      dayLabel: String(r[1] || ''),
      memberName: String(r[2] || ''),
      memberPhone: String(r[3] || ''),
      memberEmail: String(r[4] || ''),
      taskName: String(r[5] || ''),
      done: String(r[6] || '').toLowerCase() === 'có'
    };
  });
}

function writeDebtsSheet_(debts, monthStr, dueDay) {
  const sheet = getOrCreateSheet_('CongNo', [
    'Tháng', 'Thành viên', 'SĐT', 'Email', 'Số tiền cần đóng (VNĐ)', 'Số khoản chưa đóng', 'Hạn đóng tiền'
  ]);
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).clearContent();
  if (!debts.length) return;
  const rows = debts.map(function (d) {
    return [
      monthStr,
      d.memberName || '',
      d.memberPhone || '',
      d.memberEmail || '',
      Number(d.amountOwed || 0),
      Number(d.itemCount || 1),
      'Ngày ' + dueDay + ' hàng tháng'
    ];
  });
  sheet.getRange(2, 1, rows.length, 7).setValues(rows);
}

function readDebtsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('CongNo');
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues();
  return values.filter(function (r) { return r[1] && Number(r[4]) > 0; }).map(function (r) {
    return {
      month: String(r[0] || ''),
      memberName: String(r[1] || ''),
      memberPhone: String(r[2] || ''),
      memberEmail: String(r[3] || ''),
      amountOwed: Number(r[4] || 0),
      itemCount: Number(r[5] || 1)
    };
  });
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
    .replace(/>/g, '&gt;');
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
