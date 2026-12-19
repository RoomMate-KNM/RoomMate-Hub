/* ==========================================================================
   utils.js - Tiện ích ngày tháng, tiền tệ, bảo mật HTML, Toast, Clipboard & Modal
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
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('84')) return '0' + digits.slice(2);
  return digits;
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
  el.className = `fixed top-16 left-4 right-4 sm:left-auto sm:right-4 z-[60] sm:max-w-xs px-4 py-3 rounded-xl text-xs font-medium shadow-xl flex items-center gap-2 ${colorClass}`;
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
  }, 3000);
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
