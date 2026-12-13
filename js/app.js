(function () {
  'use strict';
  const P = window.PPParse, G = window.PPGame, N = window.PPNet;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  };
  const app = $('#app');
  const EMOJIS = ['🐡', '🐠', '🐟', '🦈', '🐙', '🦑', '🐬', '🐳', '🦀', '🐢'];
  const SYMS = ['▲', '●', '■', '◆', '★', '✚'];
  const MAXHUMANS = 8;

  /* ---------------- persisted data ---------------- */
  let bank = store.get('pp_questions', null);
  if (!bank) bank = P.parseMD(window.PP_SAMPLE_MD || '');
  const cfg = Object.assign({
    name: '', emoji: '🐡', rounds: 10, time: 20, miniEvery: 4, bots: [{ skill: 3 }, { skill: 2 }], fillTo: 0,
    fs: 1.2, font: 'lexend', contrast: false, calm: false, read: false, sound: true
  }, store.get('pp_cfg', {}));
  const saveBank = () => store.set('pp_questions', bank);
  const saveCfg = () => store.set('pp_cfg', cfg);
  let clientId = (() => { try { let c = sessionStorage.getItem('pp_cid'); if (!c) { c = Math.random().toString(36).slice(2, 10); sessionStorage.setItem('pp_cid', c); } return c; } catch (e) { return Math.random().toString(36).slice(2, 10); } })();

  /* ---------------- runtime state ---------------- */
  const S = { view: 'home', role: null, game: null, net: null, myId: 'me', st: null, lobby: [], code: null, info: null, connToPid: {}, joinMsg: '', stageKey: null, myAns: null, deadline: 0, timerIv: null, taps: 0, miniSent: false, rejoinCode: '' };

  /* ---------------- helpers ---------------- */
  function applyPrefs() {
    const h = document.documentElement;
    h.style.setProperty('--fs', cfg.fs); h.dataset.font = cfg.font; h.dataset.contrast = cfg.contrast ? 'on' : 'off'; h.dataset.calm = cfg.calm ? 'on' : 'off';
  }
  function toast(msg, ms) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), ms || 3200);
  }
  let actx;
  function beep(kind) {
    if (!cfg.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const seq = { good: [[660, .1], [880, .15]], bad: [[220, .2]], tick: [[600, .04]], win: [[523, .12], [659, .12], [784, .25]], pop: [[400, .05], [700, .08]] }[kind] || [];
      let t = actx.currentTime;
      seq.forEach(([f, d]) => { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = f; o.type = 'triangle'; g.gain.setValueAtTime(.15, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + d); t += d; });
    } catch (e) { }
  }
  function speak(text) {
    if (!('speechSynthesis' in window)) return toast('Read-aloud is not supported in this browser');
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = .95; speechSynthesis.speak(u); } catch (e) { }
  }
  function confetti() {
    if (cfg.calm) return;
    for (let i = 0; i < 28; i++) {
      const c = document.createElement('div'); c.className = 'confetti'; c.textContent = ['🦐', '🐡', '🎉', '✨', '🫧'][i % 5];
      c.style.left = Math.random() * 100 + 'vw'; c.style.animationDelay = Math.random() * 1.2 + 's'; c.style.fontSize = (1.2 + Math.random() * 1.6) + 'rem';
      document.body.appendChild(c); setTimeout(() => c.remove(), 5000);
    }
  }
  function download(name, text, type) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain' }));
    a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const myName = () => (cfg.name || '').trim() || 'Puffer';
  function setView(v) { S.view = v; render(); try { app.focus({ preventScroll: true }); } catch (e) { } window.scrollTo(0, 0); }
  function inGame() { return !!S.st && S.st.phase !== 'final' && (S.role === 'solo' || S.role === 'host' || S.role === 'client') && S.view === 'game'; }

  /* ---------------- views ---------------- */
  function render() {
    clearInterval(S.timerIv);
    if (S.view !== 'game') S.stageKey = null;
    ({ home: vHome, setup: vSetup, join: vJoin, lobby: vLobby, game: vGame, editor: vEditor }[S.view] || vHome)();
  }

  function nameBlock() {
    return `<div class="field"><label for="nm">Your name</label><input type="text" id="nm" maxlength="14" autocomplete="nickname" value="${esc(cfg.name)}" placeholder="Puffer"></div>
    <div class="field"><label id="avl">Your fish</label><div class="emojis" role="group" aria-labelledby="avl">${EMOJIS.map(e => `<button type="button" data-e="${e}" aria-pressed="${e === cfg.emoji}" aria-label="Avatar ${e}">${e}</button>`).join('')}</div></div>`;
  }
  function bindName() {
    const nm = $('#nm'); if (nm) nm.oninput = () => { cfg.name = nm.value; saveCfg(); };
    $$('.emojis button').forEach(b => b.onclick = () => { cfg.emoji = b.dataset.e; saveCfg(); $$('.emojis button').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  }

  function vHome() {
    const n = bank.filter(P.valid).length;
    app.innerHTML = `
    <section class="hero"><span class="fish" aria-hidden="true">🐡</span><h1>Krillion Puffer Party</h1>
      <p>Munch krill, puff up your streak and out-quiz the bots. Play with <b>your own questions</b>.</p></section>
    <nav class="menu" aria-label="Main menu">
      <button class="btn primary" id="bSolo"><span class="big-ico" aria-hidden="true">🎮</span> Play solo vs bots</button>
      <button class="btn yellow" id="bHost"><span class="big-ico" aria-hidden="true">🏠</span> Host a party (friends join)</button>
      <button class="btn" id="bJoin"><span class="big-ico" aria-hidden="true">📱</span> Join a party with a code</button>
      <button class="btn" id="bEdit"><span class="big-ico" aria-hidden="true">📝</span> My questions (${n})</button>
    </nav>
    <div class="card" style="margin-top:1rem">${nameBlock()}</div>`;
    bindName();
    $('#bSolo').onclick = () => { S.role = 'solo'; setView('setup'); };
    $('#bHost').onclick = startHosting;
    $('#bJoin').onclick = () => setView('join');
    $('#bEdit').onclick = () => { S.edit = null; setView('editor'); };
  }

  /* ----- setup (solo + host lobby) ----- */
  function skillSelect(i, val) {
    return `<select data-bot="${i}" aria-label="Bot ${i + 1} skill">${G.SKILLS.map(s => `<option value="${s.id}" ${s.id === val ? 'selected' : ''}>${s.icon} ${s.name} (${Math.round(s.p * 100)}%)</option>`).join('')}</select>`;
  }
  function setupPanel() {
    const n = bank.filter(P.valid).length;
    const opt = (arr, cur, lab) => arr.map(v => `<button type="button" aria-pressed="${v === cur}" data-v="${v}">${lab ? lab(v) : v}</button>`).join('');
    return `<div class="card"><h2>Game settings</h2>
      <p class="muted">${n} question${n === 1 ? '' : 's'} loaded. <a href="#" id="toEdit" style="color:inherit;font-weight:700">Edit questions</a></p>
      <div class="field"><label>Questions per game</label><div class="seg" data-k="rounds">${opt([5, 10, 15, 20, 999], cfg.rounds, v => v === 999 ? 'All' : v)}</div></div>
      <div class="field"><label>Seconds per question</label><div class="seg" data-k="time">${opt([10, 20, 30, 60, 0], cfg.time, v => v === 0 ? 'No timer' : v)}</div></div>
      <div class="field"><label>🦐 Krill Rush mini-game</label><div class="seg" data-k="miniEvery">${opt([0, 3, 4, 5], cfg.miniEvery, v => v === 0 ? 'Off' : 'every ' + v)}</div></div>
      <div class="field"><label>🤖 Bots (${cfg.bots.length})</label>
        ${cfg.bots.map((b, i) => `<div class="botrow"><span aria-hidden="true">🐠</span>${skillSelect(i, b.skill)}<button class="btn small danger" data-rm="${i}" aria-label="Remove bot ${i + 1}">✕</button></div>`).join('') || '<p class="muted">No bots: just you (and friends).</p>'}
        <button class="btn small" id="addBot" ${cfg.bots.length >= 5 ? 'disabled' : ''}>＋ Add bot</button></div>
      ${S.role === 'host' ? `<div class="field"><label>Fill empty seats with bots up to</label><div class="seg" data-k="fillTo">${opt([0, 3, 4, 5, 6], cfg.fillTo, v => v === 0 ? 'Off' : v + ' players')}</div></div>` : ''}
    </div>`;
  }
  function bindSetup() {
    $$('.seg[data-k]').forEach(seg => $$('button', seg).forEach(b => b.onclick = () => { cfg[seg.dataset.k] = Number(b.dataset.v); saveCfg(); render(); }));
    $$('select[data-bot]').forEach(s => s.onchange = () => { cfg.bots[+s.dataset.bot].skill = +s.value; saveCfg(); });
    $$('[data-rm]').forEach(b => b.onclick = () => { cfg.bots.splice(+b.dataset.rm, 1); saveCfg(); render(); });
    const ab = $('#addBot'); if (ab) ab.onclick = () => { cfg.bots.push({ skill: (cfg.bots[cfg.bots.length - 1] || { skill: 3 }).skill }); saveCfg(); render(); };
    const te = $('#toEdit'); if (te) te.onclick = (e) => { e.preventDefault(); S.edit = null; setView('editor'); };
  }
  function vSetup() {
    app.innerHTML = `<h2 style="margin-top:.4rem">🎮 Solo game</h2>${setupPanel()}
      <button class="btn primary block" id="go" style="min-height:72px;font-size:1.3rem">▶ Start!</button>
      <button class="btn ghost block" id="back" style="margin-top:.8rem">← Back</button>`;
    bindSetup();
    $('#go').onclick = () => startGame();
    $('#back').onclick = () => { S.role = null; setView('home'); };
  }

  /* ----- host lobby ----- */
  function startHosting() {
    if (!window.Peer) return toast('Multiplayer library did not load (are you offline?)', 5000);
    S.role = 'host'; S.code = null; S.lobby = [{ id: 'me', name: myName(), emoji: cfg.emoji }]; S.connToPid = {};
    setView('lobby');
    S.net = N.host({
      onOpen(code) { S.code = code; if (S.view === 'lobby') render(); },
      onJoin() { },
      onMsg: hostMsg,
      onLeave(connId) {
        const pid = S.connToPid[connId]; if (!pid) return;
        delete S.connToPid[connId];
        if (S.game) S.game.setConnected(pid, false);
        else { S.lobby = S.lobby.filter(p => p.id !== pid); sendLobby(); if (S.view === 'lobby') render(); }
      },
      onError(e) { toast('Network problem: ' + (e.type || e.message || e), 6000); }
    });
  }
  function botCount(humans) { return Math.min(5, cfg.fillTo > 0 ? Math.max(cfg.bots.length, cfg.fillTo - humans) : cfg.bots.length); }
  function lobbyInfo() { return { questions: bank.filter(P.valid).length, rounds: cfg.rounds, time: cfg.time, bots: botCount(S.lobby.length) }; }
  function sendLobby() { if (S.net && !S.game) S.net.broadcast({ t: 'lobby', players: S.lobby, code: S.code, info: lobbyInfo() }); }
  function hostMsg(connId, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') {
      const pid = 'c_' + String(m.cid || connId).replace(/[^a-z0-9]/gi, '').slice(0, 12);
      const name = String(m.name || 'Guest').slice(0, 14), emoji = EMOJIS.includes(m.emoji) ? m.emoji : '🐠';
      if (S.game) { // rejoin only
        const p = S.game.byId(pid);
        if (!p) return S.net.sendTo(connId, { t: 'busy' });
        S.connToPid[connId] = pid; S.game.setConnected(pid, true);
        S.net.sendTo(connId, { t: 'welcome', id: pid }); S.net.sendTo(connId, { t: 'state', s: S.game.snapshot() });
        return;
      }
      if (!S.lobby.find(p => p.id === pid) && S.lobby.length >= MAXHUMANS) return S.net.sendTo(connId, { t: 'full' });
      S.connToPid[connId] = pid;
      const ex = S.lobby.find(p => p.id === pid);
      if (ex) { ex.name = name; ex.emoji = emoji; } else S.lobby.push({ id: pid, name, emoji });
      S.net.sendTo(connId, { t: 'welcome', id: pid });
      sendLobby(); if (S.view === 'lobby') { render(); beep('pop'); }
    } else if (S.game && S.connToPid[connId]) S.game.handle(S.connToPid[connId], m);
  }
  function vLobby() {
    const link = location.origin + location.pathname + '#join=' + (S.code || '');
    app.innerHTML = `<h2 style="margin-top:.4rem">🏠 Your party</h2>
      <div class="card center">
        ${S.code ? `<div class="muted">Friends open this site and enter the code:</div><div class="code" aria-label="Room code ${S.code.split('').join(' ')}">${S.code}</div>
        <button class="btn small" id="copyLink">📋 Copy invite link</button>
        <p class="muted" style="margin-bottom:0">Stay on this page: your browser runs the game. Friends only need a phone.</p>` : '<p>Opening room… 🫧</p>'}
      </div>
      <div class="card"><h2>Players (${S.lobby.length}/${MAXHUMANS})</h2><ul class="plist">${S.lobby.map(p => `<li><span class="em">${p.emoji}</span>${esc(p.name)}${p.id === 'me' ? ' <span class="muted">(host)</span>' : ''}</li>`).join('')}</ul></div>
      ${setupPanel()}
      <div class="card">${nameBlock()}</div>
      <button class="btn primary block" id="go" style="min-height:72px;font-size:1.3rem" ${S.code ? '' : 'disabled'}>▶ Start party!</button>
      <button class="btn ghost block" id="back" style="margin-top:.8rem">← Close room</button>`;
    bindSetup(); bindName();
    const nm = $('#nm'); const oldIn = nm.oninput; nm.oninput = () => { oldIn(); const me = S.lobby.find(p => p.id === 'me'); me.name = myName(); sendLobby(); };
    $$('.emojis button').forEach(b => { const o = b.onclick; b.onclick = () => { o(); S.lobby[0].emoji = cfg.emoji; sendLobby(); }; });
    const cl = $('#copyLink'); if (cl) cl.onclick = () => { (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => toast('Link copied'), () => toast(link, 8000)); };
    $('#go').onclick = () => startGame();
    $('#back').onclick = closeNet;
    sendLobby();
  }

  /* ----- join ----- */
  function vJoin() {
    app.innerHTML = `<h2 style="margin-top:.4rem">📱 Join a party</h2>
      <div class="card"><div class="field"><label for="code">Room code (4 letters)</label>
        <input type="text" id="code" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" inputmode="text" style="font-size:2rem;text-align:center;letter-spacing:.3em;font-weight:800" value="${esc(S.rejoinCode)}"></div>
        ${nameBlock()}
        <p class="muted" id="jmsg" role="status">${esc(S.joinMsg)}</p>
        <button class="btn primary block" id="go" style="min-height:68px;font-size:1.25rem">Join! 🐡</button></div>
      <button class="btn ghost block" id="back">← Back</button>`;
    bindName();
    $('#go').onclick = () => doJoin($('#code').value);
    $('#code').onkeydown = (e) => { if (e.key === 'Enter') doJoin(e.target.value); };
    $('#back').onclick = () => { S.joinMsg = ''; setView('home'); };
  }
  function doJoin(raw) {
    const code = N.clean(raw);
    if (code.length !== 4) { $('#jmsg').textContent = 'Type the 4-character code from the host.'; return; }
    if (!window.Peer) { $('#jmsg').textContent = 'Multiplayer library did not load (offline?).'; return; }
    $('#jmsg').textContent = 'Connecting… 🫧'; $('#go').disabled = true;
    S.role = 'client'; S.rejoinCode = code; S.st = null;
    if (S.net) S.net.close();
    let done = false;
    S.net = N.join(code, {
      onOpen() { S.net.send({ t: 'hello', name: myName(), emoji: cfg.emoji, cid: clientId }); },
      onMsg: clientMsg,
      onClose() { if (S.role === 'client' && S.net) { S.joinMsg = 'Lost connection to the host. Enter the code again to rejoin.'; dropNet(); setView('join'); } },
      onError(e) {
        if (done) return; done = true;
        S.joinMsg = (e.type === 'peer-unavailable' || e.type === 'timeout') ? 'No party found with that code. Check the code and that the host is waiting.' : 'Could not connect: ' + (e.type || e.message || e);
        dropNet(); setView('join');
      }
    });
  }
  function clientMsg(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'welcome') { S.myId = m.id; S.joinMsg = ''; }
    else if (m.t === 'lobby') { S.lobby = m.players; S.code = m.code; S.info = m.info; S.st = null; S.view !== 'clobby' && (S.view = 'lobby', S.stageKey = null); render(); }
    else if (m.t === 'state') { S.st = m.s; onState(); }
    else if (m.t === 'full') { S.joinMsg = 'That party is full.'; dropNet(); setView('join'); }
    else if (m.t === 'busy') { S.joinMsg = 'That game already started. Ask the host for the next round.'; dropNet(); setView('join'); }
    else if (m.t === 'closed') { toast('The host closed the party'); dropNet(); S.role = null; setView('home'); }
  }
  function vClientLobby() {
    app.innerHTML = `<h2 style="margin-top:.4rem">🫧 Waiting for the host…</h2>
      <div class="card center"><div class="muted">Room</div><div class="code">${esc(S.code || '')}</div>
      ${S.info ? `<p class="muted">${S.info.questions} questions · ${S.info.rounds > S.info.questions ? 'all' : S.info.rounds} rounds · ${S.info.time ? S.info.time + 's' : 'no timer'} · ${S.info.bots} bot(s)</p>` : ''}</div>
      <div class="card"><h2>Players</h2><ul class="plist">${S.lobby.map(p => `<li><span class="em">${p.emoji}</span>${esc(p.name)}${p.id === S.myId ? ' <span class="muted">(you)</span>' : ''}</li>`).join('')}</ul></div>
      <button class="btn ghost block" id="back">Leave</button>`;
    $('#back').onclick = closeNet;
  }

  function dropNet() { if (S.net) { try { S.net.close(); } catch (e) { } } S.net = null; }
  function closeNet() {
    if (S.role === 'host' && S.net) S.net.broadcast({ t: 'closed' });
    if (S.game) { S.game.stop(); S.game = null; }
    dropNet(); S.role = null; S.st = null; S.lobby = []; setView('home');
  }

  /* ---------------- starting + running a game ---------------- */
  function startGame() {
    const good = bank.filter(P.valid);
    if (!good.length) { toast('Add some questions first!'); S.edit = null; return setView('editor'); }
    const humans = S.role === 'host' ? S.lobby.slice() : [{ id: 'me', name: myName(), emoji: cfg.emoji }];
    const nb = S.role === 'host' ? botCount(humans.length) : Math.min(5, cfg.bots.length);
    const bots = [];
    for (let i = 0; i < nb; i++) bots.push({ skill: (cfg.bots[i] || cfg.bots[cfg.bots.length - 1] || { skill: 3 }).skill });
    if (!bots.length && humans.length < 2) { cfg.bots.push({ skill: 3 }); saveCfg(); bots.push({ skill: 3 }); toast('Added a bot so you are not alone 🐠'); }
    S.game = new G.Game({ questions: good, rounds: cfg.rounds, time: cfg.time, miniEvery: cfg.miniEvery, bots }, (s) => {
      S.st = s; if (S.net && S.role === 'host') S.net.broadcast({ t: 'state', s }); onState();
    });
    S.game.hostId = 'me'; S.myId = 'me';
    humans.forEach(h => S.game.addHuman(h.id, h.name, h.emoji));
    S.st = null; S.stageKey = null;
    S.game.start();
  }
  function send(m) { if (S.role === 'client') S.net && S.net.send(m); else if (S.game) S.game.handle('me', m); }

  function onState() {
    const s = S.st; if (!s) return;
    if (s.phase === 'final') { if (S.view !== 'final') { S.view = 'final'; vFinal(); confetti(); beep('win'); } else vFinal(); return; }
    if (S.view !== 'game') { S.view = 'game'; S.stageKey = null; }
    vGame();
  }

  /* ----- in-game view ----- */
  function me() { return S.st.players.find(p => p.id === S.myId) || {}; }
  function vGame() {
    const s = S.st; if (!s) { app.innerHTML = '<p class="center">Loading… 🫧</p>'; return; }
    if (!$('#game')) { app.innerHTML = '<div id="game"><div id="strip" aria-label="Players"></div><div id="stage"></div><div id="powers"></div></div>'; S.stageKey = null; }
    $('#strip').innerHTML = s.players.map(p => `<div class="chip ${p.id === S.myId ? 'me' : ''} ${p.streak >= 3 ? 'puffed' : ''}" title="${esc(p.name)}"><span class="e" aria-hidden="true">${p.emoji}</span><span class="n">${esc(p.name)}${p.connected ? '' : ' 📴'}</span><span class="s">${p.score}</span>${s.phase === 'question' ? `<span class="dot" aria-label="${p.answered ? 'answered' : 'thinking'}"> ${p.answered ? '✅' : '💭'}</span>` : ''}${p.streak >= 2 ? `<span class="dot"> 🔥${p.streak}</span>` : ''}</div>`).join('');
    if (S.stageKey !== s.key) { S.stageKey = s.key; S.myAns = null; S.taps = 0; S.miniSent = false; stageNew(s); } else stageUpdate(s);
    renderPowers(s);
  }
  function stageNew(s) {
    const st = $('#stage'); st.classList.remove('pop'); void st.offsetWidth; st.classList.add('pop');
    if (s.phase === 'question') {
      const q = s.q;
      st.innerHTML = `<div class="card"><div class="qhead"><span>Question ${s.round + 1} / ${s.total}</span><button class="btn small" id="spk" aria-label="Read question aloud">🔊 Read</button></div>
        <div class="timer ${s.limit ? '' : 'off'}" aria-hidden="true"><i id="tbar"></i></div>
        <h2 class="qtext" id="qtext">${esc(q.text)}</h2>
        ${q.type === 'mc'
          ? `<div class="opts" role="group" aria-labelledby="qtext">${q.options.map((o, i) => `<button class="opt o${i % 6}" data-i="${i}"><span class="sym" aria-hidden="true">${SYMS[i % 6]}</span><span>${esc(o)}</span></button>`).join('')}</div>`
          : `<form class="sa" id="saform"><label for="sa" class="muted" style="width:100%">Type your answer</label><input type="text" id="sa" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="120"><button class="btn primary" type="submit">Send ✔</button></form>`}
        <div class="waiting" id="wait" role="status"></div></div>`;
      $$('.opt', st).forEach(b => b.onclick = () => { if (S.myAns != null) return; S.myAns = +b.dataset.i; send({ t: 'ans', choice: S.myAns }); beep('tick'); stageUpdate(S.st); });
      const f = $('#saform'); if (f) { f.onsubmit = (e) => { e.preventDefault(); const v = $('#sa').value.trim(); if (!v || S.myAns != null) return; S.myAns = v; send({ t: 'ans', text: v }); beep('tick'); stageUpdate(S.st); }; setTimeout(() => { try { $('#sa').focus(); } catch (e) { } }, 50); }
      $('#spk').onclick = () => speak(qSpeech(q));
      if (cfg.read) speak(qSpeech(q));
      if (s.limit) {
        S.deadline = performance.now() + (s.limit - s.elapsed);
        const tick = () => { const left = Math.max(0, S.deadline - performance.now()); const b = $('#tbar'); if (b) b.style.transform = 'scaleX(' + (left / s.limit) + ')'; };
        tick(); S.timerIv = setInterval(tick, 100);
      }
    } else if (s.phase === 'reveal') {
      const r = s.reveal, my = r.results.find(x => x.id === S.myId) || {};
      const sorted = s.players.slice().sort((a, b) => b.score - a.score), max = Math.max(1, sorted[0].score);
      const cls = my.none ? 'skip' : my.ok ? 'ok' : 'no';
      const head = my.none ? '⏰ Too slow! Next time.' : my.ok ? `✅ Correct! +${my.gained}${my.raid > 0 ? ` (+${my.raid} 🦐 stolen)` : ''}` : `❌ Not quite${my.raid < 0 ? ` (${my.raid} 🦐 raided)` : ''}`;
      st.innerHTML = `<div class="card"><div class="banner ${cls}" role="status">${head}</div>
        <h2 class="qtext" style="font-size:1.15rem">${esc(s.q.text)}</h2>
        ${s.q.type === 'mc' ? `<div class="opts">${s.q.options.map((o, i) => `<div class="opt o${i % 6} ${i === r.correctIndex ? 'right' : 'dim'} ${(S.myAns === i && i !== r.correctIndex) ? 'wrong' : ''}" style="min-height:56px"><span class="sym" aria-hidden="true">${SYMS[i % 6]}</span><span>${esc(o)}</span><span class="tag">${i === r.correctIndex ? '✔' : (S.myAns === i ? '✖' : '')}</span></div>`).join('')}</div>`
          : `<p style="font-size:1.2rem"><b>Answer:</b> ${esc(r.correctText)}</p>${my.given && !my.ok ? `<p class="muted">You wrote: ${esc(my.given)}</p>` : ''}`}
        ${r.explain ? `<p><b>💡</b> ${esc(r.explain)}</p>` : ''}
        ${r.events.length ? `<ul class="events">${r.events.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
        <div class="board" aria-label="Scoreboard">${sorted.map((p, i) => { const d = p.score - p.prev; return `<div class="brow ${p.id === S.myId ? 'me' : ''}"><div class="bar" style="width:${Math.round(p.prev / max * 100)}%" data-w="${Math.round(p.score / max * 100)}"></div><span class="pos">${i + 1}</span><span class="em">${p.emoji}</span><span class="nm">${esc(p.name)}</span><span class="sc">${p.score}<span class="d ${d < 0 ? 'neg' : ''}">${d ? (d > 0 ? '+' : '') + d : ''}</span></span></div>`; }).join('')}</div>
        ${(S.role === 'solo' || S.role === 'host') ? '<button class="btn primary block" id="nextBtn">Next ▶</button>' : '<p class="waiting">Next question soon… 🫧</p>'}</div>`;
      setTimeout(() => $$('.bar', st).forEach(b => b.style.width = b.dataset.w + '%'), 60);
      const nb = $('#nextBtn'); if (nb) { nb.onclick = () => S.game.skip(); setTimeout(() => { try { nb.focus({ preventScroll: true }); } catch (e) { } }, 100); }
      if (!my.none) beep(my.ok ? 'good' : 'bad');
      if (cfg.read) speak((my.ok ? 'Correct. ' : 'The answer is ') + r.correctText + '. ' + (r.explain || ''));
    } else if (s.phase === 'mini') {
      st.innerHTML = `<div class="card center"><h2>🦐 KRILL RUSH!</h2><p>Tap the krill as fast as you can!</p>
        <div class="timer" aria-hidden="true"><i id="tbar"></i></div><div class="bigcount" id="tcount" aria-live="off">0</div>
        <button class="tapzone" id="tapz" aria-label="Tap to catch krill">🦐</button></div>`;
      const z = $('#tapz');
      const hit = (e) => { e.preventDefault(); if (S.miniSent) return; S.taps++; $('#tcount').textContent = S.taps; };
      z.addEventListener('pointerdown', hit);
      z.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') hit(e); });
      S.deadline = performance.now() + (s.mini.dur - s.mini.elapsed);
      const tick = () => {
        const left = Math.max(0, S.deadline - performance.now()); const b = $('#tbar'); if (b) b.style.transform = 'scaleX(' + (left / s.mini.dur) + ')';
        if (left <= 0) sendTaps();
      };
      tick(); S.timerIv = setInterval(tick, 80);
    } else if (s.phase === 'miniresult') {
      const r = s.mini.result, by = (id) => s.players.find(p => p.id === id) || {};
      st.innerHTML = `<div class="card"><h2>🦐 Krill Rush results</h2><div class="board">${r.ranked.map((x, i) => `<div class="brow ${x.id === S.myId ? 'me' : ''}"><span class="pos">${i + 1}</span><span class="em">${by(x.id).emoji}</span><span class="nm">${esc(by(x.id).name)}</span><span class="sc">${x.taps} 🦐<span class="d">${x.gained ? '+' + x.gained : ''}</span></span></div>`).join('')}</div>
        ${r.events.length ? `<ul class="events">${r.events.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
        ${(S.role === 'solo' || S.role === 'host') ? '<button class="btn primary block" id="nextBtn">Next ▶</button>' : '<p class="waiting">Next question soon… 🫧</p>'}</div>`;
      const nb = $('#nextBtn'); if (nb) nb.onclick = () => S.game.skip();
      if (r.ranked[0] && r.ranked[0].id === S.myId && r.ranked[0].taps > 0) beep('win');
    }
    stageUpdate(s);
  }
  function sendTaps() { if (S.miniSent) return; S.miniSent = true; clearInterval(S.timerIv); send({ t: 'taps', n: S.taps }); const z = $('#tapz'); if (z) z.disabled = true; }
  function qSpeech(q) { return q.text + '. ' + (q.type === 'mc' ? q.options.map((o, i) => 'Option ' + 'ABCDEF'[i] + ': ' + o).join('. ') : ''); }
  function stageUpdate(s) {
    if (s.phase === 'mini' && s.mini.collecting) sendTaps();
    if (s.phase !== 'question') return;
    const gone = (s.removed && s.removed[S.myId]) || [];
    $$('#stage .opt').forEach(b => {
      const i = +b.dataset.i; b.classList.toggle('gone', gone.includes(i));
      b.disabled = S.myAns != null || gone.includes(i); b.classList.toggle('picked', S.myAns === i);
    });
    const sa = $('#sa'); if (sa && S.myAns != null) { sa.disabled = true; $('#saform button').disabled = true; }
    const w = $('#wait'); if (w) {
      const left = s.players.filter(p => !p.answered && p.connected).length;
      w.textContent = S.myAns != null ? (left ? `Locked in! Waiting for ${left} other${left === 1 ? '' : 's'}… 🫧` : 'Everybody answered!') : '';
    }
  }
  function renderPowers(s) {
    const el = $('#powers'); const m = me();
    if (s.phase !== 'question' && s.phase !== 'reveal') { el.innerHTML = ''; return; }
    const active = s.phase === 'question' && S.myAns == null;
    const items = m.items || [], arm = m.armed || {};
    let h = '';
    if (items.length || arm.double || arm.raid) h += '<div class="pwr-title">Your power-ups</div>';
    Object.keys(arm).filter(k => arm[k] && s.phase === 'question').forEach(k => { h += `<span class="btn armed" style="cursor:default">${G.POWERS[k].icon} ${G.POWERS[k].name} ON</span>`; });
    items.forEach((k, i) => {
      if (k === 'shield') h += `<span class="btn" style="cursor:default" title="${G.POWERS[k].desc}">${G.POWERS[k].icon} ${G.POWERS[k].name} (auto)</span>`;
      else h += `<button class="btn yellow" data-use="${k}" title="${G.POWERS[k].desc}" ${(active && !(k === 'fifty' && s.q.type !== 'mc')) ? '' : 'disabled'}>${G.POWERS[k].icon} ${G.POWERS[k].name}</button>`;
    });
    el.innerHTML = h;
    $$('[data-use]', el).forEach(b => b.onclick = () => { send({ t: 'use', kind: b.dataset.use }); beep('pop'); });
  }

  function vFinal() {
    const s = S.st, sorted = s.players.slice().sort((a, b) => b.score - a.score);
    const pod = [sorted[1], sorted[0], sorted[2]].filter(Boolean);
    const cls = (p) => 'p' + (sorted.indexOf(p) + 1);
    const best = sorted.slice().sort((a, b) => b.best - a.best)[0];
    app.innerHTML = `<div class="card center"><h2>🏆 ${esc(sorted[0].name)} wins!</h2>
      <div class="podium">${pod.map(p => `<div class="pl ${cls(p)}"><span class="e">${p.emoji}</span><small>${esc(p.name)}</small>${p.score}</div>`).join('')}</div>
      <div class="board">${sorted.map((p, i) => `<div class="brow ${p.id === S.myId ? 'me' : ''}"><span class="pos">${i + 1}</span><span class="em">${p.emoji}</span><span class="nm">${esc(p.name)}</span><span class="sc">${p.score}<span class="d">${p.right}/${s.total} right · best 🔥${p.best}</span></span></div>`).join('')}</div>
      <p class="muted">Longest streak: ${best.emoji} ${esc(best.name)} (${best.best})</p></div>
      ${(S.role === 'client') ? '<p class="center">Waiting for the host to start another round… 🫧</p><button class="btn ghost block" id="leave">Leave</button>'
        : '<button class="btn primary block" id="again" style="min-height:68px">🔁 Play again</button><button class="btn ghost block" id="leave" style="margin-top:.7rem">Home</button>'}`;
    const ag = $('#again'); if (ag) ag.onclick = () => { if (S.game) { S.game.stop(); S.game = null; } S.st = null; S.stageKey = null; if (S.role === 'host') { setView('lobby'); sendLobby(); } else setView('setup'); };
    $('#leave').onclick = () => { if (S.game) { S.game.stop(); S.game = null; } closeNet(); };
  }

  /* ---------------- question editor ---------------- */
  function typeLabel(q) { return q.type === 'mc' ? 'Multiple choice' : 'Short answer'; }
  function vEditor() {
    const good = bank.filter(P.valid).length;
    app.innerHTML = `<h2 style="margin-top:.4rem">📝 My questions</h2>
      <div class="card"><p><b>${bank.length}</b> question${bank.length === 1 ? '' : 's'} saved in this browser${good !== bank.length ? ` (${bank.length - good} incomplete)` : ''}.</p>
        <div class="toolbar">
          <button class="btn primary" id="addQ">＋ New question</button>
          <button class="btn" id="expJ">⬇ JSON</button><button class="btn" id="expC">⬇ CSV</button><button class="btn" id="expM">⬇ Markdown</button>
        </div></div>
      <div class="card"><h3>Import</h3>
        <p class="muted">Paste text or choose a file (.json, .csv, .md, .txt).</p>
        <input type="file" id="file" accept=".json,.csv,.tsv,.md,.markdown,.txt,text/*,application/json" style="margin-bottom:.6rem;width:100%">
        <label for="paste" class="muted">…or paste here</label><textarea id="paste" placeholder="Q: What is 2+2?&#10;A) 3&#10;*B) 4&#10;C) 5"></textarea>
        <div class="toolbar" style="margin-top:.6rem"><button class="btn good" id="impAdd">Add to my questions</button><button class="btn danger" id="impRep">Replace all</button></div>
        <p id="impMsg" role="status" style="font-weight:700"></p>
        <details><summary>Which formats work?</summary>
<pre class="fmt">Markdown / text
Q: Which animal puffs up?
A) Cat
*B) Pufferfish        (* = correct)
C) Dog
Explain: optional note shown after the question

Q: Capital of France?
Answer: Paris | paris france   (short answer, | = alternatives)

CSV (first row optional)
question,answer,wrong1,wrong2,wrong3
"Which animal puffs up?",Pufferfish,Cat,Dog,Cow
"Capital of France?",Paris           (no wrongs = short answer)

JSON
[{"q":"2+2?","options":["3","4"],"correct":1},
 {"q":"Capital of France?","answers":["Paris"]}]</pre>
          <button class="btn small" id="sample">Load the sample questions</button></details></div>
      <div id="formHost"></div>
      <div class="card"><h3>Saved questions</h3>${bank.length ? bank.map((q, i) => `<div class="qitem"><div class="qt">${i + 1}. ${esc(q.q)}</div><div class="qa">${typeLabel(q)}: ${esc(q.type === 'mc' ? q.options[q.correct] : q.answers.join(' / '))}</div>
          <div class="acts"><button class="btn small" data-ed="${i}">Edit</button><button class="btn small danger" data-del="${i}">Delete</button></div></div>`).join('') : '<p class="muted">Nothing yet. Add a question or import a file.</p>'}
        ${bank.length ? '<button class="btn small danger" id="clearAll" style="margin-top:.6rem">Delete all questions</button>' : ''}</div>
      <button class="btn ghost block" id="back">← Back</button>`;
    $('#back').onclick = () => setView(S.role === 'solo' ? 'setup' : S.role === 'host' ? 'lobby' : 'home');
    $('#addQ').onclick = () => { S.edit = 'new'; formRender(); };
    $$('[data-ed]').forEach(b => b.onclick = () => { S.edit = +b.dataset.ed; formRender(); });
    $$('[data-del]').forEach(b => b.onclick = () => { bank.splice(+b.dataset.del, 1); saveBank(); render(); });
    const ca = $('#clearAll'); if (ca) ca.onclick = () => { if (confirm('Delete ALL ' + bank.length + ' questions? Export first if you want a backup.')) { bank = []; saveBank(); render(); } };
    $('#expJ').onclick = () => download('puffer-questions.json', P.toJSON(bank), 'application/json');
    $('#expC').onclick = () => download('puffer-questions.csv', P.toCSV(bank), 'text/csv');
    $('#expM').onclick = () => download('puffer-questions.md', P.toMD(bank), 'text/markdown');
    $('#sample').onclick = () => { $('#paste').value = window.PP_SAMPLE_MD; $('#impMsg').textContent = 'Sample pasted. Click “Add to my questions”.'; S.fname = 'sample.md'; };
    $('#file').onchange = (e) => {
      const f = e.target.files[0]; if (!f) return; S.fname = f.name;
      const r = new FileReader(); r.onload = () => { $('#paste').value = r.result; $('#impMsg').textContent = `Loaded ${f.name}. Click “Add to my questions”.`; }; r.readAsText(f);
    };
    const doImport = (replace) => {
      const txt = $('#paste').value; const msg = $('#impMsg');
      if (!txt.trim()) { msg.textContent = 'Paste something or choose a file first.'; return; }
      let qs; try { qs = P.parseAny(txt, S.fname); } catch (e) { msg.textContent = 'Could not read it: ' + e.message; return; }
      if (!qs.length) { msg.textContent = 'No questions found. Check the formats below.'; return; }
      if (replace && !confirm('Replace your ' + bank.length + ' questions with these ' + qs.length + '?')) return;
      bank = replace ? qs : bank.concat(qs); saveBank(); S.fname = ''; render(); toast(`${qs.length} question${qs.length === 1 ? '' : 's'} imported 🎉`);
    };
    $('#impAdd').onclick = () => doImport(false);
    $('#impRep').onclick = () => doImport(true);
    if (S.edit != null) formRender();
  }
  function formRender() {
    const host = $('#formHost'); if (!host) return;
    const isNew = S.edit === 'new';
    const q = isNew ? { q: '', type: 'mc', options: ['', '', '', ''], correct: 0, answers: [], explain: '' } : JSON.parse(JSON.stringify(bank[S.edit]));
    if (q.type === 'mc') while (q.options.length < 2) q.options.push('');
    let type = q.type;
    const draw = () => {
      host.innerHTML = `<div class="card" id="qform"><h3>${isNew ? 'New question' : 'Edit question ' + (S.edit + 1)}</h3>
        <div class="field"><label for="fq">Question</label><textarea id="fq">${esc(q.q)}</textarea></div>
        <div class="field"><label>Type</label><div class="seg"><button type="button" data-t="mc" aria-pressed="${type === 'mc'}">Multiple choice</button><button type="button" data-t="sa" aria-pressed="${type === 'sa'}">Short answer</button></div></div>
        ${type === 'mc' ? `<div class="field"><label>Options (tick the right one)</label>${q.options.map((o, i) => `<div class="opline"><input type="radio" name="cor" value="${i}" ${q.correct === i ? 'checked' : ''} aria-label="Option ${i + 1} is correct"><input type="text" class="fo" value="${esc(o)}" placeholder="Option ${i + 1}"></div>`).join('')}
          <button type="button" class="btn small" id="addOpt" ${q.options.length >= 6 ? 'disabled' : ''}>＋ option</button></div>`
          : `<div class="field"><label for="fa">Accepted answers (one per line)</label><textarea id="fa">${esc(q.answers.join('\n'))}</textarea><p class="muted">Small typos are forgiven.</p></div>`}
        <div class="field"><label for="fe">Explanation (optional)</label><input type="text" id="fe" value="${esc(q.explain)}"></div>
        <p id="fmsg" role="alert" style="font-weight:700;color:var(--bad)"></p>
        <div class="toolbar"><button class="btn primary" id="fsave">Save</button><button class="btn" id="fcancel">Cancel</button></div></div>`;
      const grab = () => { q.q = $('#fq').value; q.explain = $('#fe').value; if (type === 'mc') { q.options = $$('.fo', host).map(i => i.value); const c = $('input[name=cor]:checked', host); q.correct = c ? +c.value : 0; } else q.answers = $('#fa').value.split('\n'); };
      $$('[data-t]', host).forEach(b => b.onclick = () => { grab(); type = b.dataset.t; if (type === 'sa' && !q.answers.length) q.answers = q.options[q.correct] ? [q.options[q.correct]] : []; draw(); });
      const ao = $('#addOpt'); if (ao) ao.onclick = () => { grab(); q.options.push(''); draw(); };
      $('#fcancel').onclick = () => { S.edit = null; host.innerHTML = ''; };
      $('#fsave').onclick = () => {
        grab();
        const nq = type === 'mc'
          ? (() => { const idx = q.options.map((o, i) => [o.trim(), i]).filter(x => x[0]); const ci = idx.findIndex(x => x[1] === q.correct); return P.makeMC(q.q, idx.map(x => x[0]), ci, q.explain).options.length && { ...P.makeMC(q.q, idx.map(x => x[0]), Math.max(ci, 0), q.explain), _missing: ci < 0 }; })()
          : P.makeSA(q.q, q.answers, q.explain);
        const m = $('#fmsg');
        if (!nq || !nq.q) { m.textContent = 'Write the question text.'; return; }
        if (type === 'mc' && nq.options.length < 2) { m.textContent = 'A multiple choice question needs at least 2 options.'; return; }
        if (nq._missing) { m.textContent = 'Tick which option is the correct one (it must not be empty).'; return; }
        if (type === 'sa' && !nq.answers.length) { m.textContent = 'Add at least one accepted answer.'; return; }
        delete nq._missing;
        if (isNew) bank.push(nq); else bank[S.edit] = nq;
        saveBank(); S.edit = null; render(); toast('Saved ✔');
      };
      $('#fq').focus();
    };
    draw();
    host.scrollIntoView({ behavior: cfg.calm ? 'auto' : 'smooth', block: 'start' });
  }

  /* ---------------- chrome: header + settings dialog ---------------- */
  $('#homeBtn').onclick = () => {
    if (S.view === 'game' && !confirm('Leave this game?')) return;
    if (S.view === 'game' || S.view === 'final' || S.view === 'lobby' && S.role !== 'client' && S.net) { closeNet(); return; }
    if (S.role === 'client') { closeNet(); return; }
    S.role = null; setView('home');
  };
  const dlg = $('#settings');
  function syncDlg() {
    $$('#fsSeg button').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.fs) === cfg.fs));
    $('#fontSel').value = cfg.font; $('#contrastChk').checked = cfg.contrast; $('#calmChk').checked = cfg.calm; $('#readChk').checked = cfg.read; $('#soundChk').checked = cfg.sound;
  }
  $('#settingsBtn').onclick = () => { syncDlg(); dlg.showModal ? dlg.showModal() : dlg.setAttribute('open', ''); };
  $$('#fsSeg button').forEach(b => b.onclick = () => { cfg.fs = Number(b.dataset.fs); saveCfg(); applyPrefs(); syncDlg(); });
  $('#fontSel').onchange = (e) => { cfg.font = e.target.value; saveCfg(); applyPrefs(); };
  $('#contrastChk').onchange = (e) => { cfg.contrast = e.target.checked; saveCfg(); applyPrefs(); };
  $('#calmChk').onchange = (e) => { cfg.calm = e.target.checked; saveCfg(); applyPrefs(); };
  $('#readChk').onchange = (e) => { cfg.read = e.target.checked; saveCfg(); if (cfg.read) speak('Read aloud is on.'); };
  $('#soundChk').onchange = (e) => { cfg.sound = e.target.checked; saveCfg(); };

  // client lobby router (render() has no 'clobby' view; reuse lobby for clients)
  const _vLobby = vLobby;
  vLobby = function () { if (S.role === 'client') vClientLobby(); else _vLobby(); };

  /* ---------------- boot ---------------- */
  applyPrefs();
  window.addEventListener('beforeunload', (e) => { if (S.game && S.st && S.st.phase !== 'final' && S.role !== 'client') { e.preventDefault(); e.returnValue = ''; } });
  const m = location.hash.match(/join=([A-Za-z0-9]{4})/);
  if (m) { S.rejoinCode = m[1].toUpperCase(); S.view = 'join'; }
  render();
  window.PP_DEBUG = { S, cfg, get bank() { return bank; } };
})();
