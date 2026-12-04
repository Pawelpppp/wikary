'use strict';
/* Czas gry (WGD-8): sesja zaczyna się przy załadowaniu strony (przed Boot).
   Dokładnie jeden raport na sesję: przy końcu gry (scena Nick) albo przy wyjściu
   (pagehide / visibilitychange=hidden), co pierwsze. Błędy są po cichu (bez console.error).
   Nowa sesja zaczyna się dopiero przy starcie nowej gry (GS.reset), i tylko gdy poprzednia została już zaraportowana (albo pominięta jako <1 s).
   POST jest text/plain (jak sendBeacon), żeby nie robić preflightu CORS; backend może zwracać 404. */
const GameTime = (function () {
    const STORAGE = 'wikary_device_id';
    const ID_RE = /^[A-Za-z0-9-_]{1,64}$/;
    const state = { start: null, sent: false };

    function cfg() { return (typeof CFG !== 'undefined' && CFG.gametime) || {}; }

    function deviceId() {
        try {
            let id = localStorage.getItem(STORAGE);
            if (id && ID_RE.test(id)) return id;
            id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID()
                : ('id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
            id = String(id).replace(/[^A-Za-z0-9-_]/g, '').slice(0, 64) || ('id' + Date.now());
            localStorage.setItem(STORAGE, id);
            return id;
        } catch (e) { return 'anon'; }
    }

    function startSession(at) {
        state.start = at ? new Date(at) : new Date();
        state.sent = false;
    }

    function bodyFor(end) {
        const C = cfg();
        const min = Number(C.minSeconds) > 0 ? Number(C.minSeconds) : 1;
        const max = Number(C.maxSeconds) > 0 ? Number(C.maxSeconds) : 86400;
        const start = state.start;
        if (!start) return null;
        const elapsed = (end.getTime() - start.getTime()) / 1000;
        if (elapsed < min) return null;             // sesje krótsze niż minSeconds pomijamy
        const duration = Math.max(min, Math.min(max, Math.round(elapsed)));
        return {
            session_start: start.toISOString(),
            session_end: end.toISOString(),
            duration_seconds: duration,
            device_id: deviceId(),
        };
    }

    /** reason: 'end' (fetch keepalive) albo 'exit' (sendBeacon). Nigdy dwa razy na sesję. */
    function report(reason) {
        if (state.sent) return;
        state.sent = true;                          // flaga od razu, nawet gdy pomijamy albo wysyłka się wywali
        try {
            const url = String(cfg().url || '').trim();
            if (!url) return;
            const body = bodyFor(new Date());
            if (!body) return;
            const payload = JSON.stringify(body);
            if (reason === 'exit' && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
                navigator.sendBeacon(url, payload); // zwykły string = text/plain
                return;
            }
            fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain' },  // bez preflightu (application/json by go wymagał)
                body: payload,
                keepalive: true,
            }).catch(function () { /* po cichu */ });
        } catch (e) { /* po cichu */ }
    }

    function onNewGame() {
        if (state.sent) startSession();
    }

    function onVis() {
        try { if (document.visibilityState === 'hidden') report('exit'); } catch (e) { /* po cichu */ }
    }

    try {
        startSession();                             // załadowanie strony = start sesji
        window.addEventListener('pagehide', function () { report('exit'); });
        document.addEventListener('visibilitychange', onVis);
    } catch (e) { /* po cichu */ }

    return {
        get sent() { return state.sent; },
        get sessionStart() { return state.start; },
        startSession, report, onNewGame, deviceId,
    };
})();
