/**
 * ============================================================================
 * ROOMMATE HUB - GOOGLE SHEETS (3 TAB FEEDBACK) & GMAIL AUTO-BOT KÈM MÃ QR
 * ============================================================================
 * 1. FEEDBACK -> CHỈ GHI VÀO GOOGLE SHEET (KHÔNG GỬI GMAIL):
 *    Tự động phân loại và ghi vào đúng 3 trang tính riêng biệt:
 *      - "Nhận xét"
 *      - "Báo lỗi"
 *      - "Đề xuất mới"
 *
 * 2. GMAIL -> CHỈ DÙNG ĐỂ GỬI THÔNG BÁO ĐÓNG TIỀN (KÈM MÃ QR) & NHẮC TRỰC NHẬT:
 *    Toàn bộ email được gửi tự động từ duy nhất 1 tài khoản Gmail của bạn:
 *      - Báo đóng tiền: hiển thị rõ hạn đóng, tổng tiền cần đóng, chi tiết từng
 *        người nhận & NHÚNG TRỰC TIẾP ẢNH MÃ QR CHUYỂN KHOẢN trong nội dung Gmail.
 *      - Nhắc trực nhật: gửi mỗi sáng 07:30 nhắc người trực hôm nay (+ ngày mai).
 * ============================================================================
 */

const CONFIG = {
  // Tên hiển thị người gửi khi thành viên nhận Gmail
  SENDER_NAME: 'RoomMate Hub - Thông báo phòng',

  // Nhắc đóng tiền trước hạn bao nhiêu ngày (VD: 3 = nhắc trước 3 ngày, đúng hạn, quá hạn 2 ngày)
  REMIND_DAYS_BEFORE_DUE: 3,

  // Có gửi thêm email nhắc chuẩn bị cho người trực nhật NGÀY MAI hay không
  REMIND_TOMORROW_DUTY: true,

  // (Tùy chọn) Link ảnh QR mặc định nếu thành viên nhận tiền chưa tải ảnh QR trên web
  DEFAULT_QR_IMAGE_URL: ''
};

const FEEDBACK_HEADERS = [
  'Thời gian gửi',
  'Ngày',
  'Phòng',
  'Đánh giá',
  'Người gửi',
  'SĐT',
  'Mục liên quan',
  'Nội dung chi tiết',
  'Trạng thái'
];

// ============================================================================
// 1. ĐIỂM NHẬN DỮ LIỆU TỪ TRANG WEB (WEB APP)
// ============================================================================

function doGet() {
  return jsonResponse_({
    ok: true,
    service: 'RoomMate Hub - 3-Tab Feedback Sheets & Gmail QR Bot',
    senderGmail: Session.getEffectiveUser().getEmail() || '',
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
// 2. XỬ LÝ FEEDBACK -> TỰ ĐỘNG GHI VÀO 3 TRANG TÍNH (KHÔNG GỬI GMAIL)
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
    data.createdAt || '',
    data.room || '',
    data.rating || '',
    data.author || 'Ẩn danh',
    data.senderPhone || '',
    data.feature || '',
    data.content || '',
    'Mới'
  ]);
}

/**
 * Chạy hàm này 1 lần (hoặc chạy caiDatLichTuDong) để tạo sẵn ngay 3 trang tính:
 * "Nhận xét", "Báo lỗi", "Đề xuất mới" trong Google Sheet của bạn.
 */
function khoiTao3TrangTinhFeedback() {
  getOrCreateSheet_('Nhận xét', FEEDBACK_HEADERS, '#059669');
  getOrCreateSheet_('Báo lỗi', FEEDBACK_HEADERS, '#dc2626');
  getOrCreateSheet_('Đề xuất mới', FEEDBACK_HEADERS, '#0284c7');
  Logger.log('✅ Đã tạo sẵn 3 trang tính: Nhận xét, Báo lỗi, Đề xuất mới!');
}

// ============================================================================
// 3. ĐỒNG BỘ DỮ LIỆU TỪ WEB APP SANG GOOGLE SHEETS (GỒM CẢ ẢNH MÃ QR)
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
  if (Array.isArray(data.membersQr)) writeQrSheet_(data.membersQr);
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
  if (Array.isArray(data.membersQr)) writeQrSheet_(data.membersQr);
  if (Array.isArray(data.schedule)) writeScheduleSheet_(data.schedule);
}

// ============================================================================
// 4. GỬI GMAIL NHẮC ĐÓNG TIỀN (KÈM MÃ QR) & TRỰC NHẬT NGAY KHI BẤM NÚT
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

  if (Array.isArray(data.membersQr)) writeQrSheet_(data.membersQr);
  writeDebtsSheet_(debts, monthStr, dueDay);

  const qrMap = readQrMap_();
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
// 5. GỬI GMAIL TỰ ĐỘNG THEO LỊCH HẰNG NGÀY (TIME-DRIVEN TRIGGERS)
// ============================================================================

/**
 * Tự động chạy 07:30 sáng mỗi ngày: nhắc người trực nhật hôm nay (+ ngày mai).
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
 * Nhắc đóng tiền kèm mã QR trước hạn 3 ngày, đúng ngày hạn và quá hạn 2 ngày.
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
  const qrMap = readQrMap_();

  let urgency = `Sắp đến hạn đóng tiền (Còn ${CONFIG.REMIND_DAYS_BEFORE_DUE} ngày)`;
  if (dayOfMonth === dueDay) urgency = `Hôm nay là hạn chót đóng tiền (Ngày ${dueDay})`;
  else if (dayOfMonth === overdueDay) urgency = `Nhắc lại: Đã quá hạn đóng tiền (Ngày ${dueDay})`;

  sendPaymentEmailsToDebts_(roomName, monthStr, dueDay, grandTotal, debts, urgency, qrMap);
}

// ============================================================================
// 6. HÀM CÀI ĐẶT NHANH (CHẠY 1 LẦN TRONG APPS SCRIPT)
// ============================================================================

/**
 * Chạy hàm này 1 LẦN DUY NHẤT để:
 * 1. Tạo sẵn 3 trang tính Feedback: "Nhận xét", "Báo lỗi", "Đề xuất mới"
 * 2. Bật lịch tự động gửi Gmail nhắc trực nhật (07:30) và đóng tiền kèm QR (08:00)
 */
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
// 8. TIỆN ÍCH GOOGLE SHEETS (CẤU HÌNH, THÀNH VIÊN, MÃ QR, LỊCH TRỰC, CÔNG NỢ)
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

function saveConfigMap_(kv) {
  const sheet = getOrCreateSheet_('CauHinh', ['Khóa', 'Giá trị'], '#1d4ed8');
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
  const sheet = getOrCreateSheet_('ThanhVien', ['Họ tên', 'SĐT', 'Email'], '#1d4ed8');
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).clearContent();
  if (!members.length) return;
  const rows = members.map(function (m) {
    return [m.name || '', m.phone || '', m.email || ''];
  });
  sheet.getRange(2, 1, rows.length, 3).setValues(rows);
}

function writeQrSheet_(membersQr) {
  const sheet = getOrCreateSheet_('MaQR', ['Thành viên nhận tiền', 'Ảnh QR (DataURL / Link)'], '#0f766e');
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).clearContent();
  const validRows = membersQr
    .filter(function (m) { return m.name && m.qrImage && String(m.qrImage).length < 48000; })
    .map(function (m) { return [m.name, m.qrImage]; });
  if (!validRows.length) return;
  sheet.getRange(2, 1, validRows.length, 2).setValues(validRows);
}

function readQrMap_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('MaQR');
  const map = {};
  if (!sheet || sheet.getLastRow() < 2) return map;
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
  values.forEach(function (r) {
    if (r[0] && r[1]) map[String(r[0]).trim()] = String(r[1]).trim();
  });
  return map;
}

function writeScheduleSheet_(schedule) {
  const sheet = getOrCreateSheet_('LichTrucNhat', [
    'Ngày (YYYY-MM-DD)', 'Thứ', 'Người trực', 'SĐT', 'Email', 'Công việc', 'Đã xong'
  ], '#1d4ed8');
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
    'Tháng', 'Thành viên', 'SĐT', 'Email', 'Số tiền cần đóng (VNĐ)', 'Số khoản chưa đóng', 'Hạn đóng tiền', 'Chi tiết người nhận (JSON)'
  ], '#ea580c');
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).clearContent();
  if (!debts.length) return;
  const rows = debts.map(function (d) {
    // Lưu danh sách người nhận (không kèm base64 dài, vì ảnh QR đã lưu riêng ở sheet MaQR)
    const lightPayees = Array.isArray(d.payees)
      ? d.payees.map(function (p) {
          return { payerName: p.payerName, amount: p.amount, items: p.items || [] };
        })
      : [];
    return [
      monthStr,
      d.memberName || '',
      d.memberPhone || '',
      d.memberEmail || '',
      Number(d.amountOwed || 0),
      Number(d.itemCount || 1),
      'Ngày ' + dueDay + ' hàng tháng',
      JSON.stringify(lightPayees)
    ];
  });
  sheet.getRange(2, 1, rows.length, 8).setValues(rows);
}

function readDebtsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('CongNo');
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
  return values.filter(function (r) { return r[1] && Number(r[4]) > 0; }).map(function (r) {
    let payees = [];
    try {
      if (r[7]) payees = JSON.parse(String(r[7]));
    } catch (e) {}
    return {
      month: String(r[0] || ''),
      memberName: String(r[1] || ''),
      memberPhone: String(r[2] || ''),
      memberEmail: String(r[3] || ''),
      amountOwed: Number(r[4] || 0),
      itemCount: Number(r[5] || 1),
      payees: payees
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
