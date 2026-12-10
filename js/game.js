/* Host-authoritative game engine. DOM-free (runs in browser + node). Solo play = host with no remote peers. */
(function (root) {
  'use strict';
  const P = (typeof require !== 'undefined' && typeof module !== 'undefined') ? require('./parse.js') : root.PPParse;

  const SKILLS = [
    { id: 1, name: 'Sleepy', icon: '😴', p: 0.35, spread: 9 },
    { id: 2, name: 'Casual', icon: '🙂', p: 0.55, spread: 7 },
    { id: 3, name: 'Sharp', icon: '😎', p: 0.75, spread: 5 },
    { id: 4, name: 'Pro', icon: '🤓', p: 0.90, spread: 4 },
    { id: 5, name: 'Genius', icon: '🧠', p: 0.98, spread: 3 }
  ];
  const POWERS = {
    fifty: { icon: '🫧', name: 'Bubble Pop', desc: 'Pops two wrong answers (multiple choice)' },
    double: { icon: '🐡', name: 'Puff Up ×2', desc: 'Doubles your points this question' },
    raid: { icon: '🦐', name: 'Krill Raid', desc: 'If right, steal 100 krill from the leader' },
    shield: { icon: '🛡️', name: 'Bubble Shield', desc: 'Blocks one Krill Raid (automatic)' }
  };
  const BOT_NAMES = ['Bubbles', 'Spike', 'Pufferella', 'Krillbert', 'Blowfin', 'Sir Squishy', 'Coral', 'Nibbles'];
  const BOT_EMOJI = ['🐠', '🐟', '🦈', '🐙', '🦑', '🐬'];
  const rnd = (n) => Math.floor(Math.random() * n);
  function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  class Game {
    /* cfg: {questions, rounds, time (s, 0 = no timer), miniEvery, bots:[{skill,name?}], revealSec, timeScale} */
    constructor(cfg, emit) {
      this.cfg = Object.assign({ rounds: 10, time: 20, miniEvery: 4, revealSec: 7, timeScale: 1, bots: [] }, cfg);
      this.emit = emit || (() => {});
      this.players = [];
      this.phase = 'idle';
      this.timers = new Set();
      this.round = -1;
      this.deck = [];
      this.stopped = false;
    }
    addHuman(id, name, emoji) {
      this.players.push(this.mk(id, name, emoji, false));
    }
    mk(id, name, emoji, bot, skill) {
      return { id, name, emoji, bot: !!bot, skill: skill || 0, score: 0, streak: 0, best: 0, right: 0, items: [], armed: { double: false, raid: false }, connected: true, prev: 0, miniWins: 0 };
    }
    setConnected(id, c) { const p = this.byId(id); if (p) { p.connected = c; if (this.phase === 'question') this.checkAllAnswered(); if (this.phase === 'mini') this.checkMiniDone(); this.pushState(); } }
    byId(id) { return this.players.find(p => p.id === id); }
    after(ms, fn) { const t = setTimeout(() => { this.timers.delete(t); if (!this.stopped) fn(); }, ms / this.cfg.timeScale); this.timers.add(t); return t; }
    stop() { this.stopped = true; this.timers.forEach(clearTimeout); this.timers.clear(); }

    start() {
      const names = shuffle(BOT_NAMES), emo = shuffle(BOT_EMOJI);
      this.cfg.bots.slice(0, 5).forEach((b, i) => {
        this.players.push(this.mk('b' + i, b.name || names[i], emo[i % emo.length], true, b.skill || 3));
      });
      const bank = shuffle(this.cfg.questions.filter(P.valid));
      this.deck = bank.slice(0, Math.max(1, Math.min(this.cfg.rounds, bank.length))).map(q => this.prep(q));
      this.round = -1;
      this.next();
    }
    prep(q) {
      if (q.type !== 'mc') return { q: q.q, type: 'sa', options: [], correct: -1, answers: q.answers, explain: q.explain };
      const idx = shuffle(q.options.map((_, i) => i));
      return { q: q.q, type: 'mc', options: idx.map(i => q.options[i]), correct: idx.indexOf(q.correct), answers: [], explain: q.explain };
    }

    /* ---------- flow ---------- */
    next() {
      this.timers.forEach(clearTimeout); this.timers.clear();
      const last = this.round;
      if (last >= 0 && this.cfg.miniEvery > 0 && (last + 1) % this.cfg.miniEvery === 0 && last + 1 < this.deck.length && !this._miniDone) {
        this._miniDone = true; return this.startMini();
      }
      this._miniDone = false;
      this.round++;
      if (this.round >= this.deck.length) return this.finish();
      this.startQuestion();
    }
    startQuestion() {
      const rq = this.deck[this.round];
      const limit = this.cfg.time > 0 ? this.cfg.time * 1000 : 0;
      this.cur = { rq, limit, t0: Date.now(), answers: {}, removed: {}, reveal: null };
      this.phase = 'question';
      this.players.forEach(p => { p.prev = p.score; p.armed = { double: false, raid: false }; });
      this.pushState();
      if (limit) this.after(limit, () => this.endQuestion());
      this.players.filter(p => p.bot).forEach(b => this.planBot(b));
    }
    planBot(b) {
      const sk = SKILLS[b.skill - 1] || SKILLS[2];
      // power-ups: bots use them sometimes
      ['double', 'raid'].forEach(k => { if (b.items.includes(k) && Math.random() < 0.6) this.after(300 + rnd(800), () => this.use(b.id, k)); });
      const rq = this.cur.rq, limit = this.cur.limit;
      let delay = (1.2 + rq.q.length * 0.022 + 0.8 + Math.pow(Math.random(), 1.4) * sk.spread) * 1000;
      if (limit && delay > limit * 0.95) delay = limit * (0.4 + Math.random() * 0.5);
      const right = Math.random() < sk.p;
      this.after(delay, () => {
        if (rq.type === 'mc') {
          let c = rq.correct;
          if (!right) { const w = rq.options.map((_, i) => i).filter(i => i !== rq.correct); c = w[rnd(w.length)]; }
          this.submit(b.id, { choice: c });
        } else this.submit(b.id, { text: right ? rq.answers[0] : '…' });
      });
    }
    use(id, kind) {
      if (this.phase !== 'question') return;
      const p = this.byId(id), c = this.cur;
      if (!p || c.answers[id] || !p.items.includes(kind) || kind === 'shield') return;
      if (kind === 'fifty') {
        if (c.rq.type !== 'mc' || c.removed[id]) return;
        const wrong = shuffle(c.rq.options.map((_, i) => i).filter(i => i !== c.rq.correct));
        c.removed[id] = wrong.slice(0, Math.max(1, Math.min(2, wrong.length - 1)));
      } else if (p.armed[kind]) return;
      else p.armed[kind] = true;
      p.items.splice(p.items.indexOf(kind), 1);
      this.pushState();
    }
    submit(id, a) {
      if (this.phase !== 'question') return;
      const p = this.byId(id), c = this.cur;
      if (!p || c.answers[id]) return;
      const rq = c.rq; let ok, given;
      if (rq.type === 'mc') {
        const ch = a.choice | 0; if (ch < 0 || ch >= rq.options.length) return;
        if ((c.removed[id] || []).includes(ch)) return;
        ok = ch === rq.correct; given = rq.options[ch];
      } else {
        given = String(a.text || '').slice(0, 120); if (!given.trim()) return;
        ok = P.matchesAnswer(given, rq.answers);
      }
      c.answers[id] = { ok, given, t: Date.now() - c.t0 };
      this.pushState();
      this.checkAllAnswered();
    }
    checkAllAnswered() {
      if (this.phase !== 'question') return;
      const need = this.players.filter(p => p.bot || p.connected);
      if (need.length && need.every(p => this.cur.answers[p.id])) this.after(700, () => this.endQuestion());
    }
    endQuestion() {
      if (this.phase !== 'question') return;
      const c = this.cur, rq = c.rq, events = [], results = [];
      // pass 1: points
      for (const p of this.players) {
        const a = c.answers[p.id];
        let gained = 0;
        if (a && a.ok) {
          p.streak++; p.right++; p.best = Math.max(p.best, p.streak);
          const speed = c.limit ? Math.round(100 * Math.max(0, 1 - a.t / c.limit)) : 0;
          const streakBonus = p.streak >= 2 ? Math.min(p.streak - 1, 5) * 20 : 0;
          gained = 100 + speed + streakBonus;
          if (p.armed.double) { gained *= 2; events.push(`${p.emoji} ${p.name} puffed up: ×2!`); }
        } else p.streak = 0;
        p.score += gained;
        results.push({ id: p.id, ok: !!(a && a.ok), none: !a, given: a ? a.given : '', gained, raid: 0 });
      }
      // pass 2: raids (leader before raids)
      for (const p of this.players) {
        const a = c.answers[p.id];
        if (!(a && a.ok && p.armed.raid)) continue;
        const targets = this.players.filter(o => o.id !== p.id).sort((x, y) => y.score - x.score);
        const t = targets[0]; if (!t) continue;
        if (t.items.includes('shield')) { t.items.splice(t.items.indexOf('shield'), 1); events.push(`🛡️ ${t.name} blocked ${p.name}'s Krill Raid!`); continue; }
        const take = Math.min(100, t.score); t.score -= take; p.score += take;
        results.find(r => r.id === p.id).raid += take;
        const tr = results.find(r => r.id === t.id); tr.raid -= take;
        events.push(`🦐 ${p.name} raided ${take} krill from ${t.name}!`);
      }
      // pass 3: power-up drops: every 3rd right answer in total
      for (const p of this.players) {
        const a = c.answers[p.id];
        if (a && a.ok && p.right % 3 === 0 && p.items.length < 3) {
          const pool = p.bot ? ['double', 'raid', 'shield'] : ['fifty', 'double', 'raid', 'shield'];
          const k = pool[rnd(pool.length)]; p.items.push(k);
          events.push(`${POWERS[k].icon} ${p.name} found ${POWERS[k].name}!`);
        }
        if (p.streak === 3) events.push(`🐡 ${p.name} is PUFFED UP! 3 in a row`);
      }
      c.reveal = { correctText: rq.type === 'mc' ? rq.options[rq.correct] : rq.answers.join('  /  '), correctIndex: rq.correct, explain: rq.explain, results, events };
      this.phase = 'reveal';
      this.pushState();
      this.after(this.cfg.revealSec * 1000, () => this.next());
    }
    skip() { if (this.phase === 'reveal' || this.phase === 'miniresult') this.next(); }

    /* ---------- mini game: Krill Rush ---------- */
    startMini() {
      this.phase = 'mini';
      this.mini = { t0: Date.now(), dur: 6000, taps: {}, collecting: false };
      this.players.forEach(p => { p.prev = p.score; });
      this.pushState();
      this.players.filter(p => p.bot).forEach(b => {
        const sk = SKILLS[b.skill - 1] || SKILLS[2];
        const n = Math.round((16 + sk.id * 6) * (0.75 + Math.random() * 0.5));
        this.after(this.mini.dur + 200 + rnd(500), () => this.tapsIn(b.id, n));
      });
      this.after(this.mini.dur, () => { if (this.phase === 'mini') { this.mini.collecting = true; this.pushState(); } });
      this.after(this.mini.dur + 2500, () => this.finishMini());
    }
    tapsIn(id, n) {
      if (this.phase !== 'mini') return;
      n = Math.max(0, Math.min(200, n | 0));
      if (this.mini.taps[id] == null) { this.mini.taps[id] = n; this.checkMiniDone(); }
    }
    checkMiniDone() {
      if (this.phase !== 'mini') return;
      const need = this.players.filter(p => p.bot || p.connected);
      if (need.every(p => this.mini.taps[p.id] != null) && Date.now() - this.mini.t0 >= this.mini.dur / this.cfg.timeScale) this.finishMini();
    }
    finishMini() {
      if (this.phase !== 'mini') return;
      const prizes = [200, 120, 60];
      const ranked = this.players.map(p => ({ id: p.id, taps: this.mini.taps[p.id] || 0 })).sort((a, b) => b.taps - a.taps);
      const events = [];
      ranked.forEach((r, i) => {
        r.gained = r.taps > 0 ? (prizes[i] || 0) : 0;
        const p = this.byId(r.id); p.score += r.gained;
      });
      const win = ranked[0] && ranked[0].taps > 0 ? this.byId(ranked[0].id) : null;
      if (win) {
        win.miniWins++;
        if (win.items.length < 3) { const k = win.bot ? 'double' : ['fifty', 'double', 'raid', 'shield'][rnd(4)]; win.items.push(k); events.push(`${POWERS[k].icon} ${win.name} won ${POWERS[k].name}!`); }
      }
      this.mini.result = { ranked, events };
      this.phase = 'miniresult';
      this.pushState();
      this.after(5000, () => this.next());
    }

    finish() {
      this.phase = 'final';
      this.pushState();
    }

    /* ---------- messages from humans ---------- */
    handle(id, m) {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'ans') this.submit(id, m);
      else if (m.t === 'use') this.use(id, m.kind);
      else if (m.t === 'taps') this.tapsIn(id, m.n);
      else if (m.t === 'skip' && id === this.hostId) this.skip();
    }

    /* ---------- state snapshot (identical for everybody) ---------- */
    pushState() { this.emit(this.snapshot()); }
    snapshot() {
      const ranked = this.players.slice().sort((a, b) => b.score - a.score);
      const c = this.cur;
      const s = {
        phase: this.phase, round: this.round, total: this.deck.length, key: this.phase + ':' + this.round + (this._miniDone ? 'm' : ''),
        players: this.players.map(p => ({
          id: p.id, name: p.name, emoji: p.emoji, bot: p.bot, skill: p.skill, score: p.score, prev: p.prev, streak: p.streak, best: p.best, right: p.right,
          items: p.items, armed: p.armed, connected: p.connected, rank: ranked.indexOf(p) + 1,
          answered: !!(c && this.phase === 'question' && c.answers[p.id])
        }))
      };
      if (this.phase === 'question' || this.phase === 'reveal') {
        s.q = { text: c.rq.q, type: c.rq.type, options: c.rq.options };
        s.limit = c.limit; s.elapsed = Date.now() - c.t0; s.removed = c.removed;
        if (this.phase === 'reveal') s.reveal = c.reveal;
        s.mini = undefined;
      }
      if (this.phase === 'mini' || this.phase === 'miniresult') {
        s.mini = { dur: this.mini.dur, elapsed: Date.now() - this.mini.t0, collecting: this.mini.collecting, result: this.mini.result };
      }
      if (this.phase === 'final') s.stats = { rounds: this.deck.length };
      return s;
    }
  }

  const api = { Game, SKILLS, POWERS, BOT_NAMES, shuffle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PPGame = api;
})(typeof window !== 'undefined' ? window : globalThis);
