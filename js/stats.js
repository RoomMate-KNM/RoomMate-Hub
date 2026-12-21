/* ==========================================================================
   stats.js - Biểu đồ thống kê chi tiêu (Chart.js) & Lịch sử sinh hoạt
   ========================================================================== */

let monthlyChartInstance = null;
let categoryChartInstance = null;

function renderStatsHistory() {
  document.getElementById('historyCount').textContent = `${state.history.length} hoạt động`;
  const histEl = document.getElementById('activityHistory');
  if (!state.history.length) {
    histEl.innerHTML = `<p class="text-xs text-slate-500 py-4 text-center">Chưa có hoạt động nào được ghi nhận.</p>`;
    return;
  }
  histEl.innerHTML = state.history.map(h => `
    <div class="flex items-start gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
      <span class="mt-1 w-2 h-2 rounded-full bg-brand-500 shrink-0"></span>
      <div class="min-w-0">
        <p class="text-xs text-slate-800">${escapeHtml(h.text)}</p>
        <p class="text-[11px] text-slate-400 mt-0.5">${escapeHtml(h.time)}</p>
      </div>
    </div>
  `).join('');
}

function renderCharts() {
  if (typeof Chart === 'undefined') {
    ['monthlyChart', 'categoryChart'].forEach(id => {
      const c = document.getElementById(id);
      if (c && c.parentElement && !c.parentElement.querySelector('.chart-offline-msg')) {
        const msg = document.createElement('p');
        msg.className = 'chart-offline-msg text-xs text-slate-500 text-center py-8';
        msg.textContent = 'Không tải được thư viện biểu đồ (kiểm tra kết nối mạng).';
        c.style.display = 'none';
        c.parentElement.appendChild(msg);
      }
    });
    return;
  }
  const isDark = !!(state.theme && state.theme.dark);
  const textColor = isDark ? '#cbd5e1' : '#475569';
  const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(148, 163, 184, 0.2)';
  const primaryColor = (state.theme && state.theme.primary) || '#1d4ed8';

  const months = [monthKey(-2), monthKey(-1), monthKey(0)];
  const mLabels = months.map(m => `T${Number(m.split('-')[1])}/${m.split('-')[0]}`);
  const mTotals = months.map(m => {
    const expSum = state.expenses.filter(e => (e.date || '').startsWith(m)).reduce((s, e) => s + e.amount, 0);
    const noteSum = state.quickNotes.filter(n => (n.date || '').startsWith(m)).reduce((s, n) => s + n.amount, 0);
    return expSum + noteSum;
  });
  const mBudgets = months.map(() => state.monthlyBudget || 1500000);

  const mCtx = document.getElementById('monthlyChart');
  if (mCtx) {
    if (monthlyChartInstance) monthlyChartInstance.destroy();
    monthlyChartInstance = new Chart(mCtx, {
      type: 'bar',
      data: {
        labels: mLabels,
        datasets: [
          { label: 'Tổng chi (Quỹ + Note)', data: mTotals, backgroundColor: primaryColor, borderRadius: 8 },
          { label: 'Ngân sách', data: mBudgets, backgroundColor: isDark ? '#475569' : '#cbd5e1', borderRadius: 8 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: (typeof prefersReducedMotion === 'function' && prefersReducedMotion()) ? 0 : 650, easing: 'easeOutQuart' },
        plugins: {
          legend: { position: 'bottom', labels: { color: textColor, boxWidth: 12, font: { size: 11 } } }
        },
        scales: {
          x: { ticks: { color: textColor }, grid: { color: gridColor } },
          y: {
            beginAtZero: true,
            ticks: { color: textColor, callback: v => (v / 1000) + 'k' },
            grid: { color: gridColor }
          }
        }
      }
    });
  }

  const curM = monthKey(0);
  const cats = {};
  state.expenses.filter(e => (e.date || '').startsWith(curM)).forEach(e => {
    cats[e.category] = (cats[e.category] || 0) + e.amount;
  });
  const nSum = computeNoteReport(curM).total;
  if (nSum > 0) cats['Note chi vặt'] = nSum;
  const cLabels = Object.keys(cats).length ? Object.keys(cats) : ['Chưa có chi'];
  const cData = Object.keys(cats).length ? Object.values(cats) : [1];

  const cCtx = document.getElementById('categoryChart');
  if (cCtx) {
    if (categoryChartInstance) categoryChartInstance.destroy();
    categoryChartInstance = new Chart(cCtx, {
      type: 'doughnut',
      data: {
        labels: cLabels,
        datasets: [{
          data: cData,
          backgroundColor: ['#059669', '#0ea5e9', '#f59e0b', '#8b5cf6', '#f43f5e', '#14b8a6', '#64748b'],
          borderWidth: 2,
          borderColor: isDark ? '#1e293b' : '#ffffff'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: (typeof prefersReducedMotion === 'function' && prefersReducedMotion()) ? 0 : 650, easing: 'easeOutQuart' },
        plugins: {
          legend: { position: 'bottom', labels: { color: textColor, boxWidth: 12, font: { size: 11 } } }
        }
      }
    });
  }
}
