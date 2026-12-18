        let state = {
            activeRole: 'employee',
            currentEmployee: 'Mateo (Delivery Driver)',
            timeLogs: JSON.parse(localStorage.getItem('aqua_timeLogs')) || [
                { id: '1', employee: 'Mateo (Delivery Driver)', date: '2026-10-05', clockIn: '08:00 AM', clockOut: '05:00 PM', durationSeconds: 32400 },
                { id: '2', employee: 'Kian (Filtration Tech)', date: '2026-10-05', clockIn: '08:30 AM', clockOut: '04:30 PM', durationSeconds: 28800 }
            ],
            activeSessions: JSON.parse(localStorage.getItem('aqua_activeSessions')) || {},
            leaveRequests: JSON.parse(localStorage.getItem('aqua_leaveRequests')) || [
                { id: 'l1', employee: 'Bea (Front Cashier)', type: 'Personal Day Off', startDate: '2026-10-12', endDate: '2026-10-12', reason: 'Family medical checkup', status: 'Pending', dateSubmitted: '2026-10-06' },
                { id: 'l2', employee: 'Mateo (Delivery Driver)', type: 'Equipment Maintenance Leave', startDate: '2026-10-15', endDate: '2026-10-16', reason: 'Delivery truck periodic PMS servicing', status: 'Pending', dateSubmitted: '2026-10-06' }
            ]
        };

        let timerInterval = null;

        function saveState() {
            localStorage.setItem('aqua_timeLogs', JSON.stringify(state.timeLogs));
            localStorage.setItem('aqua_activeSessions', JSON.stringify(state.activeSessions));
            localStorage.setItem('aqua_leaveRequests', JSON.stringify(state.leaveRequests));
        }

        window.addEventListener('DOMContentLoaded', () => {
            setInterval(updateLiveClock, 1000);
            updateLiveClock();
            initClockState();
            renderAll();
        });

        function updateLiveClock() {
            const now = new Date();
            document.getElementById('live-clock').innerText = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        }

        function switchRole(role) {
            state.activeRole = role;
            const btnEmp = document.getElementById('btn-employee');
            const btnAdmin = document.getElementById('btn-admin');
            const viewEmp = document.getElementById('view-employee');
            const viewAdmin = document.getElementById('view-admin');

            if (role === 'employee') {
                btnEmp.className = "px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 bg-sky-400 text-slate-950 shadow-md flex items-center space-x-2";
                btnAdmin.className = "px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 text-sky-200 hover:text-white flex items-center space-x-2";
                viewEmp.classList.remove('hidden');
                viewAdmin.classList.add('hidden');
            } else {
                btnAdmin.className = "px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 bg-sky-400 text-slate-950 shadow-md flex items-center space-x-2";
                btnEmp.className = "px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 text-sky-200 hover:text-white flex items-center space-x-2";
                viewAdmin.classList.remove('hidden');
                viewEmp.classList.add('hidden');
            }
            renderAll();
        }

        function changeActiveEmployee(employeeName) {
            state.currentEmployee = employeeName;
            selectedLeaveDates.clear();
            document.getElementById('current-employee-name').innerText = employeeName.split(' ')[0];
            document.getElementById('employee-select').value = employeeName;
            initClockState();
            renderEmployeeHistory();
            renderEmployeeLeaveHistory();
            renderLeaveCalendar();
        }

        function clockInBlockReason() {
            const today = localDateKey(new Date());
            if (state.activeSessions[state.currentEmployee]) return 'You are already clocked in.';
            if (state.leaveRequests.some(r => leaveMatchesEmployee(r, state.currentEmployee) && r.status === 'Approved' && datesForLeave(r).includes(today))) return 'You have approved leave today and cannot start a shift.';
            if (state.timeLogs.some(log => log.employee === state.currentEmployee && log.date === today)) return 'A shift has already been completed today.';
            return '';
        }

        function initClockState() {
            if (timerInterval) clearInterval(timerInterval);

            const session = state.activeSessions[state.currentEmployee];
            const btnIn = document.getElementById('btn-clock-in');
            const btnOut = document.getElementById('btn-clock-out');
            const statusInd = document.getElementById('status-indicator');
            const statusTxt = document.getElementById('status-text');

            if (session) {
                btnIn.disabled = true;
                btnIn.className = "flex-1 bg-sky-400/40 cursor-not-allowed text-slate-950 font-bold py-4 px-6 rounded-2xl transition-all flex items-center justify-center space-x-2.5";
                
                btnOut.disabled = false;
                btnOut.className = "flex-1 bg-rose-500 hover:bg-rose-600 active:scale-[0.99] text-white font-bold py-4 px-6 rounded-2xl transition-all shadow-lg shadow-rose-500/20 flex items-center justify-center space-x-2.5";

                statusInd.className = "w-2.5 h-2.5 rounded-full bg-sky-300 animate-ping mr-2";
                statusTxt.innerText = "Currently On Shift (Clocked In)";

                const startTime = session.startTime;
                updateTimerDisplay(startTime);
                timerInterval = setInterval(() => updateTimerDisplay(startTime), 1000);
            } else {
                const blockReason = clockInBlockReason();
                btnIn.disabled = Boolean(blockReason);
                btnIn.title = blockReason;
                btnIn.className = `flex-1 ${blockReason ? 'bg-sky-400/40 cursor-not-allowed' : 'bg-sky-400 hover:bg-sky-300 active:scale-[0.99] shadow-lg shadow-sky-400/20'} text-slate-950 font-bold py-4 px-6 rounded-2xl transition-all flex items-center justify-center space-x-2.5`;
                
                btnOut.disabled = true;
                btnOut.className = "flex-1 bg-rose-500/40 cursor-not-allowed text-white font-bold py-4 px-6 rounded-2xl transition-all flex items-center justify-center space-x-2.5";

                statusInd.className = "w-2.5 h-2.5 rounded-full bg-slate-400 mr-2";
                statusTxt.innerText = blockReason.includes('approved leave') ? 'Approved Leave Today' : blockReason ? 'Shift Completed Today' : 'Off Shift / Not Clocked In';
                document.getElementById('timer-display').innerText = "00:00:00";
            }
        }

        function updateTimerDisplay(startTime) {
            const now = Date.now();
            const diffSeconds = Math.floor((now - startTime) / 1000);
            
            const hours = String(Math.floor(diffSeconds / 3600)).padStart(2, '0');
            const minutes = String(Math.floor((diffSeconds % 3600) / 60)).padStart(2, '0');
            const seconds = String(diffSeconds % 60).padStart(2, '0');

            document.getElementById('timer-display').innerText = `${hours}:${minutes}:${seconds}`;
        }

        function handleClockIn() {
            const blockReason = clockInBlockReason();
            if (blockReason) {
                showToast('Cannot start shift', blockReason, 'rose');
                return false;
            }
            const now = Date.now();
            state.activeSessions[state.currentEmployee] = { startTime: now };
            saveState();
            initClockState();
            renderAll();
            showToast('Shift Started', `Shift started for ${state.currentEmployee}.`, 'sky');
            return true;
        }

        function handleClockOut() {
            if (!state.activeSessions[state.currentEmployee]) return;
            document.getElementById('confirm-elapsed').innerText = document.getElementById('timer-display').innerText;
            const m = document.getElementById('confirm-modal');
            m.classList.remove('hidden'); m.classList.add('flex');
        }
        function closeConfirm() {
            const m = document.getElementById('confirm-modal');
            m.classList.add('hidden'); m.classList.remove('flex');
        }
        function confirmClockOut() {
            const session = state.activeSessions[state.currentEmployee];
            if (!session) return;

            const now = Date.now();
            const durationSeconds = Math.floor((now - session.startTime) / 1000);
            
            const startDateObj = new Date(session.startTime);
            const endDateObj = new Date(now);

            const dateStr = localDateKey(startDateObj);
            const clockInStr = startDateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const clockOutStr = endDateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

            const newLog = {
                id: 'log_' + Date.now(),
                employee: state.currentEmployee,
                date: dateStr,
                clockIn: clockInStr,
                clockOut: clockOutStr,
                durationSeconds: durationSeconds
            };

            state.timeLogs.unshift(newLog);
            delete state.activeSessions[state.currentEmployee];
            saveState();

            if (timerInterval) clearInterval(timerInterval);
            initClockState();
            renderAll();
            showToast('Shift Ended', `Shift completed. Duration logged: ${formatHours(durationSeconds)}.`, 'rose');
        }

        function submitLeaveRequest(e) {
            e.preventDefault();
            const type = document.getElementById('leave-type').value;
            const leaveDates = [...selectedLeaveDates].sort();
            const reason = document.getElementById('leave-reason').value;

            if (!leaveDates.length) {
                showToast('Choose leave dates', 'Select at least one date on the calendar.', 'rose');
                return;
            }
            const today = localDateKey(new Date());
            if (leaveDates.some(date => date < today)) {
                showToast('Past dates unavailable', 'Remove past dates before submitting the request.', 'rose');
                return;
            }
            const requestedByYear = leaveDates.reduce((counts, date) => {
                const year = Number(date.slice(0, 4));
                counts[year] = (counts[year] || 0) + 1;
                return counts;
            }, {});
            const exceededYear = Object.keys(requestedByYear).find(year => requestedByYear[year] > leaveBalanceRemaining(state.currentEmployee, Number(year)));
            if (exceededYear) {
                const remaining = leaveBalanceRemaining(state.currentEmployee, Number(exceededYear));
                showToast('Leave balance exceeded', `You have ${remaining} leave day${remaining === 1 ? '' : 's'} available for ${exceededYear}. Remove dates before submitting.`, 'rose');
                return;
            }
            const overlaps = getLeaveOverlaps(leaveDates, state.currentEmployee);
            if (overlaps.length && !confirm(`These dates overlap with other crew leave requests: ${overlaps.map(x => `${x.date} (${x.employee})`).join(', ')}. Submit anyway?`)) return;

            const newRequest = {
                id: 'leave_' + Date.now(),
                employee: state.currentEmployee,
                employeeId: (empOf(state.currentEmployee) || {}).employeeId || null,
                type,
                startDate: leaveDates[0],
                endDate: leaveDates[leaveDates.length - 1],
                leaveDates,
                reason,
                status: 'Pending',
                dateSubmitted: new Date().toISOString().split('T')[0]
            };

            state.leaveRequests.unshift(newRequest);
            saveState();

            document.getElementById('leave-form').reset();
            selectedLeaveDates.clear();
            renderLeaveCalendar();
            renderAll();
            showToast('Leave Filed', `One request submitted for ${leaveDates.length} selected day${leaveDates.length === 1 ? '' : 's'}.`, 'sky');
        }

        function handleLeaveAction(requestId, action) {
            const req = state.leaveRequests.find(r => r.id === requestId);
            if (req) {
                req.status = action;
                saveState();
                renderAll();
                showToast(`Leave ${action}`, `Request by ${req.employee} was ${action.toLowerCase()} by manager.`, action === 'Approved' ? 'emerald' : 'rose');
            }
        }

        function renderAll() {
            renderAdminExtras();
            renderEmployeeHistory();
            renderEmployeeLeaveHistory();
            renderAdminDashboard();
            renderCrewOnShiftNow();
            renderLeaveCalendar();
        }

        function renderCrewOnShiftNow() {
            const list = document.getElementById('crew-on-shift-list');
            const entries = Object.entries(state.activeSessions).sort((a, b) => a[1].startTime - b[1].startTime);
            document.getElementById('crew-on-shift-count').textContent = `${entries.length} active`;
            list.replaceChildren();
            if (!entries.length) {
                const empty = document.createElement('p');
                empty.className = 'py-6 text-center text-sm text-slate-400';
                empty.textContent = 'No crew members are on shift right now.';
                list.appendChild(empty);
                return;
            }
            entries.forEach(([name, session]) => {
                const row = document.createElement('div');
                row.className = 'flex flex-wrap items-center justify-between gap-2 py-3';
                const nameLabel = document.createElement('span');
                nameLabel.className = 'font-semibold text-sm text-slate-800';
                nameLabel.textContent = name;
                const timeLabel = document.createElement('span');
                timeLabel.className = 'text-xs text-slate-500';
                timeLabel.textContent = `Clocked in ${new Date(session.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
                row.append(nameLabel, timeLabel);
                list.appendChild(row);
            });
        }

        function renderEmployeeHistory() {
            const tbody = document.getElementById('employee-history-tbody');
            const noMsg = document.getElementById('no-history-msg');
            const logs = state.timeLogs.filter(l => l.employee === state.currentEmployee);
            const active = Boolean(state.activeSessions[state.currentEmployee]);
            const presence = document.getElementById('crew-presence-badge');
            presence.innerText = active ? 'Active' : 'Absent';
            presence.className = `text-xs font-bold px-3.5 py-1.5 rounded-full border ${active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`;

            tbody.innerHTML = '';
            let totalSecs = 0;

            if (logs.length === 0) {
                noMsg.classList.remove('hidden');
            } else {
                noMsg.classList.add('hidden');
                logs.forEach(log => {
                    totalSecs += log.durationSeconds;
                    const tr = document.createElement('tr');
                    tr.className = "hover:bg-sky-50/50 transition-colors";
                    tr.innerHTML = `
                        <td class="py-3.5 px-4 font-semibold text-slate-800">${log.date}</td>
                        <td class="py-3.5 px-4 text-sky-700 font-semibold"><i class="fa-solid fa-arrow-right-to-bracket mr-1.5"></i>${log.clockIn}</td>
                        <td class="py-3.5 px-4 text-rose-600 font-semibold"><i class="fa-solid fa-arrow-right-from-bracket mr-1.5"></i>${log.clockOut}</td>
                        <td class="py-3.5 px-4 font-bold text-slate-700">${formatHours(log.durationSeconds)}</td>
                        <td class="py-3.5 px-4"><span class="text-xs font-bold px-2.5 py-1 rounded-full bg-sky-50 text-sky-700">Completed</span></td>
                    `;
                    tbody.appendChild(tr);
                });
            }

            const totalHoursNum = (totalSecs / 3600).toFixed(1);
            document.getElementById('total-hours-badge').innerText = `Total Hours: ${totalHoursNum} hrs \u2022 Est. pay ${peso(totalSecs / 3600 * rateOf(state.currentEmployee))}`;
        }

        function renderEmployeeLeaveHistory() {
            const container = document.getElementById('employee-leave-history');
            const leaves = state.leaveRequests.filter(l => leaveMatchesEmployee(l, state.currentEmployee));

            container.innerHTML = '';
            if (leaves.length === 0) {
                container.innerHTML = `<p class="text-xs text-slate-400 py-4 text-center">No leave applications submitted yet.</p>`;
                return;
            }

            leaves.forEach(leave => {
                let badgeClass = "bg-amber-50 text-amber-700 border-amber-200";
                let iconClass = "fa-hourglass-half text-amber-500";
                if (leave.status === 'Approved') {
                    badgeClass = "bg-emerald-50 text-emerald-700 border-emerald-200";
                    iconClass = "fa-circle-check text-emerald-500";
                } else if (leave.status === 'Rejected') {
                    badgeClass = "bg-rose-50 text-rose-700 border-rose-200";
                    iconClass = "fa-circle-xmark text-rose-500";
                }

                const div = document.createElement('div');
                div.className = "p-4 rounded-2xl border border-sky-100 bg-sky-50/40 space-y-2 text-xs font-medium";
                div.innerHTML = `
                    <div class="flex justify-between items-center">
                        <span class="font-bold text-slate-900">${leave.type}</span>
                        <span class="px-3 py-1 rounded-full font-bold border ${badgeClass} flex items-center space-x-1.5">
                            <i class="fa-solid ${iconClass}"></i>
                            <span>${leave.status}</span>
                        </span>
                    </div>
                    <div class="text-slate-500 flex justify-between">
                        <span><i class="fa-regular fa-calendar mr-1"></i> ${formatLeaveDates(leave)} (${datesForLeave(leave).length} day${datesForLeave(leave).length === 1 ? '' : 's'})</span>
                        <span>Filed: ${leave.dateSubmitted}</span>
                    </div>
                    <p class="text-slate-700 bg-white p-2.5 rounded-xl border border-sky-100 italic">"${leave.reason}"</p>
                `;
                container.appendChild(div);
            });
        }

        function renderAdminDashboard() {
            const activeCount = Object.keys(state.activeSessions).length;
            document.getElementById('stat-active-count').innerText = activeCount;

            const pendingLeaves = state.leaveRequests.filter(l => l.status === 'Pending');
            document.getElementById('stat-pending-leaves').innerText = pendingLeaves.length;
            document.getElementById('leave-queue-badge').innerText = `${pendingLeaves.length} Pending`;

            const queueContainer = document.getElementById('admin-leave-queue');
            const noQueueMsg = document.getElementById('no-leave-queue-msg');
            queueContainer.innerHTML = '';

            if (pendingLeaves.length === 0) {
                noQueueMsg.classList.remove('hidden');
            } else {
                noQueueMsg.classList.add('hidden');
                pendingLeaves.forEach(req => {
                    const card = document.createElement('div');
                    card.className = "p-5 rounded-2xl border border-sky-100 bg-sky-50/40 flex flex-col md:flex-row justify-between items-start md:items-center gap-4";
                    card.innerHTML = `
                        <div class="space-y-1.5">
                            <div class="flex items-center space-x-2.5">
                                <span class="font-extrabold text-slate-900 text-sm">${req.employee}</span>
                                <span class="bg-sky-100 text-sky-800 text-xs px-2.5 py-0.5 rounded-md font-bold">${req.type}</span>
                            </div>
                            <p class="text-xs text-slate-500 font-medium">
                                <i class="fa-regular fa-calendar mr-1"></i> ${formatLeaveDates(req)} (${datesForLeave(req).length} day${datesForLeave(req).length === 1 ? '' : 's'})
                                <span class="mx-2">&bull;</span> Submitted: ${req.dateSubmitted}
                            </p>
                            <p class="text-xs text-slate-700 bg-white p-2.5 rounded-xl border border-sky-100 mt-1 font-medium"><strong>Reason:</strong> ${req.reason}</p>
                        </div>
                        <div class="flex items-center space-x-2.5 w-full md:w-auto justify-end">
                            <button onclick="handleLeaveAction('${req.id}', 'Approved')" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2.5 rounded-xl text-xs transition-all shadow-sm flex items-center space-x-1.5">
                                <i class="fa-solid fa-check"></i>
                                <span>Approve</span>
                            </button>
                            <button onclick="handleLeaveAction('${req.id}', 'Rejected')" class="bg-rose-600 hover:bg-rose-700 text-white font-bold px-4 py-2.5 rounded-xl text-xs transition-all shadow-sm flex items-center space-x-1.5">
                                <i class="fa-solid fa-xmark"></i>
                                <span>Reject</span>
                            </button>
                        </div>
                    `;
                    queueContainer.appendChild(card);
                });
            }

            const adminLogsTbody = document.getElementById('admin-all-logs-tbody');
            const noAdminLogsMsg = document.getElementById('no-admin-logs-msg');
            adminLogsTbody.innerHTML = '';

            if (state.timeLogs.length === 0) {
                noAdminLogsMsg.classList.remove('hidden');
            } else {
                noAdminLogsMsg.classList.add('hidden');
                state.timeLogs.forEach(log => {
                    const tr = document.createElement('tr');
                    tr.className = "hover:bg-sky-50/50 transition-colors";
                    tr.innerHTML = `
                        <td class="py-3 px-3 font-bold text-slate-800">${log.employee}</td>
                        <td class="py-3 px-3 font-extrabold text-sky-600">${formatHours(log.durationSeconds)}</td>
                        <td class="py-3 px-3 text-slate-500 font-medium">${log.date}</td>
                    `;
                    adminLogsTbody.appendChild(tr);
                });
            }
        }

        function formatHours(totalSeconds) {
            const hrs = (totalSeconds / 3600).toFixed(1);
            return `${hrs} hrs`;
        }

        function showToast(title, message, theme = 'sky') {
            const toast = document.getElementById('toast-notification');
            const toastTitle = document.getElementById('toast-title');
            const toastMessage = document.getElementById('toast-message');
            const toastIcon = document.getElementById('toast-icon');

            toastTitle.innerText = title;
            toastMessage.innerText = message;

            if (theme === 'sky' || theme === 'emerald') {
                toastIcon.className = "text-sky-300 text-xl";
                toastIcon.innerHTML = '<i class="fa-solid fa-droplet"></i>';
            } else {
                toastIcon.className = "text-rose-400 text-xl";
                toastIcon.innerHTML = '<i class="fa-solid fa-circle-exclamation"></i>';
            }

            toast.classList.remove('translate-y-28', 'opacity-0');
            setTimeout(() => {
                toast.classList.add('translate-y-28', 'opacity-0');
            }, 3500);
        }

        function resetAllData() {
            localStorage.removeItem('aqua_timeLogs');
            localStorage.removeItem('aqua_activeSessions');
            localStorage.removeItem('aqua_leaveRequests');
            localStorage.removeItem('aqua_employees');
            location.reload();
        }
