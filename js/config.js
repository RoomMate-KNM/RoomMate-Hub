/* ==========================================================================
   config.js - Các hằng số cấu hình, bảng màu giao diện & nhãn hiển thị
   ========================================================================== */

const STORAGE_KEY = 'roommate_hub_state_v4';       // Khóa cũ (chỉ dùng để di chuyển dữ liệu 1 lần)
const ROOMS_STORAGE_KEY = 'roommate_hub_rooms_v5'; // Lưu độc lập từng phòng theo roomCode
const AUTH_KEY = 'roommate_hub_accounts_v2';
const SESSION_KEY = 'roommate_hub_session_v2';

const DAY_LABELS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const DAY_FULL = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

const DEFAULT_THEME = {
  presetId: 'brand',
  primary: '#1d4ed8',
  bgColor: '#f1f5fb',
  gradient: 'linear-gradient(135deg, #eff6ff 0%, #fff7ed 100%)',
  bgImage: '',
  bgOverlay: 45,
  dark: false,
  motionEnabled: true
};

const THEME_PRESETS = [
  { id: 'brand', name: 'RoomMate Logo', desc: 'Xanh dương & Cam', primary: '#1d4ed8', bgColor: '#f1f5fb', gradient: 'linear-gradient(135deg, #eff6ff 0%, #fff7ed 100%)', dark: false },
  { id: 'emerald', name: 'Emerald Mint', desc: 'Xanh ngọc dịu', primary: '#059669', bgColor: '#f2f7f5', gradient: 'linear-gradient(135deg, #ecfdf5 0%, #f8fafc 100%)', dark: false },
  { id: 'ocean', name: 'Ocean Breeze', desc: 'Biển xanh tươi', primary: '#0284c7', bgColor: '#f0f9ff', gradient: 'linear-gradient(135deg, #e0f2fe 0%, #f8fafc 100%)', dark: false },
  { id: 'sunset', name: 'Sunset Coral', desc: 'Cam hoàng hôn', primary: '#ea580c', bgColor: '#fff7ed', gradient: 'linear-gradient(135deg, #ffedd5 0%, #fef2f2 100%)', dark: false },
  { id: 'sakura', name: 'Sakura Rose', desc: 'Hồng đào nhẹ', primary: '#e11d48', bgColor: '#fff1f2', gradient: 'linear-gradient(135deg, #ffe4e6 0%, #fdf4ff 100%)', dark: false },
  { id: 'lavender', name: 'Lavender Soft', desc: 'Tím mộng mơ', primary: '#7c3aed', bgColor: '#f5f3ff', gradient: 'linear-gradient(135deg, #ede9fe 0%, #f0f9ff 100%)', dark: false },
  { id: 'midnight', name: 'Midnight Blue', desc: 'Tối xanh đêm', primary: '#3b82f6', bgColor: '#0b1120', gradient: 'linear-gradient(135deg, #0b1120 0%, #172554 100%)', dark: true },
  { id: 'dark_mint', name: 'Dark Emerald', desc: 'Tối ngọc hiện đại', primary: '#10b981', bgColor: '#0b1312', gradient: 'linear-gradient(135deg, #0b1312 0%, #064e3b 100%)', dark: true }
];

const FB_STAR_LABELS = {
  1: 'Rất tệ',
  2: 'Chưa hài lòng',
  3: 'Bình thường',
  4: 'Hài lòng',
  5: 'Rất hài lòng'
};

const FB_TYPE_META = {
  review: { label: 'Nhận xét', cls: 'bg-brand-50 text-brand-700 border-brand-200' },
  bug: { label: 'Báo lỗi', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  feature: { label: 'Bổ sung', cls: 'bg-sky-50 text-sky-700 border-sky-200' }
};

// Dán DUY NHẤT 1 URL Google Apps Script Web App (triển khai bằng tài khoản Gmail của bạn)
// Toàn bộ Feedback (Nhận xét / Báo lỗi / Đề xuất mới) & Email nhắc đóng tiền, trực nhật sẽ chạy qua đây
const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxmgMwPtXzH5ltsJCuv4lnwQR9DSsKsNqncQ65E142M8S8Tbnw8nql0D2ydVIO-ABczpQ/exec';

// Mã bí mật xác thực khi gọi Google Apps Script (khớp với Script Property API_SECRET trên Apps Script)
// Khuyến nghị: không đặt mã thật nếu đẩy repo công khai; chủ phòng có thể nhập mã này trong Cài đặt khi gửi Bot.
const APPS_SCRIPT_SECRET = 'PhongTro2026@Secret';

// Cấu hình Chủ sở hữu nhận Feedback riêng tư (điền trước khi gửi web cho người khác dùng)
const FEEDBACK_OWNER_CONFIG = {
  ownerPhone: '',              // VD: '09xxxxxxxx' (để trống = tự nhận tài khoản đầu tiên tạo phòng)
  ownerEmail: '',              // VD: 'emailcuaban@gmail.com'
  webhookUrl: APPS_SCRIPT_URL, // Tự động dùng chung 1 URL Apps Script duy nhất ở trên
  defaultAdminPin: ''          // Mã PIN mở hộp thư trên máy khác (để trống = tự đặt lần đầu trên trình duyệt)
};

// Danh sách SĐT / Email Quản trị viên Website được phép xem tab "Quản trị Admin"
// - Để trống []: tài khoản đầu tiên đăng ký trên thiết bị tự động là Quản trị viên gốc và có thể cấp/thu hồi quyền trực tiếp trong tab Admin.
// - Nếu điền SĐT hoặc Email vào đây, các tài khoản đó luôn có quyền Quản trị viên gốc.
const ADMIN_WHITELIST_PHONES = ['0812097193','0942231599','0372009446']; // VD: ['0987654321']
const ADMIN_WHITELIST_EMAILS = ['anhvutuan19112007@gmail.com']; // VD: ['admin@gmail.com']
