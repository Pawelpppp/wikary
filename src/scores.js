'use strict';
/* HIGH SCORES: wspólna tablica, 20 miejsc w dwóch kolumnach; CZEKAJ... / błąd sieci, bez zawieszania gry. */
class ScoresScene extends Phaser.Scene {
    constructor() { super('Scores'); }
    create(data) {
        const W = CFG.W;
        // reset stanu przy restarcie sceny
        this.leaving = false; this.highlight = -1; this.hlTexts = []; this.rows = []; this.entry = (data && data.submit) || null;
        this.note = null; this.wait = null;
        bindGlobalKeys(this);
        this.add.image(0, 0, 'title_bg_church').setOrigin(0).setTint(0x8a7a8a);
        this.add.rectangle(W / 2, 168, 552, 252, 0x0c0610, 0.8).setStrokeStyle(2, 0xd8a640);
        goldText(this, W / 2, 24, 'HIGH SCORES', 24);
        cornerButtons(this);
        this.headL = txt(this, 22, 54, '', 8, '#d8a640', { ox: 0, oy: 0 });
        this.headR = txt(this, 288, 54, '', 8, '#d8a640', { ox: 0, oy: 0 });
        this.lineTexts = [];
        this.wait = txt(this, W / 2, 150, this.entry ? 'Zapisywanie…' : 'CZEKAJ...', 8, '#ffffff');
        this.note = txt(this, W / 2, 284, '', 8, '#ff8080');
        txt(this, W / 2, 300, IS_TOUCH ? 'DOTKNIJ, ABY WRÓCIĆ' : 'ENTER / ESC = POWRÓT', 8, '#c8b890');

        const back = () => {
            if (this.leaving) return; this.leaving = true;   // można wyjść w trakcie zapisu / czekania
            WikaryAudio.sfx('click'); this.scene.start('Title');
        };
        this.input.keyboard.on('keydown-ENTER', onKey(back));
        this.input.keyboard.on('keydown-ESC', onKey(back));
        this.input.keyboard.on('keydown-SPACE', onKey(back));
        this.input.on('pointerdown', back);
        WikaryAudio.play('title');

        const done = (res) => { if (!this.sys.isActive() || this.leaving) return; this.showList(res || { rows: [], error: 'net' }); };
        if (this.entry) Leaderboard.submit(this.entry).then(done).catch(() => done({ rows: [], error: 'net' }));
        else Leaderboard.list().then(done).catch(() => done({ rows: [], error: 'net' }));
    }
    showList(res) {
        const W = CFG.W, rows = (res && res.rows) || [], err = res && res.error;
        this.rows = rows;
        this.highlight = Leaderboard.highlightIndex(rows, this.entry);
        if (this.wait) { this.wait.destroy(); this.wait = null; }
        this.hlTexts = [];
        this.lineTexts.forEach(t => t.destroy()); this.lineTexts = [];
        const head = ' # ' + 'NICK'.padEnd(12, ' ') + 'PKT'.padStart(6, ' ') + '  ' + 'CZAS';
        this.headL.setText(head); this.headR.setText(head);
        if (!rows.length && !err) this.lineTexts.push(txt(this, W / 2, 150, 'BRAK WYNIKÓW - ZAGRAJ PIERWSZY!', 8, '#ffffff'));
        rows.forEach((e, i) => {
            const col = i < 10 ? 0 : 1, r = i % 10;
            const line = String(i + 1).padStart(2, ' ') + ' ' + e.nick.padEnd(12, ' ') + String(e.score).padStart(6, ' ') + '  ' + Leaderboard.fmtMs(e.time_ms);
            const color = i === this.highlight ? '#ffe070' : (i < 3 ? '#fff2c0' : '#d8d0c0');
            const t = txt(this, 22 + col * 266, 72 + r * 22, line, 8, color, { ox: 0, oy: 0 });
            this.lineTexts.push(t);
            if (i === this.highlight) this.hlTexts.push(t);
        });
        const msg = err === 'save' ? CFG.leaderboard.errorSave : err === 'net' ? CFG.leaderboard.errorNet : '';
        this.note.setText(msg).setColor(err ? '#ff8080' : '#a89878');
    }
    update(time) {
        const a = (Math.floor(time / 250) % 2) ? 1 : 0.45;
        this.hlTexts.forEach(t => t.setAlpha(a));
    }
}
