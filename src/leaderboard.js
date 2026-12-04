'use strict';
/* Wspólna tablica wyników (GET/POST CFG.leaderboard.url, zawsze ?game=wikary).
   Wzorzec jak w Fibi Run: po wpisaniu nicku POST, potem GET top 20; przy błędzie sieci
   albo przekroczeniu timeout gra nie wisi (AbortController) i pokazuje komunikat.
   Na starcie: ogień w powietrze GET healthUrl (rozgrzewka śpiącego Azure SQL), bez czekania i bez cache.
   Ostatni nick zostaje w localStorage (wikary_last_nick). */
const Leaderboard = (function () {
    const NICK_KEY = 'wikary_last_nick';
    const cfg = () => (typeof CFG !== 'undefined' && CFG.leaderboard) ? CFG.leaderboard : {};
    const MAX = () => cfg().max || 20;
    const NICK_MAX = () => cfg().nickMax || 12;
    const sanitize = (s) => String(s || '').toLocaleUpperCase('pl-PL').replace(/[^A-Z0-9ĄĆĘŁŃÓŚŹŻ \-]/g, '').slice(0, NICK_MAX());

    function lastNick() { try { return sanitize(localStorage.getItem(NICK_KEY) || ''); } catch (e) { return ''; } }
    function rememberNick(n) { try { localStorage.setItem(NICK_KEY, n); } catch (e) { /* tryb prywatny */ } }

    function fmt(sec) { sec = Math.max(0, sec | 0); return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0'); }
    function fmtMs(ms) { return fmt((Number(ms) || 0) / 1000); }

    function clampScore(n) {
        const C = cfg(), v = Math.floor(Number(n));
        if (!Number.isFinite(v)) return C.scoreMin || 0;
        return Math.max(C.scoreMin || 0, Math.min(C.scoreMax || 1000000, v));
    }
    function clampTime(ms) {
        const C = cfg(), v = Math.floor(Number(ms));
        const lo = C.timeMinMs || 1000, hi = C.timeMaxMs || 86400000;
        if (!Number.isFinite(v)) return lo;
        return Math.max(lo, Math.min(hi, v));
    }

    /** ładunek POST: nick 1–12, score i time_ms w zakresie API */
    function pack(nick, score, timeMs) {
        return { nick: (sanitize(nick).trim() || 'KSIĄDZ'), score: clampScore(score), time_ms: clampTime(timeMs) };
    }

    function sort(rows) {
        return (rows || []).slice().sort((a, b) => (b.score - a.score) || (a.time_ms - b.time_ms)).slice(0, MAX());
    }

    function parseRow(e) {
        if (!e) return null;
        const nick = sanitize(e.nick).trim();
        const score = Math.floor(Number(e.score)), time_ms = Math.floor(Number(e.time_ms));
        if (!nick || !Number.isFinite(score) || !Number.isFinite(time_ms)) return null;
        return { nick, score, time_ms, created_at: e.created_at || '' };
    }

    function parseList(raw) {
        return sort((Array.isArray(raw) ? raw : []).map(parseRow).filter(Boolean));
    }

    function highlightIndex(rows, entry) {
        if (!entry) return -1;
        return rows.findIndex(e => e.nick === entry.nick && e.score === entry.score && e.time_ms === entry.time_ms);
    }

    /** zawsze dopina ?game=wikary (bez tego API zapisuje wynik w Fibi Run) */
    function scoresUrl() {
        const u = new URL(cfg().url, (typeof location !== 'undefined') ? location.href : 'http://localhost/');
        if (u.searchParams.get('game') !== 'wikary') u.searchParams.set('game', 'wikary');
        return u.toString();
    }

    function timeoutMs(method) {
        const C = cfg();
        if (method === 'POST') return C.postTimeoutMs || C.timeoutMs || 20000;
        return C.getTimeoutMs || C.timeoutMs || 20000;
    }

    function request(method, body) {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), timeoutMs(method));
        const opt = { method: method, headers: { Accept: 'application/json' }, signal: ctrl.signal };
        if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
        return fetch(scoresUrl(), opt).finally(() => clearTimeout(t));
    }

    /** jedno ponowienie przy HTTP 500, błędzie sieci albo timeout; bez ponawiania przy 400 */
    function requestRetry(method, body) {
        return request(method, body).then(r => {
            if (r.status === 500) {
                if (typeof console !== 'undefined' && console.debug) console.debug('leaderboard', method, '500, retry');
                return request(method, body);
            }
            return r;
        }, err => {
            if (typeof console !== 'undefined' && console.debug) console.debug('leaderboard', method, 'retry', err && (err.name || err.message));
            return request(method, body);
        });
    }

    function fetchList(retry) {
        const req = retry ? requestRetry('GET') : request('GET');
        return req.then(r => {
            if (!r.ok) { const err = new Error('http'); err.status = r.status; throw err; }
            return r.json();
        }).then(raw => ({ rows: parseList(raw), error: null }));
    }

    function list() {
        return fetchList(true).catch(() => ({ rows: [], error: 'net' }));
    }

    function submit(entry) {
        const e = pack(entry && entry.nick, entry && entry.score, entry && entry.time_ms);
        rememberNick(e.nick);
        return requestRetry('POST', e).then(r => {
            if (r.status === 201 || r.ok) return fetchList(true).then(res => Object.assign({ posted: e }, res));
            const err = new Error('http'); err.status = r.status; throw err;
        }).catch((err) => list().then(res => Object.assign({}, res, {
            posted: e, error: (err && err.status === 400) ? 'save' : 'net',
        })));
    }

    /** ogień w powietrze na starcie: GET healthUrl budzi API, nie blokuje ładowania, błędy tylko console.debug */
    function warmup() {
        const url = (cfg().healthUrl || '').trim();
        if (!url) return;
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), timeoutMs('GET'));
        const dbg = (m) => { if (typeof console !== 'undefined' && console.debug) console.debug('leaderboard health', m); };
        fetch(url, { method: 'GET', headers: { Accept: 'application/json' }, signal: ctrl.signal })
            .then(r => { dbg(r.status); })
            .catch(err => { dbg(err && (err.name || err.message)); })
            .finally(() => clearTimeout(t));
    }

    warmup();                       // od razu po załadowaniu skryptu (przed Boot / Phaser.Game)

    return {
        get MAX() { return MAX(); },
        get NICK_MAX() { return NICK_MAX(); },
        sanitize, lastNick, rememberNick, fmt, fmtMs, clampScore, clampTime, pack, sort, parseList, highlightIndex, scoresUrl, list, submit, warmup,
    };
})();
