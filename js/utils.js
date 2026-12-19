/* ==========================================================================
   utils.js - Tiện ích ngày tháng, tiền tệ, xác thực, băm SHA-256, nén ảnh & CSV
   ========================================================================== */

function isoDate(offsetDays = 0) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function monthKey(offsetMonths = 0) {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offsetMonths);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('84') && digits.length >= 10) return '0' + digits.slice(2);
  return digits;
}

function isValidVietnamPhone(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;
  // Reject any alphabetic or unexpected characters (e.g. abc0912xyz345678)
  if (/[^\d\s+\-.()]/.test(trimmed)) return false;
  const digits = normalizePhone(trimmed);
  return /^0\d{8,10}$/.test(digits);
}

function isValidEmail(email) {
  const trimmed = String(email || '').trim();
  if (!trimmed) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

function generateSalt(len = 16) {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let out = '';
  if (window.crypto && window.crypto.getRandomValues) {
    const arr = new Uint8Array(len);
    window.crypto.getRandomValues(arr);
    for (let i = 0; i < len; i++) out += chars[arr[i] % chars.length];
    return out;
  }
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

// Pure-JS SHA-256 fallback (for file:// or non-HTTPS contexts where crypto.subtle is unavailable)
function sha256Sync(ascii) {
  function rightRotate(value, amount) {
    return (value >>> amount) | (value << (32 - amount));
  }
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  const lengthProperty = 'length';
  let i, j;
  let result = '';
  const words = [];
  const utf8 = unescape(encodeURIComponent(String(ascii)));
  const asciiBitLength = utf8[lengthProperty] * 8;
  const hash = [];
  const k = [];
  let primeCounter = 0;
  const isComposite = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (i = 0; i < 313; i += candidate) isComposite[i] = candidate;
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }
  const msg = utf8 + '\x80' + '\x00'.repeat((64 - ((utf8.length + 9) % 64)) % 64);
  for (i = 0; i < msg[lengthProperty]; i++) {
    j = msg.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words[lengthProperty]] = (asciiBitLength / maxWord) | 0;
  words[words[lengthProperty]] = asciiBitLength;

  for (j = 0; j < words[lengthProperty];) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    for (i = 0; i < 64; i++) {
      const w15 = w[i - 15], w2 = w[i - 2];
      const a = hash[0], e = hash[4];
      const temp1 = hash[7]
        + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
        + ((e & hash[5]) ^ ((~e) & hash[6]))
        + k[i]
        + (w[i] = i < 16 ? w[i] : (
          w[i - 16]
          + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
          + w[i - 7]
          + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
        ) | 0);
      const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
        + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash.unshift((temp1 + temp2) | 0);
      hash[4] = (hash[4] + temp1) | 0;
      hash.pop();
    }
    for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
  }
  for (i = 0; i < 8; i++) {
    for (j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

async function hashSecretAsync(secret, salt = 'rmhub_v2') {
  const payload = `${salt}::${String(secret || '')}`;
  try {
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      const data = new TextEncoder().encode(payload);
      const buf = await window.crypto.subtle.digest('SHA-256', data);
      return 'sha256_' + Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
  } catch (_) {}
  return 'sha256_' + sha256Sync(payload);
}

function hashSecretSync(secret, salt = 'rmhub_v2') {
  return 'sha256_' + sha256Sync(`${salt}::${String(secret || '')}`);
}

function sanitizeCsvCell(val) {
  let s = String(val ?? '').replace(/\r?\n/g, ' ');
  if (/^[\s]*[=+\-@\t\r]/.test(s)) {
    s = "'" + s;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

function compressImageFile(file, opts = {}) {
  const maxDim = opts.maxDim || 520;
  const maxInputMB = opts.maxInputMB || 15;
  const maxOutputKB = opts.maxOutputKB || 160;
  let quality = opts.quality || 0.82;

  return new Promise((resolve, reject) => {
    if (!file || !file.type || !file.type.startsWith('image/')) {
      reject(new Error('Vui lòng chọn tệp hình ảnh hợp lệ (PNG, JPG, WebP).'));
      return;
    }
    if (file.size > maxInputMB * 1024 * 1024) {
      reject(new Error(`Ảnh quá lớn (${(file.size / 1048576).toFixed(1)}MB). Vui lòng chọn ảnh dưới ${maxInputMB}MB.`));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh này.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Ảnh bị hỏng hoặc định dạng không được trình duyệt hỗ trợ.'));
      img.onload = () => {
        try {
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round((img.width || 1) * scale));
          const h = Math.max(1, Math.round((img.height || 1) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);

          let out = canvas.toDataURL('image/jpeg', quality);
          while (out.length > maxOutputKB * 1024 * 1.37 && quality > 0.35) {
            quality -= 0.12;
            out = canvas.toDataURL('image/jpeg', quality);
          }
          if (out.length > maxOutputKB * 1024 * 2.2) {
            reject(new Error('Ảnh sau khi nén vẫn vượt giới hạn lưu trữ trình duyệt. Hãy chọn ảnh nhẹ hơn.'));
            return;
          }
          resolve(out);
        } catch (err) {
          reject(new Error('Không thể nén ảnh trên trình duyệt này.'));
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function fmtVND(n) {
  return new Intl.NumberFormat('vi-VN').format(Math.round(n || 0)) + 'đ';
}

function fmtDateVN(iso) {
  if (!iso) return '';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeRegex(str) {
  return String(str ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function showToast(msg, type = 'dark') {
  const el = document.getElementById('toast');
  if (!el) return;
  const colorClass = type === 'success'
    ? 'bg-brand-700 text-white'
    : type === 'error'
      ? 'bg-rose-600 text-white'
      : 'bg-slate-900 text-white';

  clearTimeout(window.__toastTimer);
  clearTimeout(window.__toastExitTimer);
  el.className = `fixed top-16 left-4 right-4 sm:left-auto sm:right-4 z-[70] sm:max-w-xs px-4 py-3 rounded-xl text-xs font-medium shadow-xl flex items-center gap-2 ${colorClass}`;
  el.innerHTML = `<span class="flex-1 leading-snug">${escapeHtml(msg)}</span><span class="toast-progress-bar" aria-hidden="true"></span>`;
  el.classList.remove('hidden', 'toast-exit', 'toast-animate');
  void el.offsetWidth;
  el.classList.add('toast-animate');

  window.__toastTimer = setTimeout(() => {
    if (typeof prefersReducedMotion === 'function' && prefersReducedMotion()) {
      el.classList.add('hidden');
      return;
    }
    el.classList.add('toast-exit');
    window.__toastExitTimer = setTimeout(() => {
      el.classList.add('hidden');
      el.classList.remove('toast-exit', 'toast-animate');
    }, 220);
  }, type === 'error' ? 4200 : 3000);
}

function copyText(text, successMsg = 'Đã sao chép vào bộ nhớ tạm!') {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text)
      .then(() => showToast(successMsg, 'success'))
      .catch(() => fallbackCopy(text, successMsg));
  } else {
    fallbackCopy(text, successMsg);
  }
}

function fallbackCopy(text, successMsg) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  try {
    document.execCommand('copy');
    showToast(successMsg, 'success');
  } catch (e) {
    showToast('Không thể sao chép tự động.', 'error');
  }
  document.body.removeChild(ta);
}

function openModal(id) {
  const m = document.getElementById(id);
  if (!m) return;
  if (m.__closeTimer) {
    clearTimeout(m.__closeTimer);
    m.__closeTimer = null;
  }
  m.classList.remove('hidden', 'modal-closing');
  m.classList.add('flex');
  if (window.lucide) lucide.createIcons();
}

function closeModal(id) {
  const m = document.getElementById(id);
  if (!m || m.classList.contains('hidden')) return;
  if (typeof prefersReducedMotion === 'function' && prefersReducedMotion()) {
    m.classList.add('hidden');
    m.classList.remove('flex', 'modal-closing');
    return;
  }
  m.classList.add('modal-closing');
  clearTimeout(m.__closeTimer);
  m.__closeTimer = setTimeout(() => {
    m.classList.add('hidden');
    m.classList.remove('flex', 'modal-closing');
    m.__closeTimer = null;
  }, 180);
}

function getInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
