// ===== Phase 2: audit, schedules, geofence, payroll upgrades, accounts, leave =====
const SK = ['settings', 'audit', 'payruns'];
state.settings = Object.assign({ geo: { on: false, lat: 13.9411, lng: 121.1631, radius: 100 }, otAfter: 8, longShift: 12, quota: 10 }, JSON.parse(localStorage.getItem('aqua_settings') || 'null') || {});
state.audit = JSON.parse(localStorage.getItem('aqua_audit') || 'null') || [];
state.payruns = JSON.parse(localStorage.getItem('aqua_payruns') || 'null') || [];
state.employees.forEach(e => {
    e.employeeId = e.employeeId || newEmployeeId();
    e.start = e.start || '08:00';
    e.end = e.end || '17:00';
    e.advance = e.advance || 0;
});
state.users.forEach(user => {
    if (user.role === 'employee' && user.employee && !user.employeeId) user.employeeId = (empOf(user.employee) || {}).employeeId || null;
});
saveAccounts();
function persist() { saveState(); saveAccounts(); SK.forEach(k => localStorage.setItem('aqua_' + k, JSON.stringify(state[k]))); }
function audit(action, detail) { state.audit.unshift({ t: Date.now(), by: me ? me.display : 'system', action, detail }); state.audit = state.audit.slice(0, 300); persist(); }
const fdt = t => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const tm = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const isoLocal = t => new Date(t - new Date(t).getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
const openModal = id => $('#' + id).removeClass('hidden').addClass('flex');
const closeModal = id => $('#' + id).addClass('hidden').removeClass('flex');
const card = 'bg-white rounded-3xl p-6 shadow-sm border border-sky-100';

// ----- Anti-cheat: location check -----
const meters = (a, b, c, d) => { const r = x => x * Math.PI / 180, h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return 12742e3 * Math.asin(Math.sqrt(h)); };
function geoCheck(ok) {
    const g = state.settings.geo;
    if (!g.on) return ok();
    if (!navigator.geolocation) return showToast('Location needed', 'This device cannot share its location.', 'rose');
    navigator.geolocation.getCurrentPosition(p => {
        const d = meters(p.coords.latitude, p.coords.longitude, g.lat, g.lng);
        d <= g.radius ? ok() : showToast('Too far from station', `You are ${Math.round(d)} m away. Limit is ${g.radius} m.`, 'rose');
    }, () => showToast('Location needed', 'Allow location access to clock in or out.', 'rose'), { enableHighAccuracy: true, timeout: 10000 });
}
function useMyLocation() {
    navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => { $('#set-lat').val(p.coords.latitude.toFixed(6)); $('#set-lng').val(p.coords.longitude.toFixed(6)); }, () => showToast('Location blocked', 'Allow location access first.', 'rose')) : showToast('Not supported', 'No location on this device.', 'rose');
}

// ----- Clock in/out wrappers (late tracking, timestamps, location) -----
const _in = handleClockIn, _co = confirmClockOut;
window.handleClockIn = () => {
    const blockReason = clockInBlockReason();
    if (blockReason) return showToast('Cannot start shift', blockReason, 'rose');
    geoCheck(() => {
    if (!_in()) return;
    const s = state.activeSessions[state.currentEmployee], e = empOf(state.currentEmployee) || { start: '08:00' }, d = new Date(s.startTime), [h, m] = e.start.split(':');
    d.setHours(+h, +m, 0, 0);
    const late = Math.round((s.startTime - d) / 6e4);
    s.late = late > 0 && late < 720 ? late : 0;
    persist();
    if (s.late) showToast('Marked late', `You clocked in ${s.late} min after your ${e.start} schedule.`, 'rose');
    });
};
window.confirmClockOut = () => geoCheck(() => {
    const s = Object.assign({}, state.activeSessions[state.currentEmployee]);
    _co();
    const l = state.timeLogs[0];
    if (l && s.startTime) { Object.assign(l, { startMs: s.startTime, endMs: Date.now(), late: s.late || 0 }); persist(); }
});

// ----- Edit logs / force clock-out (with audit trail) -----
let editing = null;
function openEdit(id) {
    let a, b, t;
    if (id.startsWith('force:')) { const n = id.slice(6), s = state.activeSessions[n]; a = s.startTime; b = Date.now(); t = 'Force clock-out: ' + n; }
    else { const l = state.timeLogs.find(x => x.id === id); if (l.payId) return showToast('Already paid', 'Paid shifts cannot be edited.', 'rose'); a = l.startMs || new Date(l.date + 'T08:00').getTime(); b = l.endMs || a + l.durationSeconds * 1000; t = 'Edit shift: ' + l.employee; }
    editing = id; $('#edit-title').text(t); $('#edit-in').val(isoLocal(a)); $('#edit-out').val(isoLocal(b)); $('#edit-reason').val(''); openModal('edit-modal');
}
function saveEdit() {
    const a = new Date($('#edit-in').val()).getTime(), b = new Date($('#edit-out').val()).getTime(), why = clean($('#edit-reason').val());
    if (!(b > a)) return showToast('Check the times', 'Clock out must be after clock in.', 'rose');
    if (!why) return showToast('Reason needed', 'Add a reason so it shows in the audit log.', 'rose');
    const base = { startMs: a, endMs: b, date: isoLocal(a).slice(0, 10), clockIn: tm(a), clockOut: tm(b), durationSeconds: Math.floor((b - a) / 1000) };
    if (editing.startsWith('force:')) {
        const n = editing.slice(6), s = state.activeSessions[n];
        state.timeLogs.unshift(Object.assign({ id: 'log_' + Date.now(), employee: n, late: s.late || 0 }, base));
        delete state.activeSessions[n];
        audit('Force clock-out', `${n} ended at ${fdt(b)}. Reason: ${why}`);
    } else {
        const l = state.timeLogs.find(x => x.id === editing), old = `${l.clockIn}-${l.clockOut}`;
        Object.assign(l, base);
        audit('Edited shift', `${l.employee} ${l.date}: ${old} to ${base.clockIn}-${base.clockOut}. Reason: ${why}`);
    }
    closeModal('edit-modal'); persist(); initClockState(); renderAll(); showToast('Saved', 'Shift updated and recorded in the audit log.', 'sky');
}
function renderLogsAudit() {
    const lim = state.settings.longShift;
    $('#act-body').html(Object.entries(state.activeSessions).map(([n, s]) => { const h = (Date.now() - s.startTime) / 36e5; return `<tr><td class="py-2 px-3 font-bold">${n}</td><td class="px-3">${fdt(s.startTime)}</td><td class="px-3 ${h >= lim ? 'text-rose-600 font-bold' : ''}">${h.toFixed(1)} h${h >= lim ? ' (too long)' : ''}</td><td class="px-3"><button class="text-xs font-bold text-rose-600" onclick="openEdit('force:${n}')">Force clock-out</button></td></tr>`; }).join('') || '<tr><td colspan="4" class="py-4 px-3 text-slate-400">No one is on shift right now.</td></tr>');
    $('#log-body').html(state.timeLogs.slice(0, 60).map(l => `<tr><td class="py-2 px-3 font-bold">${l.employee}</td><td class="px-3">${l.date}</td><td class="px-3">${l.clockIn} - ${l.clockOut}</td><td class="px-3">${formatHours(l.durationSeconds)}</td><td class="px-3">${l.late ? l.late + ' min' : '-'}</td><td class="px-3">${l.payId ? '<span class="text-xs text-slate-400">Paid</span>' : `<button class="text-xs font-bold text-sky-700" onclick="openEdit('${l.id}')">Edit</button>`}</td></tr>`).join(''));
    $('#audit-body').html(state.audit.slice(0, 60).map(a => `<tr><td class="py-2 px-3 whitespace-nowrap">${fdt(a.t)}</td><td class="px-3">${a.by}</td><td class="px-3 font-bold">${a.action}</td><td class="px-3">${a.detail}</td></tr>`).join('') || '<tr><td colspan="4" class="py-4 px-3 text-slate-400">No changes recorded yet.</td></tr>');
}

// ----- Payroll: overtime, night differential, late, cash advance, paid status, payslips -----
const ndMins = (a, b) => { let m = 0; for (let t = a; t < b; t += 6e4) { const h = new Date(t).getHours(); if (h >= 22 || h < 6) m++; } return m; };
function payrollRows() {
    const from = $('#pay-from').val(), to = $('#pay-to').val(), ot = state.settings.otAfter;
    return state.employees.map(e => {
        const logs = state.timeLogs.filter(l => l.employee === e.name && !l.payId && (!from || l.date >= from) && (!to || l.date <= to));
        let reg = 0, over = 0, nd = 0, late = 0;
        logs.forEach(l => { const h = l.durationSeconds / 3600; reg += Math.min(h, ot); over += Math.max(0, h - ot); if (l.startMs) nd += ndMins(l.startMs, l.endMs) / 60; late += l.late || 0; });
        const gross = reg * e.rate + over * e.rate * 1.25 + nd * e.rate * 0.1, lateAmt = late / 60 * e.rate;
        return { e, logs, shifts: logs.length, hours: reg + over, reg, over, nd, late, gross, lateAmt, net: Math.max(0, gross - lateAmt - e.deduction - e.advance) };
    });
}
function renderPayroll() {
    const rows = payrollRows(), inp = (n, f, v) => `<input type="number" min="0" step="any" value="${v}" onchange="setPayField('${n}','${f}',this.value)" class="inp !w-24 !py-1.5">`;
    $('[data-adm=payroll] thead').html('<tr class="border-b border-slate-100 text-slate-400 text-xs font-bold"><th class="py-3 px-3">Crew</th><th class="py-3 px-3">Shifts</th><th class="py-3 px-3">Reg / OT / ND hrs</th><th class="py-3 px-3">Rate/hr</th><th class="py-3 px-3">Gross</th><th class="py-3 px-3">Late</th><th class="py-3 px-3">Deductions</th><th class="py-3 px-3">Cash advance</th><th class="py-3 px-3">Net pay</th></tr>');
    $('#payroll-tbody').html(rows.map(r => `<tr class="hover:bg-sky-50/50"><td class="py-3 px-3 font-bold text-slate-800">${r.e.name}</td><td class="px-3">${r.shifts}</td><td class="px-3">${r.reg.toFixed(1)} / ${r.over.toFixed(1)} / ${r.nd.toFixed(1)}</td><td class="px-3">${inp(r.e.name, 'rate', r.e.rate)}</td><td class="px-3">${peso(r.gross)}</td><td class="px-3">${r.late ? r.late + ' min (-' + peso(r.lateAmt) + ')' : '-'}</td><td class="px-3">${inp(r.e.name, 'deduction', r.e.deduction)}</td><td class="px-3">${inp(r.e.name, 'advance', r.e.advance)}</td><td class="px-3 font-extrabold text-sky-700">${peso(r.net)}</td></tr>`).join(''));
    const t = k => rows.reduce((a, r) => a + r[k], 0);
    $('#payroll-tfoot').html(`<tr class="border-t-2 border-slate-200 font-extrabold"><td class="py-3 px-3">Total (unpaid)</td><td class="px-3">${t('shifts')}</td><td class="px-3">${t('hours').toFixed(1)} h</td><td></td><td class="px-3">${peso(t('gross'))}</td><td></td><td></td><td></td><td class="px-3 text-sky-700">${peso(t('net'))}</td></tr>`);
    $('#pay-history').html(state.payruns.slice(0, 40).map(p => `<tr><td class="py-2 px-3 font-bold">${p.employee}</td><td class="px-3">${p.from} to ${p.to}</td><td class="px-3">${fdt(p.paidAt)}</td><td class="px-3 font-bold text-sky-700">${peso(p.net)}</td><td class="px-3"><button class="text-xs font-bold text-sky-700" onclick="showSlip('${p.id}')">Payslip</button></td></tr>`).join('') || '<tr><td class="py-3 px-3 text-slate-400" colspan="5">No payments recorded yet.</td></tr>');
}
function setPayField(name, field, val) {
    const e = empOf(name), old = e[field]; e[field] = Math.max(0, parseFloat(val) || 0);
    audit('Payroll field changed', `${name}: ${field} ${old} to ${e[field]}`); renderPayroll();
}
function markPaid() {
    const rows = payrollRows().filter(r => r.shifts);
    if (!rows.length) return showToast('Nothing to pay', 'No unpaid shifts in this period.', 'rose');
    if (!confirm(`Mark ${rows.length} crew as paid? Total net pay: ${peso(rows.reduce((a, r) => a + r.net, 0))}. Their cash advance and deductions will reset to zero.`)) return;
    const id = 'run_' + Date.now(), from = $('#pay-from').val() || 'first shift', to = $('#pay-to').val() || 'latest shift';
    rows.forEach(r => {
        state.payruns.unshift({ id: id + '_' + r.e.name.split(' ')[0], employee: r.e.name, from, to, shifts: r.shifts, reg: r.reg, over: r.over, nd: r.nd, late: r.late, rate: r.e.rate, gross: r.gross, lateAmt: r.lateAmt, deduction: r.e.deduction, advance: r.e.advance, net: r.net, paidAt: Date.now() });
        r.logs.forEach(l => l.payId = id); r.e.deduction = 0; r.e.advance = 0;
    });
    audit('Payroll paid', `${rows.length} crew, ${from} to ${to}`); renderAll(); showToast('Marked as paid', 'Payslips are now available to each crew member.', 'sky');
}
function showSlip(id) {
    const p = state.payruns.find(x => x.id === id), L = (a, b, c = '') => `<div class="flex justify-between text-sm py-1 ${c}"><span>${a}</span><span>${b}</span></div>`;
    $('#slip-body').html(`<h3 class="brand-font text-xl font-extrabold text-slate-900">Aqua Four Payslip</h3><p class="text-xs text-slate-500 mb-3">${p.employee}<br>Period: ${p.from} to ${p.to} &bull; Paid ${fdt(p.paidAt)}</p>`
        + L(`Regular ${p.reg.toFixed(2)} h x ${peso(p.rate)}`, peso(p.reg * p.rate)) + L(`Overtime ${p.over.toFixed(2)} h x 125%`, peso(p.over * p.rate * 1.25)) + L(`Night differential ${p.nd.toFixed(2)} h x 10%`, peso(p.nd * p.rate * 0.1))
        + L('Gross pay', peso(p.gross), 'font-bold border-t mt-1 pt-2') + L(`Late (${p.late} min)`, '-' + peso(p.lateAmt)) + L('Other deductions', '-' + peso(p.deduction)) + L('Cash advance', '-' + peso(p.advance))
        + L('Net pay', peso(p.net), 'font-extrabold text-lg border-t-2 mt-1 pt-2 text-sky-700'));
    openModal('slip-modal');
}
function renderSlips() {
    if (!$('#my-slips').length) return;
    $('#my-slips').html(state.payruns.filter(p => p.employee === state.currentEmployee).slice(0, 12).map(p => `<button onclick="showSlip('${p.id}')" class="w-full flex justify-between text-xs p-3 rounded-xl border border-sky-100 bg-sky-50/40 mb-2 font-semibold"><span>${p.from} to ${p.to}</span><span class="text-sky-700">${peso(p.net)}</span></button>`).join('') || '<p class="text-xs text-slate-400 py-2 text-center">No payslips yet.</p>');
}
function csvCell(value) {
    let text = value == null ? '' : String(value);
    if (/^\s*[=+\-@]/.test(text)) text = "'" + text;
    return `"${text.replace(/"/g, '""')}"`;
}
function downloadCsv(filename, headers, rows, title) {
    const content = [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(title || 'CSV Exported', `${filename} downloaded.`, 'sky');
}
function exportActiveCrewCSV() {
    const rows = Object.entries(state.activeSessions).map(([name, session]) => [name, new Date(session.startTime).toISOString(), ((Date.now() - session.startTime) / 36e5).toFixed(2)]);
    downloadCsv('aqua-four-active-crew.csv', ['Crew', 'Clocked in at', 'Elapsed hours'], rows, 'Active crew exported');
}
function exportShiftLogsCSV() {
    const rows = state.timeLogs.slice(0, 60).map(log => [log.employee, log.date, log.clockIn, log.clockOut, (log.durationSeconds / 3600).toFixed(2), log.late || 0, log.payId ? 'Paid' : 'Unpaid']);
    downloadCsv('aqua-four-shift-logs.csv', ['Crew', 'Date', 'Clock in', 'Clock out', 'Hours', 'Late minutes', 'Payroll status'], rows, 'Shift logs exported');
}
function exportAuditCSV() {
    const rows = state.audit.slice(0, 60).map(entry => [new Date(entry.t).toISOString(), entry.by, entry.action, entry.detail]);
    downloadCsv('aqua-four-audit-log.csv', ['When', 'By', 'Action', 'Details'], rows, 'Audit log exported');
}
function exportAccountsCSV() {
    const rows = state.users.map(user => {
        const employee = user.employee && empOf(user.employee);
        const role = user.role === 'superadmin' ? 'Super Admin' : user.role === 'admin' ? 'Manager' : 'Crew';
        const schedule = employee ? `${employee.start} - ${employee.end}` : '';
        return [user.display, user.username, role, schedule, user.active === false ? 'Deactivated' : 'Active'];
    });
    downloadCsv('aqua-four-accounts-and-schedules.csv', ['Display name', 'Username', 'Role', 'Scheduled shift', 'Status'], rows, 'Accounts exported');
}
function exportSettingsCSV() {
    const settings = state.settings, geo = settings.geo;
    const rows = [
        ['Geofence enabled', geo.on ? 'Yes' : 'No'],
        ['Station latitude', geo.lat],
        ['Station longitude', geo.lng],
        ['Geofence radius (m)', geo.radius],
        ['Overtime after (hours)', settings.otAfter],
        ['Long-shift alert (hours)', settings.longShift],
        ['Annual leave quota (days)', settings.quota]
    ];
    downloadCsv('aqua-four-station-settings.csv', ['Setting', 'Value'], rows, 'Station settings exported');
}
function exportPayrollCSV() {
    const from = document.getElementById('pay-from').value, to = document.getElementById('pay-to').value;
    const rows = payrollRows().map(r => [r.e.name, r.shifts, r.reg.toFixed(2), r.over.toFixed(2), r.nd.toFixed(2), r.late, r.e.rate, r.gross.toFixed(2), r.lateAmt.toFixed(2), r.e.deduction, r.e.advance, r.net.toFixed(2)]);
    downloadCsv(`aqua-four-payroll_${from || 'start'}_to_${to || 'latest'}.csv`, ['Crew', 'Shifts', 'Regular hrs', 'OT hrs', 'ND hrs', 'Late min', 'Rate per hr', 'Gross', 'Late deduction', 'Deductions', 'Cash advance', 'Net pay'], rows, 'Payroll exported');
}

// ----- Leave: balance, reject reason, notifications -----
const localDateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const dateRange = (start, end) => {
    if (!start || !end) return [];
    const [sy, sm, sd] = start.split('-').map(Number), [ey, em, ed] = end.split('-').map(Number);
    const first = Date.UTC(sy, sm - 1, sd), last = Date.UTC(ey, em - 1, ed), dates = [];
    for (let day = first; day <= last; day += 864e5) dates.push(new Date(day).toISOString().slice(0, 10));
    return dates;
};
const datesForLeave = request => Array.isArray(request.leaveDates) && request.leaveDates.length ? [...new Set(request.leaveDates)].sort() : dateRange(request.startDate, request.endDate);
const leaveDays = (request, year = new Date().getFullYear()) => datesForLeave(request).filter(date => Number(date.slice(0, 4)) === year).length;
function leaveUsedByOwner(ownerKey, year = new Date().getFullYear()) {
    return state.leaveRequests.filter(request => leaveRequestOwnerKey(request) === ownerKey && request.status === 'Approved').reduce((total, request) => total + leaveDays(request, year), 0);
}
const leaveUsed = (name, year = new Date().getFullYear()) => leaveUsedByOwner(employeeOwnerKey(name), year);
function leaveReserved(name, year = new Date().getFullYear()) {
    const ownerKey = employeeOwnerKey(name);
    return state.leaveRequests.filter(request => leaveRequestOwnerKey(request) === ownerKey && ['Approved', 'Pending'].includes(request.status))
        .reduce((total, request) => total + leaveDays(request, year), 0);
}
const leaveBalanceRemaining = (name, year = new Date().getFullYear()) => Math.max(0, Number(state.settings.quota) - leaveReserved(name, year));
const leaveUsedForRequest = (request, year = new Date().getFullYear()) => leaveUsedByOwner(leaveRequestOwnerKey(request), year);
const formatLeaveDates = request => datesForLeave(request).join(', ');
function getLeaveOverlaps(dates, employee) {
    const selected = new Set(dates), matches = [];
    state.leaveRequests.filter(r => ['Pending', 'Approved'].includes(r.status)).forEach(r => {
        const sameEmployee = leaveMatchesEmployee(r, employee);
        datesForLeave(r).forEach(date => { if (selected.has(date)) matches.push({ date, employee: sameEmployee ? 'your request' : r.employee }); });
    });
    return matches;
}
let leaveCalendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let selectedLeaveDates = new Set();
function renderLeaveCalendar() {
    const title = document.getElementById('leave-calendar-title'), calendar = document.getElementById('leave-calendar');
    if (!title || !calendar) return;
    title.textContent = leaveCalendarMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const year = leaveCalendarMonth.getFullYear(), month = leaveCalendarMonth.getMonth();
    const remaining = leaveBalanceRemaining(state.currentEmployee, year);
    const selectedInYear = [...selectedLeaveDates].filter(date => Number(date.slice(0, 4)) === year).length;
    const startOffset = new Date(year, month, 1).getDay(), dayCount = new Date(year, month + 1, 0).getDate();
    calendar.innerHTML = '';
    for (let blank = 0; blank < startOffset; blank++) calendar.insertAdjacentHTML('beforeend', '<span aria-hidden="true"></span>');
    for (let day = 1; day <= dayCount; day++) {
        const date = localDateKey(new Date(year, month, day)), selected = selectedLeaveDates.has(date);
        const isPast = date < localDateKey(new Date());
        const atLimit = !selected && selectedInYear >= remaining;
        const button = document.createElement('button');
        button.type = 'button';
        button.disabled = isPast || atLimit;
        button.textContent = day;
        button.setAttribute('aria-pressed', String(selected));
        button.setAttribute('aria-label', `${date}${isPast ? ', unavailable, past date' : atLimit ? ', unavailable, leave balance reached' : selected ? ', selected' : ''}`);
        button.className = `aspect-square rounded-lg text-xs font-semibold transition-colors ${isPast || atLimit ? 'cursor-not-allowed bg-slate-100 text-slate-300' : selected ? 'bg-sky-600 text-white shadow-sm' : 'bg-white text-slate-700 hover:bg-sky-100 border border-sky-100'}`;
        button.addEventListener('click', () => {
            if (isPast) return;
            selectedLeaveDates.has(date) ? selectedLeaveDates.delete(date) : selectedLeaveDates.add(date);
            renderLeaveCalendar();
            updateLeaveSelectionSummary();
        });
        calendar.appendChild(button);
    }
    updateLeaveSelectionSummary();
}
function changeLeaveMonth(offset) {
    leaveCalendarMonth = new Date(leaveCalendarMonth.getFullYear(), leaveCalendarMonth.getMonth() + offset, 1);
    renderLeaveCalendar();
}
function updateLeaveSelectionSummary() {
    const dates = [...selectedLeaveDates].sort(), summary = document.getElementById('leave-selection-summary');
    if (!summary) return;
    const year = leaveCalendarMonth.getFullYear(), pickedThisYear = dates.filter(date => Number(date.slice(0, 4)) === year).length;
    const available = leaveBalanceRemaining(state.currentEmployee, year);
    summary.textContent = `${dates.length ? `${dates.length} selected: ${dates.join(', ')}. ` : ''}${available - pickedThisYear} of ${available} available day${available === 1 ? '' : 's'} left for ${year}.`;
    const overlaps = getLeaveOverlaps(dates, state.currentEmployee), warning = document.getElementById('leave-overlap-warning');
    warning.classList.toggle('hidden', overlaps.length === 0);
    warning.textContent = overlaps.length ? `Overlap with other crew requests: ${overlaps.map(item => `${item.date} (${item.employee})`).join(', ')}` : '';
}
function renderBalance() {
    const left = leaveBalanceRemaining(state.currentEmployee);
    const notes = state.leaveRequests.filter(r => leaveMatchesEmployee(r, state.currentEmployee) && r.note);
    $('#leave-balance').html(`<h3 class="font-bold text-slate-800 text-base">Leave balance</h3><p class="text-3xl font-black text-sky-600 mt-1">${left} <span class="text-sm font-semibold text-slate-500">of ${state.settings.quota} days left this year</span></p>` + notes.map(r => `<p class="text-xs mt-2 p-2.5 rounded-xl bg-rose-50 border border-rose-100 text-rose-700"><b>${formatLeaveDates(r)} rejected:</b> ${r.note}</p>`).join(''));
}
window.handleLeaveAction = (id, action) => {
    const r = state.leaveRequests.find(x => x.id === id); if (!r) return;
    let note = '';
    if (action === 'Rejected') { note = clean(prompt('Reason for rejecting (the crew will see this):') || ''); if (!note) return showToast('Reason needed', 'Add a reason to reject a request.', 'rose'); }
    else if (leaveUsedForRequest(r) + leaveDays(r) > state.settings.quota && !confirm('This goes over the yearly leave balance. Approve anyway?')) return;
    r.status = action; r.note = note; r.seen = false;
    audit('Leave ' + action, `${r.employee}, ${formatLeaveDates(r)}${note ? '. ' + note : ''}`);
    renderAll(); showToast('Leave ' + action, `Request by ${r.employee} was ${action.toLowerCase()}.`, action === 'Approved' ? 'emerald' : 'rose');
};
function notifyLeave(u) {
    if (!u.employee) return;
    const ownerKey = u.employeeId || employeeOwnerKey(u.employee);
    const fresh = state.leaveRequests.filter(r => leaveRequestOwnerKey(r) === ownerKey && r.status !== 'Pending' && r.seen === false);
    if (!fresh.length) return;
    fresh.forEach(r => r.seen = true); persist();
    setTimeout(() => showToast('Leave update', fresh.map(r => `${formatLeaveDates(r)}: ${r.status}`).join(', '), 'sky'), 1200);
}

// ----- Accounts: reset, deactivate, change password, schedule, settings -----
function renderAccounts() {
    $('#acc-body').html(state.users.map(u => {
        const e = u.employee && empOf(u.employee), isSelf = me && u.username === me.username;
        const canManage = me && (me.role === 'superadmin' || u.role === 'employee');
        const role = u.role === 'superadmin' ? 'Super Admin' : u.role === 'admin' ? 'Manager' : 'Crew';
        const roleAction = me && me.role === 'superadmin' && !isSelf && u.role !== 'superadmin'
            ? `<button class="block text-[11px] font-bold text-sky-700 mt-1" onclick="setUserRole('${u.username}','${u.role === 'admin' ? 'employee' : 'admin'}')">Make ${u.role === 'admin' ? 'crew' : 'manager'}</button>` : '';
        const t = f => `<input type="time" value="${e ? e[f] : ''}" onchange="setSched('${e ? e.name : ''}','${f}',this.value)" class="inp !w-28 !py-1.5">`;
        const actions = canManage && !isSelf ? `<button class="text-xs font-bold text-sky-700 mr-3" onclick="resetPw('${u.username}')">Reset password</button><button class="text-xs font-bold text-rose-600" onclick="toggleActive('${u.username}')">${u.active === false ? 'Reactivate' : 'Deactivate'}</button>` : '';
        return `<tr><td class="py-3 px-3 font-bold">${u.display}<span class="block text-xs text-slate-400 font-medium">${u.username}</span></td><td class="px-3">${role}${roleAction}</td><td class="px-3 whitespace-nowrap">${e ? t('start') + ' to ' + t('end') : '-'}</td><td class="px-3 font-bold ${u.active === false ? 'text-rose-600' : 'text-emerald-600'}">${u.active === false ? 'Deactivated' : 'Active'}</td><td class="px-3 whitespace-nowrap">${actions}</td></tr>`;
    }).join(''));
    const g = state.settings.geo;
    $('#set-geo-on').prop('checked', g.on); $('#set-lat').val(g.lat); $('#set-lng').val(g.lng); $('#set-rad').val(g.radius); $('#set-ot').val(state.settings.otAfter); $('#set-long').val(state.settings.longShift); $('#set-quota').val(state.settings.quota);
}
function setSched(name, f, v) { const e = empOf(name); if (!e || !v) return; e[f] = v; audit('Schedule changed', `${name}: ${f} ${v}`); }
function saveSettings() {
    const n = id => parseFloat($(id).val()), g = { on: $('#set-geo-on').is(':checked'), lat: n('#set-lat'), lng: n('#set-lng'), radius: n('#set-rad') };
    if (g.on && [g.lat, g.lng, g.radius].some(isNaN)) return showToast('Check location', 'Enter latitude, longitude and radius.', 'rose');
    if ([n('#set-ot'), n('#set-long'), n('#set-quota')].some(isNaN)) return showToast('Check numbers', 'Fill in every setting.', 'rose');
    Object.assign(state.settings, { geo: g, otAfter: n('#set-ot'), longShift: n('#set-long'), quota: n('#set-quota') });
    audit('Settings saved', `Location check ${g.on ? 'on (' + g.radius + ' m)' : 'off'}, OT after ${state.settings.otAfter} h`); showToast('Settings saved', 'New rules apply right away.', 'sky');
}
function resetPw(un) {
    const u = state.users.find(x => x.username === un), pw = 'Aqua' + Math.floor(1000 + Math.random() * 9000);
    if (!u || !me || (u.role !== 'employee' && me.role !== 'superadmin')) return showToast('Not allowed', 'Only super admins can manage administrator accounts.', 'rose');
    u.pass = hash(pw); u.mustChange = true; audit('Password reset', un);
    prompt(`Temporary password for ${u.display}. Copy it and give it to them. They must change it at next login:`, pw);
}
function toggleActive(un) {
    const u = state.users.find(x => x.username === un);
    if (!u || !me || u.username === me.username || (u.role !== 'employee' && me.role !== 'superadmin')) return showToast('Not allowed', 'Only super admins can manage administrator accounts.', 'rose');
    if (!confirm(`${u.active === false ? 'Reactivate' : 'Deactivate'} ${u.display}?`)) return;
    u.active = u.active === false; audit(u.active ? 'Account reactivated' : 'Account deactivated', un); renderAccounts();
}
function setUserRole(un, role) {
    const user = state.users.find(x => x.username === un);
    if (!user || !me || me.role !== 'superadmin' || user.username === me.username || user.role === 'superadmin' || !['admin', 'employee'].includes(role)) return showToast('Not allowed', 'Only the super admin can change crew and manager roles.', 'rose');
    user.role = role;
    audit('Account role changed', `${un} is now ${role === 'admin' ? 'Manager' : 'Crew'}`);
    renderAccounts();
}
function savePw() {
    const o = $('#pw-old').val(), n = $('#pw-new').val();
    if (me.pass !== hash(o)) return showToast('Wrong password', 'Your current password is incorrect.', 'rose');
    if (!RX.pass.test(n)) return showToast('Weak password', '6\u201330 characters with a letter and a number, no spaces.', 'rose');
    if (n !== $('#pw-new2').val()) return showToast('Not matching', 'The new passwords do not match.', 'rose');
    me.pass = hash(n); me.mustChange = false; audit('Password changed', me.username);
    closeModal('pw-modal'); $('#pw-modal input').val(''); showToast('Password updated', 'Use the new password next time.', 'sky');
}
const _ss = startSession, _ap = applyUser;
window.startSession = u => u.active === false ? authError('This account is deactivated. Ask your manager to reactivate it.') : _ss(u);
window.applyUser = u => { if (u.active === false) { doLogout(); return authError('This account is deactivated. Ask your manager.'); } _ap(u); if (u.mustChange) openModal('pw-modal'); notifyLeave(u); };

// ----- Backup / restore -----
const BK = ['timeLogs', 'activeSessions', 'leaveRequests', 'employees', 'users', 'settings', 'audit', 'payruns'];
function backupData() {
    const o = {}; BK.forEach(k => o['aqua_' + k] = localStorage.getItem('aqua_' + k));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(o)], { type: 'application/json' })); a.download = 'aqua-four-backup.json'; a.click();
    audit('Backup downloaded', '');
}
function restoreData(inp) {
    const f = inp.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => { try { const o = JSON.parse(rd.result); if (!confirm('Replace ALL current data with this backup?')) return; BK.forEach(k => { if (typeof o['aqua_' + k] === 'string') localStorage.setItem('aqua_' + k, o['aqua_' + k]); }); location.reload(); } catch (e) { showToast('Invalid file', 'That is not an Aqua Four backup.', 'rose'); } };
    rd.readAsText(f);
}
const _rs = resetAllData; window.resetAllData = () => { SK.forEach(k => localStorage.removeItem('aqua_' + k)); _rs(); };

// ----- Hook into existing render + boot -----
window.renderAdminExtras = function () {
    const st = document.getElementById('stat-staff'); if (st) st.innerText = state.employees.length;
    if (admTab === 'payroll') renderPayroll(); if (admTab === 'analytics') renderAnalytics(); if (admTab === 'accounts') renderAccounts(); if (admTab === 'logs') renderLogsAudit();
    renderBalance(); renderSlips();
};
$(function () {
    document.head.insertAdjacentHTML('beforeend', '<style>@media print{body>*:not(#slip-modal){display:none!important}#slip-modal{position:static!important;background:#fff!important;display:block!important}.no-print{display:none!important}}</style>');
    const par = $('#employee-leave-history').parent();
    par.before(`<div id="leave-balance" class="${card}"></div>`).after(`<div class="${card}"><h3 class="font-bold text-slate-800 text-base mb-3"><i class="fa-solid fa-file-invoice-dollar text-sky-600 mr-2"></i>My payslips</h3><div id="my-slips"></div></div>`);
    $('[data-adm=payroll] button[onclick="exportPayrollCSV()"]').after('<button onclick="markPaid()" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2.5 rounded-2xl text-xs"><i class="fa-solid fa-circle-check mr-1.5"></i>Mark as paid</button>');
    $('[data-adm=payroll]').append('<div><h4 class="font-bold text-slate-800 mb-2">Payment history</h4><div class="overflow-x-auto"><table class="w-full text-left text-sm"><tbody id="pay-history" class="divide-y divide-slate-100"></tbody></table></div></div>');
    $('#login-form').append('<button type="button" id="forgot-btn" class="text-xs font-semibold text-sky-700 w-full text-center">Forgot password?</button>');
    $('#forgot-btn').on('click', () => authError('Ask your manager to reset your password in Accounts. You will get a temporary one.'));
    $('#user-bar span').first().append(' &nbsp;<button onclick="openModal(\'pw-modal\')" class="font-bold text-sky-300 hover:text-sky-200 ml-2">Change password</button>');
    $(document).on('keydown', e => { if (e.key === 'Escape') ['edit-modal', 'slip-modal'].forEach(closeModal); });
    setInterval(() => {
        const s = me && me.employee && state.activeSessions[me.employee];
        if (s && !s.warned && (Date.now() - s.startTime) / 36e5 >= state.settings.longShift) { s.warned = true; persist(); showToast('Still on shift?', `You have been clocked in for ${state.settings.longShift}+ hours. Clock out if you are done.`, 'rose'); }
    }, 6e4);
    renderLeaveCalendar();
    renderAll();
});
