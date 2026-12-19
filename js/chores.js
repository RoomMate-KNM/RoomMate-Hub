/* ==========================================================================
   chores.js - Lịch trực nhật xoay vòng & Thuật toán AI né ngày bận
   ========================================================================== */

function buildSmartSchedule(members, tasks, useAI = true) {
  if (!members.length || !tasks.length) return [];
  const loadScore = {};
  const assignCount = {};
  const lastAssigned = {};
  members.forEach(m => {
    loadScore[m.id] = 0;
    assignCount[m.id] = 0;
    lastAssigned[m.id] = -99;
  });

  const result = [];
  let cursor = 0;
  for (let i = 0; i < 7; i++) {
    const dateStr = isoDate(i);
    const dayOfWeek = new Date(dateStr + 'T00:00:00').getDay();
    const task = tasks[i % tasks.length];
    let chosen = members[cursor % members.length];

    if (useAI) {
      let best = members[0];
      let bestPenalty = Infinity;
      members.forEach(m => {
        const isBusy = Array.isArray(m.busyDays) && m.busyDays.includes(dayOfWeek);
        const consecPenalty = lastAssigned[m.id] === i - 1 ? 6 : 0;
        const loadPenalty = loadScore[m.id] * 1.4 + assignCount[m.id] * 1.1;
        const busyPenalty = isBusy ? 100 : 0;
        const total = busyPenalty + consecPenalty + loadPenalty;
        if (total < bestPenalty) {
          bestPenalty = total;
          best = m;
        }
      });
      chosen = best;
    } else {
      cursor++;
    }

    const isBusyFinal = Array.isArray(chosen.busyDays) && chosen.busyDays.includes(dayOfWeek);
    loadScore[chosen.id] += task.weight;
    assignCount[chosen.id] += 1;
    lastAssigned[chosen.id] = i;

    result.push({
      id: 's_' + i + '_' + dateStr,
      date: dateStr,
      dayOfWeek,
      taskId: task.id,
      taskName: task.name,
      taskWeight: task.weight,
      memberId: chosen.id,
      done: false,
      reminded: false,
      note: useAI ? (isBusyFinal ? 'Tất cả đều bận ngày này' : 'AI tối ưu né ngày bận') : 'Xoay vòng tuần tự'
    });
  }
  return result;
}

function renderChores() {
  const doneCount = state.schedule.filter(s => s.done).length;
  document.getElementById('choreCompletionRate').textContent = `${doneCount}/${state.schedule.length} hoàn thành`;
  document.getElementById('aiScheduleBadge').textContent = state.aiOptimized ? 'Lịch tối ưu AI' : 'Xoay vòng thường';

  const availGrid = document.getElementById('availabilityGrid');
  if (!state.members.length) {
    availGrid.innerHTML = `<p class="text-xs text-slate-500 col-span-full py-2">Chưa có thành viên nào. Hãy thêm thành viên trong phòng trước khi xếp lịch trực nhật.</p>`;
  } else {
    availGrid.innerHTML = state.members.map(m => `
      <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
        <div class="flex items-center justify-between mb-2 gap-2">
          <span class="text-xs font-bold text-slate-800 truncate">${escapeHtml(m.name)}</span>
          <span class="text-[11px] text-slate-500 shrink-0">Chọn ngày bận</span>
        </div>
        <div class="grid grid-cols-7 gap-1">
          ${[1, 2, 3, 4, 5, 6, 0].map(dow => {
            const busy = Array.isArray(m.busyDays) && m.busyDays.includes(dow);
            return `<button data-toggle-busy="${m.id}|${dow}" class="py-1.5 rounded-lg text-[11px] font-semibold border transition ${
              busy ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
            }">${DAY_LABELS[dow]}</button>`;
          }).join('')}
        </div>
      </div>
    `).join('');

    availGrid.querySelectorAll('[data-toggle-busy]').forEach(btn => {
      btn.onclick = () => {
        const [mid, dowStr] = btn.dataset.toggleBusy.split('|');
        const dow = Number(dowStr);
        const m = state.members.find(x => x.id === mid);
        if (!m) return;
        if (!Array.isArray(m.busyDays)) m.busyDays = [];
        if (m.busyDays.includes(dow)) m.busyDays = m.busyDays.filter(x => x !== dow);
        else m.busyDays.push(dow);
        saveState();
        renderChores();
      };
    });
  }

  const schedEl = document.getElementById('choresScheduleList');
  if (!state.schedule.length) {
    schedEl.innerHTML = `<p class="p-6 text-center text-xs text-slate-500">Chưa có lịch trực nhật. Bấm <strong>"AI xếp lịch tối ưu"</strong> hoặc <strong>"Xoay vòng thường"</strong> sau khi thêm thành viên.</p>`;
    return;
  }

  schedEl.innerHTML = state.schedule.map(item => {
    const m = getMember(item.memberId);
    const isToday = item.date === isoDate(0);
    const weightLabel = item.taskWeight >= 3 ? 'Nặng' : item.taskWeight === 2 ? 'Vừa' : 'Nhẹ';
    return `
      <div class="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${isToday ? 'bg-brand-50/60' : 'bg-white hover:bg-slate-50/60'}">
        <div class="flex items-start gap-3 min-w-0">
          <div class="w-12 h-12 rounded-xl flex flex-col items-center justify-center shrink-0 ${isToday ? 'bg-brand-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700'}">
            <span class="text-[10px] font-bold uppercase">${DAY_LABELS[item.dayOfWeek]}</span>
            <span class="text-xs font-extrabold">${item.date.slice(8, 10)}/${item.date.slice(5, 7)}</span>
          </div>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-xs font-bold text-slate-900">${escapeHtml(m.name)}</span>
              ${isToday ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-600 text-white">HÔM NAY</span>' : ''}
              <span class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">${weightLabel}</span>
            </div>
            <p class="text-xs text-slate-700 mt-0.5">${escapeHtml(item.taskName)}</p>
            <p class="text-[11px] text-slate-500 mt-0.5">${escapeHtml(item.note || '')}</p>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button data-remind-item="${item.id}" class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1">
            <i data-lucide="send" class="w-3 h-3"></i> Nhắc
          </button>
          <button data-done-item="${item.id}" class="px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition ${
            item.done ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-brand-50 hover:text-brand-700'
          }">
            <i data-lucide="${item.done ? 'check-circle-2' : 'circle'}" class="w-3.5 h-3.5"></i> ${item.done ? 'Đã xong' : 'Xong'}
          </button>
        </div>
      </div>
    `;
  }).join('');

  schedEl.querySelectorAll('[data-done-item]').forEach(btn => {
    btn.onclick = (ev) => {
      const item = state.schedule.find(s => s.id === btn.dataset.doneItem);
      if (!item) return;
      item.done = !item.done;
      if (item.done && typeof triggerConfetti === 'function') triggerConfetti(ev.currentTarget);
      logHistory(`${getMember(item.memberId).name} ${item.done ? 'hoàn thành' : 'mở lại'} việc "${item.taskName}".`);
      saveState();
      renderAll();
    };
  });

  schedEl.querySelectorAll('[data-remind-item]').forEach(btn => {
    btn.onclick = () => {
      const item = state.schedule.find(s => s.id === btn.dataset.remindItem);
      if (!item) return;
      const m = getMember(item.memberId);
      copyText(buildIndividualDutyMessage(item), `Đã copy tin nhắn nhắc ${m.name}!`);
      const phone = normalizePhone(m.phone);
      if (phone) window.open(`https://zalo.me/${phone}`, '_blank', 'noopener');
    };
  });
}

function initChoresEvents() {
  document.getElementById('rotateStandardBtn').onclick = () => {
    if (!state.members.length) {
      showToast('Hãy thêm ít nhất 1 thành viên trước khi xoay vòng lịch.', 'error');
      return;
    }
    state.aiOptimized = false;
    state.schedule = buildSmartSchedule(state.members, state.tasks, false);
    saveState();
    renderAll();
    showToast('Đã xoay vòng lịch trực nhật tuần tự!', 'dark');
  };

  document.getElementById('aiScheduleBtn').onclick = () => {
    if (!state.members.length) {
      showToast('Hãy thêm ít nhất 1 thành viên trước khi xếp lịch AI.', 'error');
      return;
    }
    state.aiOptimized = true;
    state.schedule = buildSmartSchedule(state.members, state.tasks, true);
    saveState();
    renderAll();
    showToast('AI đã tối ưu lịch trực nhật!', 'success');
  };
}
