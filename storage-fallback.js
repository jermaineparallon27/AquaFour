    // Fallback if the browser/preview blocks localStorage (sandboxed iframe, private mode): keep data in memory so the app still works.
    (function () {
        try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); }
        catch (e) {
            const m = {};
            Object.defineProperty(window, 'localStorage', { configurable: true, value: {
                getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }
            } });
        }
    })();
