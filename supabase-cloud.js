// ===== Aqua Four cloud layer (Supabase) =====
// Keeps the app's in-memory state, but loads it from / saves it to Supabase.
(function () {
    ['timeLogs','activeSessions','leaveRequests','employees','users','settings','audit'].forEach(k => localStorage.removeItem('aqua_' + k));
    localStorage.removeItem('aqua_session');
    state.users = [];
    const toEmail = u => u.includes('@') ? u : `${u}@aquafour.example`;
    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
    const nameOf = e => `${e.full_name} (${e.position})`;
    const idOf = n => (empOf(n) || {}).employeeId;
    const isMgr = () => me && me.role !== 'employee';
    let pushTimer = null, pushing = false;
    const fail = (e) => { console.error(e); showToast('Cloud error', (e && e.message) || String(e), 'rose'); };

    async function hydrate() {
        const { data: { user } } = await sb.auth.getUser();
        if (!user) return null;
        const { data: p, error } = await sb.from('profiles').select('username,role,is_active,employee_id,employees(*)').eq('user_id', user.id).single();
        if (error || !p) { fail(error || 'No profile found'); return null; }
        if (!p.is_active) { await sb.auth.signOut(); authError('This account is deactivated. Ask your manager.'); return null; }
        const mgr = p.role !== 'crew';
        const [emps, logs, sess, leaves, sets, profs, aud] = await Promise.all([
            sb.from('employees').select('*'),
            sb.from('time_logs').select('*').order('clock_in', { ascending: false }).limit(500),
            sb.from('active_sessions').select('*'),
            sb.from('leave_requests').select('*').order('date_submitted', { ascending: false }),
            sb.from('station_settings').select('*').eq('setting_id', 1).maybeSingle(),
            mgr ? sb.from('profiles').select('username,role,is_active,employee_id') : { data: [] },
            mgr ? sb.from('audit_logs').select('*, profiles(username)').order('created_at', { ascending: false }).limit(300) : { data: [] }
        ]);
        const names = {};
        state.employees = (emps.data || []).map(e => { names[e.employee_id] = nameOf(e); return { employeeId: e.employee_id, name: nameOf(e), rate: +e.hourly_rate, deduction: +e.current_deduction, advance: +e.cash_advance, start: (e.shift_start || '08:00').slice(0, 5), end: (e.shift_end || '17:00').slice(0, 5) }; });
        state.timeLogs = (logs.data || []).map(l => { const a = new Date(l.clock_in).getTime(), b = l.clock_out ? new Date(l.clock_out).getTime() : a; return { id: l.client_id || l.log_id, employee: names[l.employee_id] || '?', date: l.work_date, startMs: a, endMs: b, clockIn: tm(a), clockOut: tm(b), durationSeconds: l.duration_seconds || 0, late: l.late_minutes, _p: 1 }; });
        state.activeSessions = {};
        (sess.data || []).forEach(s => { const n = names[s.employee_id]; if (n) state.activeSessions[n] = { startTime: new Date(s.start_time).getTime(), late: s.late_minutes, warned: s.long_shift_warned }; });
        state.leaveRequests = (leaves.data || []).map(r => { const d = [...r.leave_dates].sort(); return { id: r.client_id || r.leave_id, employee: names[r.employee_id] || '?', employeeId: r.employee_id, type: r.leave_type, startDate: d[0], endDate: d[d.length - 1], leaveDates: d, reason: r.reason || '', status: cap(r.status), managerNote: r.manager_note || '', dateSubmitted: r.date_submitted.slice(0, 10), _p: 1 }; });
        const s = sets.data;
        if (s) state.settings = { geo: { on: s.geofence_enabled, lat: s.station_lat ?? 13.9411, lng: s.station_lng ?? 121.1631, radius: s.geofence_radius_meters }, otAfter: +s.overtime_after_hours, longShift: +s.long_shift_alert_hours, quota: s.yearly_leave_quota };
        state.users = (profs.data || []).map(u => ({ username: u.username, role: u.role === 'crew' ? 'employee' : u.role, employee: names[u.employee_id] || null, employeeId: u.employee_id, display: (names[u.employee_id] || u.username).split(' (')[0], active: u.is_active, pass: '' }));
        state.audit = (aud.data || []).map(a => ({ t: new Date(a.created_at).getTime(), by: (a.profiles && a.profiles.username) || 'system', action: a.action_type, detail: a.action_detail || '', _p: 1 }));
        const emp = p.employees;
        return { username: p.username, role: mgr ? p.role : 'employee', employee: emp ? nameOf(emp) : null, employeeId: p.employee_id, display: emp ? emp.full_name : p.username, authId: user.id, email: user.email };
    }

    async function doPush() {
        if (!me || !me.authId) return;
        if (pushing) return cloudPush();
        pushing = true;
        try {
            const mgr = isMgr(), mine = n => mgr || n === me.employee;
            const tl = state.timeLogs.filter(l => (mgr || !l._p) && mine(l.employee) && idOf(l.employee) && l.startMs && l.endMs > l.startMs)
                .map(l => ({ client_id: l.id, employee_id: idOf(l.employee), work_date: l.date, clock_in: new Date(l.startMs).toISOString(), clock_out: new Date(l.endMs).toISOString(), late_minutes: l.late || 0, verification_method: 'manual' }));
            if (tl.length) { const r = await sb.from('time_logs').upsert(tl, { onConflict: 'client_id' }); if (r.error) throw r.error; state.timeLogs.forEach(l => { l._p = 1; }); }
            const gone = state.employees.filter(e => mine(e.name) && !state.activeSessions[e.name]).map(e => e.employeeId);
            if (gone.length) { const r = await sb.from('active_sessions').delete().in('employee_id', gone); if (r.error) throw r.error; }
            const rows = Object.keys(state.activeSessions).filter(n => mine(n) && idOf(n)).map(n => { const s = state.activeSessions[n]; return { employee_id: idOf(n), start_time: new Date(s.startTime).toISOString(), late_minutes: s.late || 0, long_shift_warned: !!s.warned }; });
            if (rows.length) { const r = await sb.from('active_sessions').upsert(rows, { onConflict: 'employee_id' }); if (r.error) throw r.error; }
            const leaveRow = r => ({ client_id: r.id, employee_id: idOf(r.employee), leave_type: r.type, leave_dates: r.leaveDates || [r.startDate], reason: r.reason || null, status: r.status.toLowerCase(), manager_note: r.managerNote || r.note || null, reviewed_by: mgr && r.status !== 'Pending' ? me.authId : null, reviewed_at: mgr && r.status !== 'Pending' ? new Date().toISOString() : null });
            const newLeaves = state.leaveRequests.filter(r => !r._p && mine(r.employee) && idOf(r.employee)).map(leaveRow);
            if (newLeaves.length) {
                const result = await sb.from('leave_requests').upsert(newLeaves, { onConflict: 'client_id' });
                if (result.error) throw result.error;
                state.leaveRequests.filter(r => !r._p && mine(r.employee)).forEach(r => { r._p = 1; });
            }
            // A review changes an existing row. Use UPDATE so Supabase does not
            // evaluate the INSERT policy as it can do for an upsert conflict.
            const reviewedLeaves = state.leaveRequests.filter(r => mgr && r._p && r._dirty && mine(r.employee) && idOf(r.employee));
            for (const request of reviewedLeaves) {
                const { client_id, employee_id, ...changes } = leaveRow(request);
                const result = await sb.from('leave_requests').update(changes).eq('client_id', client_id);
                if (result.error) throw result.error;
                request._dirty = false;
            }
            const au = state.audit.filter(a => !a._p).map(a => ({ performed_by_user_id: me.authId, action_type: a.action, action_detail: a.detail, created_at: new Date(a.t).toISOString() }));
            if (au.length) { const r = await sb.from('audit_logs').insert(au); if (r.error) throw r.error; state.audit.forEach(a => { a._p = 1; }); }
            if (mgr) {
                const g = state.settings.geo;
                await sb.from('station_settings').update({ geofence_enabled: g.on, station_lat: g.lat, station_lng: g.lng, geofence_radius_meters: g.radius, overtime_after_hours: state.settings.otAfter, long_shift_alert_hours: state.settings.longShift, yearly_leave_quota: state.settings.quota }).eq('setting_id', 1);
                for (const e of state.employees) await sb.from('employees').update({ hourly_rate: e.rate, current_deduction: e.deduction || 0, cash_advance: e.advance || 0, shift_start: e.start, shift_end: e.end }).eq('employee_id', e.employeeId);
            }
        } catch (e) { fail(e); }
        pushing = false;
    }
    function cloudPush() { clearTimeout(pushTimer); pushTimer = setTimeout(() => { pushTimer = null; doPush(); }, 700); }

    const _clSave = window.saveState, _clPersist = window.persist;
    window.saveState = function () { _clSave(); cloudPush(); };
    window.persist = function () { _clPersist(); cloudPush(); };
    const _clConfirmOut = window.confirmClockOut, _clLeaveAct = window.handleLeaveAction;
    window.confirmClockOut = function () { const s = state.activeSessions[state.currentEmployee]; const a = s && s.startTime; _clConfirmOut(); if (a && state.timeLogs[0] && !state.timeLogs[0].startMs) { Object.assign(state.timeLogs[0], { startMs: a, endMs: Date.now(), late: s.late || 0 }); cloudPush(); } };
    window.handleLeaveAction = function (id, action) { const r = state.leaveRequests.find(x => x.id === id); if (r) r._dirty = true; _clLeaveAct(id, action); };

    window.startSession = async function () {
        const u = await hydrate();
        if (!u) return;
        window.applyUser(u);
        showToast('Welcome', `Logged in as ${u.display}.`, 'sky');
    };
    window.doLogin = async function (e) {
        e.preventDefault();
        const u = document.getElementById('login-user').value.trim().toLowerCase(), p = document.getElementById('login-pass').value;
        if (!/^[a-z0-9_.@+-]{1,80}$/.test(u)) return authError('Enter your username or email.');
        const { error } = await sb.auth.signInWithPassword({ email: toEmail(u), password: p });
        if (error) return authError('Wrong username or password. Check both and try again.');
        authError('');
        await window.startSession();
    };
    const _clReg = window.doRegister;
    window.doRegister = async function (e) {
        e.preventDefault();
        const un = clean($('#reg-user').val()).toLowerCase(), pw = $('#reg-pass').val(), nm = clean($('#reg-name').val()), pos = $('#reg-pos').val();
        const before = state.users.length;
        _clReg(e);
        if (state.users.length === before) return;
        const { error } = await sb.auth.signUp({ email: toEmail(un), password: pw, options: { data: { full_name: nm, username: un, position: pos } } });
        if (error) { state.users.pop(); identityFlow.pendingUser = null; authError('Could not create account: ' + error.message); }
    };
    const _clLogout = window.doLogout;
    window.doLogout = async function () {
        await sb.auth.signOut();
        _clLogout();
        Object.assign(state, { timeLogs: [], activeSessions: {}, leaveRequests: [], employees: [], users: [], audit: [] });
        ['timeLogs','activeSessions','leaveRequests','employees','users','audit'].forEach(k => localStorage.removeItem('aqua_' + k));
    };
    window.savePw = async function () {
        const o = $('#pw-old').val(), n = $('#pw-new').val();
        if (!RX.pass.test(n)) return showToast('Weak password', '6\u201330 characters with a letter and a number, no spaces.', 'rose');
        if (n !== $('#pw-new2').val()) return showToast('Not matching', 'The new passwords do not match.', 'rose');
        const chk = await sb.auth.signInWithPassword({ email: me.email, password: o });
        if (chk.error) return showToast('Wrong password', 'Your current password is incorrect.', 'rose');
        const up = await sb.auth.updateUser({ password: n });
        if (up.error) return fail(up.error);
        sb.rpc('clear_must_change_password');
        audit('Password changed', me.username);
        closeModal('pw-modal'); $('#pw-modal input').val(''); showToast('Password updated', 'Use the new password next time.', 'sky');
    };
    $(function () {
        $('#login-user').removeAttr('maxlength pattern').attr('placeholder', 'Username or email');
        $('button[onclick="resetAllData()"]').hide();
        $('#forgot-btn').off('click').on('click', async () => {
            const u = $('#login-user').val().trim().toLowerCase();
            if (!u.includes('@')) return authError('Type your email in the box above first, then tap Forgot password.');
            const { error } = await sb.auth.resetPasswordForEmail(u, { redirectTo: location.origin + location.pathname });
            authError(error ? error.message : 'Password reset email sent. Check your inbox.');
        });
    });
    window.addEventListener('DOMContentLoaded', async () => {
        const { data: { session } } = await sb.auth.getSession();
        if (session) window.startSession();
    });
    setInterval(async () => {
        if (!me || !me.authId || pushTimer || pushing || document.hidden) return;
        const u = await hydrate();
        if (u) { me.display = u.display; renderAll(); }
    }, 30000);
})();
