/* ==========================================================================
   feedback.js - Thu thập Feedback người dùng, đánh giá sao & Xuất CSV
   ========================================================================== */

let fbSelectedType = 'review';
let fbSelectedRating = 5;
let fbFilter = 'all';

function syncFeedbackFormUI() {
  document.querySelectorAll('.fb-type-btn').forEach(btn => {
    const active = btn.dataset.fbType === fbSelectedType;
    btn.className = `fb-type-btn py-2 px-1 rounded-xl border text-[11px] font-semibold transition ${
      active ? 'bg-brand-50 border-brand-200 text-brand-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
    }`;
  });
  document.querySelectorAll('.fb-star').forEach(btn => {
    const n = Number(btn.dataset.star);
    btn.className = `fb-star text-2xl leading-none transition ${n <= fbSelectedRating ? 'text-amber-400' : 'text-slate-300'}`;
  });
  const lbl = document.getElementById('fbStarLabel');
  if (lbl) lbl.textContent = FB_STAR_LABELS[fbSelectedRating] || '';
  const authorEl = document.getElementById('fbAuthor');
  if (authorEl && !authorEl.value && currentUser) authorEl.value = currentUser.name;
}

function renderFeedback() {
  const list = state.feedbacks || [];
  const total = list.length;
  const avg = total ? (list.reduce((s, f) => s + (Number(f.rating) || 0), 0) / total).toFixed(1) : '0.0';
  const satisfiedCount = list.filter(f => (Number(f.rating) || 0) >= 4).length;
  const satisfiedPct = total ? Math.round((satisfiedCount / total) * 100) : 0;
  const bugCount = list.filter(f => f.type === 'bug').length;

  document.getElementById('feedbackKpiGrid').innerHTML = `
    <div class="card kpi-card p-3.5">
      <p class="text-[11px] font-medium text-slate-500">Tổng phiếu Feedback</p>
      <p class="text-lg font-extrabold text-slate-900 mt-1 num-tabular" data-count-target="${total}" data-count-format="int" data-count-key="fb_total">${total}</p>
      <p class="text-[11px] text-slate-500 mt-0.5">Mục tiêu nhóm: ≥ 60</p>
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

  document.querySelectorAll('.fb-filter-btn').forEach(btn => {
    const active = btn.dataset.fbFilter === fbFilter;
    btn.className = `fb-filter-btn px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition ${
      active ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
    }`;
  });

  const filtered = fbFilter === 'all' ? list : list.filter(f => f.type === fbFilter);
  const container = document.getElementById('feedbackList');
  if (!filtered.length) {
    container.innerHTML = `<p class="text-xs text-slate-500 py-8 text-center">Chưa có phản hồi nào trong mục này.</p>`;
  } else {
    container.innerHTML = filtered.map(f => {
      const meta = FB_TYPE_META[f.type] || FB_TYPE_META.review;
      const rating = Math.max(1, Math.min(5, Number(f.rating) || 5));
      const stars = '★'.repeat(rating) + '☆'.repeat(5 - rating);
      const stCls = f.status === 'Đã xử lý'
        ? 'bg-brand-50 text-brand-700 border-brand-200'
        : f.status === 'Đang xem'
          ? 'bg-amber-50 text-amber-700 border-amber-200'
          : 'bg-slate-100 text-slate-600 border-slate-200';
      return `
        <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-2 hover:border-brand-200 transition">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${meta.cls}">${meta.label}</span>
              <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">${escapeHtml(f.feature)}</span>
              <span class="text-xs text-amber-400 tracking-tight">${stars}</span>
            </div>
            <span class="text-[11px] text-slate-400">${fmtDateVN(f.createdAt)}</span>
          </div>
          <p class="text-xs text-slate-800 leading-relaxed">${escapeHtml(f.content)}</p>
          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span class="text-[11px] font-semibold text-slate-600">Người gửi: ${escapeHtml(f.author || 'Ẩn danh')}</span>
            <div class="flex items-center gap-2">
              <select data-fb-status="${f.id}" class="text-[10px] font-semibold px-2 py-1 rounded-lg border ${stCls}">
                <option value="Mới" ${f.status === 'Mới' ? 'selected' : ''}>Mới</option>
                <option value="Đang xem" ${f.status === 'Đang xem' ? 'selected' : ''}>Đang xem</option>
                <option value="Đã xử lý" ${f.status === 'Đã xử lý' ? 'selected' : ''}>Đã xử lý</option>
              </select>
              <button data-del-fb="${f.id}" class="text-[11px] text-rose-500 hover:underline">Xóa</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    container.querySelectorAll('[data-fb-status]').forEach(sel => {
      sel.onchange = () => {
        const item = state.feedbacks.find(x => x.id === sel.dataset.fbStatus);
        if (item) {
          item.status = sel.value;
          saveState();
          renderFeedback();
        }
      };
    });

    container.querySelectorAll('[data-del-fb]').forEach(btn => {
      btn.onclick = () => {
        state.feedbacks = state.feedbacks.filter(x => x.id !== btn.dataset.delFb);
        saveState();
        renderFeedback();
        showToast('Đã xóa phản hồi.', 'dark');
      };
    });
  }
  if (typeof animateCountTargetsIn === 'function') animateCountTargetsIn(document.getElementById('feedbackKpiGrid'));
  syncFeedbackFormUI();
}

function exportFeedbackCSV() {
  const rows = [['Ngày', 'Loại', 'Mức độ (1-5)', 'Người gửi', 'Mục liên quan', 'Nội dung', 'Trạng thái']];
  (state.feedbacks || []).forEach(f => {
    rows.push([
      f.createdAt,
      (FB_TYPE_META[f.type] || FB_TYPE_META.review).label,
      String(f.rating || 5),
      f.author || 'Ẩn danh',
      f.feature || '',
      (f.content || '').replace(/\n/g, ' '),
      f.status || 'Mới'
    ]);
  });
  const csv = '\uFEFF' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `RoomMate_Hub_Feedback_${isoDate(0)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('Đã xuất file CSV Feedback!', 'success');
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
      renderFeedback();
    };
  });

  document.getElementById('exportFeedbackCsvBtn').onclick = exportFeedbackCSV;

  document.getElementById('feedbackForm').onsubmit = async (e) => {
    e.preventDefault();
    const author = document.getElementById('fbAuthor').value.trim() || 'Ẩn danh';
    const feature = document.getElementById('fbFeature').value;
    const content = document.getElementById('fbContent').value.trim();
    if (!content) return;
    const fb = {
      id: 'fb_' + Date.now(),
      type: fbSelectedType,
      rating: fbSelectedRating,
      author,
      feature,
      content,
      status: 'Mới',
      createdAt: isoDate(0)
    };
    if (!Array.isArray(state.feedbacks)) state.feedbacks = [];
    state.feedbacks.unshift(fb);
    logHistory(`Nhận Feedback (${FB_TYPE_META[fb.type].label}, ${fb.rating}★) từ ${author}.`);
    saveState();
    document.getElementById('fbContent').value = '';
    fbSelectedType = 'review';
    fbSelectedRating = 5;
    renderFeedback();
    renderStatsHistory();
    if (state.webhookUrl) {
      sendWebhookPayload({ event: 'user_feedback', room: state.roomName, ...fb }, 'Cảm ơn bạn! Đã lưu và gửi Feedback về hệ thống.');
    } else {
      showToast('Cảm ơn bạn đã gửi Feedback cho RoomMate Hub!', 'success');
      if (typeof triggerConfetti === 'function') triggerConfetti();
    }
  };
}
