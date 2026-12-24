/* ==========================================================================
   chores.js - Lịch trực nhật theo Thứ trong tuần, hỗ trợ nhiều việc/ngày
   & KHÔNG gán việc vào ngày không có ai rảnh (kể cả khi bật AI né ngày bận)
   ========================================================================== */

function getTaskDaysOfWeek(task) {
  if (!task || !Array.isArray(task.daysOfWeek)) return [1, 2, 3, 4, 5, 6, 0];
  return Array.from(new Set(task.daysOfWeek.map(Number).filter(d => d >= 0 && d <= 6)));
}

function buildSmartSchedule(members, tasks, useAI = true, existingByKey = null) {
  if (!Array.isArray(members) || !members.length || !Array.isArray(tasks) || !tasks.length) return [];
  const memberMap = new Map(members.map(m => [m.id, m]));
  const taskMap = new Map(tasks.map(t => [t.id, t]));
  const existingMap = existingByKey || {};

  const loadScore = {};
  const assignCount = {};
  const lastAssignedDay = {};
  const assignedCountOnDay = {};
  members.forEach(m => {
    loadScore[m.id] = 0;
    assignCount[m.id] = 0;
    lastAssignedDay[m.id] = -99;
  });

  const result = [];
  let rrCursor = (typeof state !== 'undefined' && state && Number.isInteger(state.choreRrCursor) && state.choreRrCursor >= 0)
    ? state.choreRrCursor
    : 0;
  // Nếu đã có lịch trước đó, nối tiếp ngay sau người trực gần nhất để không quay về người đầu tiên
  const existingVals = Object.values(existingMap).filter(Boolean).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  if (existingVals.length) {
    const lastIdx = members.findIndex(m => m.id === existingVals[0].memberId);
    if (lastIdx >= 0) rrCursor = (lastIdx + 1) % members.length;
  }

  for (let i = 0; i < 7; i++) {
    const dateStr = isoDate(i);
    const dayOfWeek = new Date(dateStr + 'T00:00:00').getDay();
    assignedCountOnDay[dateStr] = {};

    // Tìm những thành viên KHÔNG bận vào thứ này
    const availableMembers = members.filter(m => !(Array.isArray(m.busyDays) && m.busyDays.includes(dayOfWeek)));

    // Tìm TẤT CẢ công việc được cài đặt vào thứ này (hỗ trợ nhiều việc trong cùng 1 ngày)
    const dayTasks = tasks.filter(t => getTaskDaysOfWeek(t).includes(dayOfWeek));

    // Giữ lại các ca đã hoàn thành (done === true) của ngày này nếu có
    const preservedDoneForDay = Object.values(existingMap).filter(
      item => item && item.date === dateStr && item.done
    );
    const doneTaskIds = new Set(preservedDoneForDay.map(x => x.taskId));
    preservedDoneForDay.forEach(prev => {
      const liveTask = taskMap.get(prev.taskId);
      const preserved = {
        ...prev,
        id: prev.id || `s_${dateStr}_${prev.taskId}`,
        date: dateStr,
        dayOfWeek,
        taskName: liveTask ? liveTask.name : prev.taskName,
        taskWeight: liveTask ? liveTask.weight : (prev.taskWeight || 2)
      };
      if (memberMap.has(preserved.memberId)) {
        loadScore[preserved.memberId] += preserved.taskWeight;
        assignCount[preserved.memberId] += 1;
        lastAssignedDay[preserved.memberId] = i;
        assignedCountOnDay[dateStr][preserved.memberId] = (assignedCountOnDay[dateStr][preserved.memberId] || 0) + 1;
      }
      result.push(preserved);
    });

    // QUAN TRỌNG: Nếu ngày này KHÔNG có ai rảnh (tất cả đều bận) -> KHÔNG ghi công việc nào vào ngày này!
    if (!availableMembers.length || !dayTasks.length) {
      continue;
    }

    for (const task of dayTasks) {
      if (doneTaskIds.has(task.id)) continue;

      const key = `${dateStr}|${task.id}`;
      const prev = existingMap[key];
      if (prev && !prev.done) {
        const prevMember = memberMap.get(prev.memberId);
        const prevMemberAvailable = prevMember && !(Array.isArray(prevMember.busyDays) && prevMember.busyDays.includes(dayOfWeek));
        if (prevMemberAvailable) {
          const preserved = {
            ...prev,
            id: prev.id || `s_${dateStr}_${task.id}`,
            date: dateStr,
            dayOfWeek,
            taskId: task.id,
            taskName: task.name,
            taskWeight: task.weight
          };
          loadScore[preserved.memberId] += task.weight;
          assignCount[preserved.memberId] += 1;
          lastAssignedDay[preserved.memberId] = i;
          assignedCountOnDay[dateStr][preserved.memberId] = (assignedCountOnDay[dateStr][preserved.memberId] || 0) + 1;
          result.push(preserved);
          continue;
        }
      }

      // Xoay vòng công bằng theo danh sách thành viên (bỏ qua người bận thứ đó)
      let chosen = availableMembers[0];
      for (let step = 0; step < members.length; step++) {
        const cand = members[(rrCursor + step) % members.length];
        if (availableMembers.some(a => a.id === cand.id)) {
          chosen = cand;
          if (!useAI) rrCursor = (rrCursor + step + 1) % members.length;
          break;
        }
      }
      if (useAI) {
        let best = availableMembers[0];
        let bestPenalty = Infinity;
        availableMembers.forEach(m => {
          const sameDayPenalty = (assignedCountOnDay[dateStr][m.id] || 0) * 14;
          const consecPenalty = lastAssignedDay[m.id] === i - 1 ? 6 : 0;
          const loadPenalty = loadScore[m.id] * 1.5 + assignCount[m.id] * 1.1;
          const total = sameDayPenalty + consecPenalty + loadPenalty;
          if (total < bestPenalty) {
            bestPenalty = total;
            best = m;
          }
        });
        chosen = best;
      }

      loadScore[chosen.id] += task.weight;
      assignCount[chosen.id] += 1;
      lastAssignedDay[chosen.id] = i;
      assignedCountOnDay[dateStr][chosen.id] = (assignedCountOnDay[dateStr][chosen.id] || 0) + 1;

      result.push({
        id: `s_${dateStr}_${task.id}`,
        date: dateStr,
        dayOfWeek,
        taskId: task.id,
        taskName: task.name,
        taskWeight: task.weight,
        memberId: chosen.id,
        done: false,
        reminded: false,
        note: useAI ? 'AI tối ưu né ngày bận' : 'Xoay vòng theo thứ'
      });
    }
  }

  if (typeof state !== 'undefined' && state && members.length) {
    state.choreRrCursor = rrCursor % members.length;
  }
  return result;
}

/**
 * Tự động đồng bộ lịch trực nhật 7 ngày tới theo cấu hình Thứ của từng công việc & ngày bận.
 */
function ensureChoreScheduleFresh(forceRebuild = false) {
  if (!state.members.length || !state.tasks.length) {
    if (state.schedule.length) {
      state.schedule = [];
      saveState();
    }
    return false;
  }

  const windowDates = [];
  for (let i = 0; i < 7; i++) windowDates.push(isoDate(i));
  const windowSet = new Set(windowDates);

  const existingByKey = {};
  (state.schedule || []).forEach(item => {
    if (item && windowSet.has(item.date)) {
      const key = `${item.date}|${item.taskId || item.id}`;
      if (!forceRebuild || item.done) {
        existingByKey[key] = item;
      }
    }
  });

  const nextSchedule = buildSmartSchedule(
    state.members,
    state.tasks,
    state.aiOptimized !== false,
    existingByKey
  );

  const prevSig = JSON.stringify((state.schedule || []).map(s => [s.date, s.taskId, s.memberId, !!s.done, s.taskName]));
  const nextSig = JSON.stringify(nextSchedule.map(s => [s.date, s.taskId, s.memberId, !!s.done, s.taskName]));
  if (prevSig === nextSig && !forceRebuild) return false;

  state.schedule = nextSchedule;
  saveState();
  return true;
}

function syncScheduleAfterChange() {
  ensureChoreScheduleFresh(true);
}

function renderChores() {
  ensureChoreScheduleFresh(false);
  const doneCount = state.schedule.filter(s => s.done).length;
  document.getElementById('choreCompletionRate').textContent = `${doneCount}/${state.schedule.length} hoàn thành`;
  document.getElementById('aiScheduleBadge').textContent = state.aiOptimized ? 'Lịch tối ưu AI' : 'Xoay vòng theo thứ';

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
            return `<button data-toggle-busy="${m.id}|${dow}" class="min-h-[36px] sm:min-h-0 py-1.5 rounded-lg text-[11px] font-semibold border transition ${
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
        ensureChoreScheduleFresh(true);
        renderAll();
        showToast(`Đã cập nhật ngày bận của ${m.name} và tự động xếp lại lịch!`, 'success');
      };
    });
  }

  const schedEl = document.getElementById('choresScheduleList');
  if (!state.members.length) {
    schedEl.innerHTML = `<p class="p-6 text-center text-xs text-slate-500">Chưa có thành viên nào để xếp lịch trực nhật.</p>`;
    return;
  }

  // Hiển thị đầy đủ 7 ngày tới, gom nhiều công việc trong cùng 1 ngày & báo rõ ngày không có người trực
  const byDate = {};
  (state.schedule || []).forEach(item => {
    if (!byDate[item.date]) byDate[item.date] = [];
    byDate[item.date].push(item);
  });

  const dayRows = [];
  for (let i = 0; i < 7; i++) {
    const dateStr = isoDate(i);
    const dow = new Date(dateStr + 'T00:00:00').getDay();
    const isToday = i === 0;
    const items = byDate[dateStr] || [];
    const availCount = state.members.filter(m => !(Array.isArray(m.busyDays) && m.busyDays.includes(dow))).length;
    const scheduledTaskCount = state.tasks.filter(t => getTaskDaysOfWeek(t).includes(dow)).length;

    if (!items.length) {
      const emptyReason = availCount === 0
        ? 'Không có ai trực nhật hôm nay (tất cả thành viên đều bận — bỏ trống theo quy tắc)'
        : scheduledTaskCount === 0
          ? 'Không có công việc nào được gán cho thứ này (vào Quản lý việc để chọn thứ)'
          : 'Không có lịch trực trong ngày này';
      dayRows.push(`
        <div class="px-4 py-3.5 flex items-center gap-3 transition ${isToday ? 'bg-brand-50/40' : 'bg-white'}">
          <div class="w-12 h-12 rounded-xl flex flex-col items-center justify-center shrink-0 ${isToday ? 'bg-brand-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600'}">
            <span class="text-[10px] font-bold uppercase">${DAY_LABELS[dow]}</span>
            <span class="text-xs font-extrabold">${dateStr.slice(8, 10)}/${dateStr.slice(5, 7)}</span>
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-1.5">
              <span class="text-xs font-bold text-slate-700">${DAY_FULL[dow]}</span>
              ${isToday ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-600 text-white">HÔM NAY</span>' : ''}
            </div>
            <p class="text-[11px] text-slate-500 mt-0.5">${emptyReason}</p>
          </div>
        </div>
      `);
      continue;
    }

    items.forEach((item, idx) => {
      const m = getMember(item.memberId);
      const weightLabel = item.taskWeight >= 3 ? 'Nặng' : item.taskWeight === 2 ? 'Vừa' : 'Nhẹ';
      dayRows.push(`
        <div class="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${isToday ? 'bg-brand-50/60' : 'bg-white hover:bg-slate-50/60'}">
          <div class="flex items-start gap-3 min-w-0">
            <div class="w-12 h-12 rounded-xl flex flex-col items-center justify-center shrink-0 ${isToday ? 'bg-brand-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700'}">
              <span class="text-[10px] font-bold uppercase">${DAY_LABELS[item.dayOfWeek]}</span>
              <span class="text-xs font-extrabold">${item.date.slice(8, 10)}/${item.date.slice(5, 7)}</span>
            </div>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-xs font-bold text-slate-900">${escapeHtml(m.name)}</span>
                ${isToday && idx === 0 ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-600 text-white">HÔM NAY</span>' : ''}
                ${items.length > 1 ? `<span class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-brand-50 text-brand-700">Việc ${idx + 1}/${items.length}</span>` : ''}
                <span class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">${weightLabel}</span>
              </div>
              <p class="text-xs text-slate-700 mt-0.5">${escapeHtml(item.taskName)}</p>
              <p class="text-[11px] text-slate-500 mt-0.5">${escapeHtml(item.note || '')}</p>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button data-remind-item="${item.id}" class="min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1">
              <i data-lucide="send" class="w-3 h-3"></i> Nhắc
            </button>
            <button data-done-item="${item.id}" class="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition ${
              item.done ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-brand-50 hover:text-brand-700'
            }">
              <i data-lucide="${item.done ? 'check-circle-2' : 'circle'}" class="w-3.5 h-3.5"></i> ${item.done ? 'Đã xong' : 'Xong'}
            </button>
          </div>
        </div>
      `);
    });
  }

  schedEl.innerHTML = dayRows.join('');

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
      if (phone) {
        window.open(`https://zalo.me/${phone}`, '_blank', 'noopener');
      } else {
        showToast(`${m.name} chưa có số điện thoại Zalo. Hãy cập nhật trong mục Thành viên.`, 'error');
      }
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
    ensureChoreScheduleFresh(true);
    renderAll();
    showToast('Đã xoay vòng lịch trực nhật theo các thứ đã cấu hình!', 'dark');
  };

  document.getElementById('aiScheduleBtn').onclick = () => {
    if (!state.members.length) {
      showToast('Hãy thêm ít nhất 1 thành viên trước khi xếp lịch AI.', 'error');
      return;
    }
    state.aiOptimized = true;
    ensureChoreScheduleFresh(true);
    renderAll();
    showToast('AI đã tối ưu lịch trực nhật theo thứ & bỏ trống ngày không có người rảnh!', 'success');
  };
}
