// node tests/run.js  - parser + engine smoke tests (no dependencies)
const assert = require('assert');
const fs = require('fs');
const P = require('../js/parse.js');
const { Game } = require('../js/game.js');

const md = fs.readFileSync(__dirname + '/../samples/sample-questions.md', 'utf8');
const qs = P.parseMD(md);
assert.ok(qs.length >= 10, 'md parse');
assert.ok(qs.some(q => q.type === 'sa') && qs.some(q => q.type === 'mc'));
assert.strictEqual(qs[0].options[qs[0].correct], 'Puff up with water');
assert.deepStrictEqual(P.parseJSON(P.toJSON(qs)).map(q => q.q), qs.map(q => q.q), 'json roundtrip');
assert.deepStrictEqual(P.parseCSV(P.toCSV(qs)).map(q => q.q), qs.map(q => q.q), 'csv roundtrip');
assert.deepStrictEqual(P.parseMD(P.toMD(qs)), qs, 'md roundtrip');
assert.strictEqual(P.parseAny('question,answer,wrong1\n"Hi, there?",yes,no\n')[0].type, 'mc');
assert.ok(P.matchesAnswer('mitocondria', ['mitochondria']));
assert.ok(!P.matchesAnswer('venus', ['mars']));
console.log('parse ok', qs.length);

// engine: 3 bots + 1 scripted human, fast-forward
const g = new Game({ questions: qs, rounds: 6, time: 10, miniEvery: 3, revealSec: 3, timeScale: 60, bots: [{ skill: 1 }, { skill: 3 }, { skill: 5 }] }, s => {
  last = s;
  if (s.phase === 'question' && s.key !== seen) {
    seen = s.key;
    setTimeout(() => g.handle('me', s.q.type === 'mc' ? { t: 'ans', choice: 0 } : { t: 'ans', text: 'x' }), 5);
  }
  if (s.phase === 'mini' && s.key !== seenM) { seenM = s.key; g.handle('me', { t: 'taps', n: 30 }); }
});
let last, seen, seenM;
g.hostId = 'me';
g.addHuman('me', 'Me', '🐡');
g.start();
const t = setInterval(() => {
  if (last && last.phase === 'final') {
    clearInterval(t); g.stop();
    assert.strictEqual(last.players.length, 4);
    assert.ok(last.players.every(p => p.score >= 0));
    const sk5 = last.players.find(p => p.skill === 5), sk1 = last.players.find(p => p.skill === 1);
    console.log('final', last.players.map(p => `${p.name}:${p.score}`).join(' '), '| genius', sk5.score, 'sleepy', sk1.score);
    console.log('engine ok'); process.exit(0);
  }
}, 50);
setTimeout(() => { console.error('TIMEOUT phase=' + (last && last.phase)); process.exit(1); }, 20000);
