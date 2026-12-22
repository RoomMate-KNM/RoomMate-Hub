/* ==========================================================================
   ai-skill.js - Cấu hình Gemini API & Skill tối ưu token cho RoomMate AI
   ==========================================================================
   HƯỚNG DẪN CÀI ĐẶT NHANH:
   1. Không dán API Key vào web công khai. Mở Google Apps Script (Code.gs) ->
      Cài đặt dự án (Project Settings) -> Thuộc tính tập lệnh (Script Properties):
        - GEMINI_API_KEY : AIza... (hoặc AQ...)
        - GEMINI_MODEL   : gemini-3.5-flash-lite  (tùy chọn — ưu tiên hơn model phía web)
        - CLAUDE_API_KEY : sk-bee-... / sk-ant-... (tùy chọn — tự động nhận Beeknoee hoặc Anthropic khi Gemini hết token)
        - CLAUDE_MODEL   : claude-haiku-4-5-20251001 (tùy chọn — mặc định Haiku tiết kiệm nhất)
      Sau đó Triển khai (Deploy) lại phiên bản mới.
   2. Nếu chỉ test nhanh trên máy cá nhân, có thể dán key vào directApiKey bên dưới.
   ========================================================================== */

const GEMINI_AI_CONFIG = {
  // Bật / tắt gọi Gemini API (tắt hoặc chưa có Key sẽ tự dùng AI nội bộ 0 token)
  enabled: true,

  // 'auto'   : Có directApiKey thì gọi thẳng; để trống thì gọi qua Apps Script Proxy
  // 'proxy'  : Chỉ gọi qua Google Apps Script (Code.gs) để bảo mật API Key
  // 'direct' : Gọi thẳng Google Gemini API từ trình duyệt
  mode: 'auto',

  // Model khuyên dùng (đã tối ưu tốc độ & tiết kiệm token):
  // 'gemini-3.5-flash-lite' (rẻ/nhanh nhất, mặc định MINIMAL thinking)
  // Hoặc: 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-helium'
  model: 'gemini-3.5-flash-lite',

  // Ở chế độ proxy: false = ưu tiên GEMINI_MODEL trong Apps Script Properties (tránh bị web ghi đè)
  overrideProxyModel: false,

  // Chỉ dán khi test cục bộ. KHÔNG đẩy lên GitHub công khai.
  directApiKey: '',

  // Đính kèm dữ liệu tóm tắt của phòng (ngân sách, nợ, Note chi vặt, lịch trực nhật)
  includeRoomContext: true,

  // Mức suy nghĩ ngầm: 'MINIMAL' (tiết kiệm nhất), 'LOW', 'MEDIUM', 'HIGH'
  // (Với gemini-3.8-flash / gemini-4-hydrogen, code tự chuyển MINIMAL -> LOW)
  thinkingLevel: 'MINIMAL',

  // Giới hạn độ dài câu trả lời & lịch sử gửi kèm để tiết kiệm token
  maxOutputTokens: 512,
  historyTurns: 4,
  historyCharLimit: 500
};

// ============================================================================
// SKILL HỆ THỐNG (ĐÃ TỐI ƯU GỌN & CHỈ TRẢ LỜI NỘI DUNG LIÊN QUAN ĐẾN APP)
// ============================================================================
const AI_CUSTOM_SKILL = `Bạn là **RoomMate AI**, trợ lý trong app **RoomMate Hub** cho sinh viên ở ghép tại Việt Nam. Trả lời tiếng Việt có dấu, ngắn gọn (tối đa ~120 từ).

Phạm vi hỗ trợ (CHỈ trả lời các chủ đề sau):
- Hướng dẫn dùng app: tài khoản/OTP, phòng & mã QR mời, phân quyền Chủ/Phó phòng, quỹ phòng (3 cách chia: đều/hệ số/số tiền), duyệt biên lai QR, Note chi vặt, lịch trực nhật xoay vòng & né ngày bận, chia tiền đi chơi, lệnh @RoomMateBot, nhắc Zalo/Gmail, thống kê, Sáng/Tối, báo lỗi.
- Tính tiền chung, bù trừ nợ 2 chiều, chia lẻ khớp tổng 100%, format \`1.250.000đ\`, chốt ít lượt chuyển khoản nhất: **A** → trả **B**: **Số tiền**.
- Mẹo tiết kiệm sinh hoạt phòng trọ (tối đa 3 mẹo ngắn).

Ngoài phạm vi (lập trình, bài tập, giải trí, tin tức, y tế, tình cảm, chính trị, dịch thuật...): từ chối gọn đúng 1 câu: "Mình chỉ hỗ trợ các câu hỏi về RoomMate Hub, chia tiền và sinh hoạt phòng trọ thôi nhé!"

Quy tắc:
- Nếu có khối \`=== DỮ LIỆU PHÒNG ===\`, dùng đúng số liệu đó. Thiếu dữ liệu thì hỏi 1 câu ngắn (ai trả, bao nhiêu, chia ai), không tự bịa số.
- Không hỏi/lưu mật khẩu, OTP, STK ngân hàng.
- Vào thẳng câu trả lời (không mở bài sáo rỗng). Chỉ dùng \`**in đậm**\`, gạch đầu dòng \`- \`, và \`\\\`cú pháp\\\`\`. Không dùng bảng Markdown, \`#\` hay HTML.`;
