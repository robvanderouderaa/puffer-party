/* Question parsing / export / answer matching. Works in browser (window.PPParse) and node (module.exports). */
(function (root) {
  'use strict';

  // Question shape: { q, type:'mc'|'sa', options:[...], correct:<index>, answers:[...], explain }
  function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

  function makeMC(q, options, correct, explain) {
    options = options.map(clean).filter(Boolean);
    return { q: clean(q), type: 'mc', options, correct: Math.max(0, Math.min(options.length - 1, correct | 0)), answers: [], explain: clean(explain) };
  }
  function makeSA(q, answers, explain) {
    if (typeof answers === 'string') answers = answers.split('|');
    answers = answers.map(clean).filter(Boolean);
    return { q: clean(q), type: 'sa', options: [], correct: 0, answers, explain: clean(explain) };
  }
  function valid(x) {
    if (!x || !x.q) return false;
    if (x.type === 'mc') return x.options.length >= 2 && x.correct >= 0 && x.correct < x.options.length;
    return x.answers.length >= 1;
  }

  /* ---------- JSON ---------- */
  function fromJSONItem(o) {
    if (!o || typeof o !== 'object') return null;
    const q = o.q || o.question || o.prompt || o.text;
    const explain = o.explain || o.explanation || o.note || '';
    let opts = o.options || o.choices;
    if (!opts && Array.isArray(o.wrong) && (o.correct != null || o.answer != null)) {
      const right = o.correct != null ? o.correct : o.answer;
      if (typeof right === 'string') opts = [right].concat(o.wrong);
    }
    if (Array.isArray(opts) && opts.length >= 2) {
      let ci = o.correct != null ? o.correct : (o.answer != null ? o.answer : o.correctIndex);
      if (Array.isArray(o.wrong) && typeof ci === 'string') ci = 0;
      if (typeof ci === 'string' && !/^\d+$/.test(ci.trim())) {
        const t = ci.trim().toLowerCase();
        const letter = t.length === 1 ? 'abcdefgh'.indexOf(t) : -1;
        const byText = opts.findIndex(x => clean(x).toLowerCase() === t);
        ci = byText >= 0 ? byText : letter;
      } else ci = Number(ci);
      if (!(ci >= 0)) ci = 0;
      return makeMC(q, opts, ci, explain);
    }
    let ans = o.answers || o.answer || o.correct || o.a;
    if (ans == null) return null;
    if (!Array.isArray(ans)) ans = [String(ans)];
    return makeSA(q, ans, explain);
  }
  function parseJSON(text) {
    const d = JSON.parse(text);
    const arr = Array.isArray(d) ? d : (d.questions || []);
    return arr.map(fromJSONItem).filter(valid);
  }

  /* ---------- CSV ---------- */
  function csvRows(text) {
    const first = text.split(/\r?\n/, 1)[0];
    const delim = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cell = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQ) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
        else cell += c;
      } else if (c === '"') inQ = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = ''; rows.push(row); row = [];
      } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(x => clean(x)));
  }
  // columns: question, answer, wrong1.. (wrong empty => short answer), optional last "explain" column via header
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    let rows = csvRows(text);
    let explainCol = -1;
    if (rows.length && /^(question|q|vraag)$/i.test(clean(rows[0][0]))) {
      explainCol = rows[0].findIndex(h => /^(explain|explanation|uitleg)$/i.test(clean(h)));
      rows = rows.slice(1);
    }
    const out = [];
    for (const r of rows) {
      const q = r[0], ans = clean(r[1]);
      const explain = explainCol >= 0 ? r[explainCol] : '';
      const wrongs = r.slice(2).filter((_, i) => (i + 2) !== explainCol).map(clean).filter(Boolean);
      if (!ans) continue;
      out.push(wrongs.length >= 1 ? makeMC(q, [ans].concat(wrongs), 0, explain) : makeSA(q, ans, explain));
    }
    return out.filter(valid);
  }

  /* ---------- Markdown-ish ---------- */
  //  Q: question          Q: question
  //  A) one               Answer: foo | alt foo      (short answer)
  //  *B) two  <- correct  Explain: optional
  function parseMD(text) {
    const lines = text.replace(/^﻿/, '').split(/\r?\n/);
    const out = []; let cur = null;
    const flush = () => {
      if (!cur) return;
      let x = null;
      if (cur.options.length >= 2) x = makeMC(cur.q, cur.options, Math.max(0, cur.correct), cur.explain);
      else if (cur.answers.length) x = makeSA(cur.q, cur.answers, cur.explain);
      if (x && valid(x)) out.push(x);
      cur = null;
    };
    for (let raw of lines) {
      const line = raw.trim();
      let m;
      if ((m = line.match(/^(?:#+\s*)?(?:Q|Question|Vraag)\s*\d*\s*[:.]\s*(.*)$/i))) { flush(); cur = { q: m[1], options: [], correct: -1, answers: [], explain: '' }; continue; }
      if (!cur) continue;
      if ((m = line.match(/^(\*|\[x\]|✓)?\s*([A-Ha-h])\s*(\*)?[).]\s+(.*)$/))) {
        if (m[1] || m[3]) cur.correct = cur.options.length;
        cur.options.push(m[4]); continue;
      }
      if ((m = line.match(/^(?:Answer|Antwoord|Ans|A)\s*:\s*(.*)$/i))) { cur.answers = m[1].split('|'); continue; }
      if ((m = line.match(/^(?:Explain|Explanation|Uitleg|Note)\s*:\s*(.*)$/i))) { cur.explain = m[1]; continue; }
      if (line && !cur.options.length && !cur.answers.length) cur.q += ' ' + line; // multi-line question
    }
    flush();
    return out;
  }

  function parseAny(text, filename) {
    const t = String(text).trim();
    const f = (filename || '').toLowerCase();
    if (/\.json$/.test(f) || /^[\[{]/.test(t)) { try { return parseJSON(t); } catch (e) { if (/\.json$/.test(f)) throw e; } }
    if (/\.(md|markdown|txt)$/.test(f) || /^\s*(#+\s*)?(Q|Question|Vraag)\s*\d*\s*[:.]/im.test(t)) {
      const r = parseMD(t); if (r.length || /\.(md|markdown|txt)$/.test(f)) return r;
    }
    return parseCSV(t);
  }

  /* ---------- export ---------- */
  function toJSON(qs) {
    return JSON.stringify(qs.map(x => x.type === 'mc'
      ? { q: x.q, type: 'mc', options: x.options, correct: x.correct, explain: x.explain || undefined }
      : { q: x.q, type: 'sa', answers: x.answers, explain: x.explain || undefined }), null, 2);
  }
  function csvCell(s) { s = String(s == null ? '' : s); return /[",;\n\t]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function toCSV(qs) {
    const lines = ['question,answer,wrong1,wrong2,wrong3,wrong4,explain'];
    for (const x of qs) {
      let cells;
      if (x.type === 'mc') {
        const wrong = x.options.filter((_, i) => i !== x.correct).slice(0, 4);
        while (wrong.length < 4) wrong.push('');
        cells = [x.q, x.options[x.correct]].concat(wrong, [x.explain]);
      } else cells = [x.q, x.answers.join('|'), '', '', '', '', x.explain];
      lines.push(cells.map(csvCell).join(','));
    }
    return lines.join('\n') + '\n';
  }
  function toMD(qs) {
    return qs.map(x => {
      let s = 'Q: ' + x.q + '\n';
      if (x.type === 'mc') s += x.options.map((o, i) => (i === x.correct ? '*' : '') + 'ABCDEFGH'[i] + ') ' + o).join('\n') + '\n';
      else s += 'Answer: ' + x.answers.join(' | ') + '\n';
      if (x.explain) s += 'Explain: ' + x.explain + '\n';
      return s;
    }).join('\n');
  }

  /* ---------- short answer matching ---------- */
  function norm(s) {
    return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/&/g, ' and ').replace(/[^a-z0-9À-￿ ]+/g, ' ').replace(/^(the|a|an|de|het|een)\s+/, '').replace(/\s+/g, ' ').trim();
  }
  function lev(a, b) {
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  function matchesAnswer(given, answers) {
    const g = norm(given); if (!g) return false;
    for (const a of answers) {
      const n = norm(a);
      if (!n) continue;
      if (g === n) return true;
      const tol = n.length >= 9 ? 2 : n.length >= 5 ? 1 : 0; // forgiving typos (dyslexia friendly)
      if (tol && lev(g, n) <= tol) return true;
    }
    return false;
  }

  const api = { parseJSON, parseCSV, parseMD, parseAny, toJSON, toCSV, toMD, matchesAnswer, makeMC, makeSA, valid, norm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PPParse = api;
})(typeof window !== 'undefined' ? window : globalThis);
