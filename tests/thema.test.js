/* Kleuren en tekeningen per ronde: leesbaar, volledig, en bij de juiste ronde. */
const {test} = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
global.window = {}; require('../js/thema.js');
const css = fs.readFileSync(path.join(__dirname, '../css/quiz.css'), 'utf8');
const vars = sel => { const i = css.indexOf(sel + '{'); assert.ok(i >= 0, sel); return Object.fromEntries([...css.slice(i, css.indexOf('}', i)).matchAll(/--([a-z]+):(#[0-9A-Fa-f]{3,6})/g)].map(m => [m[1], m[2].length === 4 ? '#' + [...m[2].slice(1)].map(c => c + c).join('') : m[2]])); };
const lum = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const base = {...vars(':root'), gold: '#FFC531'};

test('elk thema heeft een kleur, een tekening en leesbare tekst', () => {
  assert.equal(window.kqThemes.length, 9);
  for (const t of ['', ...window.kqThemes]) {
    const v = t ? {...base, ...vars(`[data-theme=${t}]`)} : base;
    if (t) { assert.ok(vars(`[data-theme=${t}]`).bg, t); assert.match(window.kqScene(t), /^<svg class="scene"/); assert.doesNotMatch(window.kqScene(t), /NaN|undefined/); }
    for (const [a, b, min] of [['ink', 'bg', 7], ['soft', 'bg', 4.5], ['gold', 'bg', 4.5]]) assert.ok(contrast(v[a], v[b]) >= min, `${t} ${a} op ${b}: ${contrast(v[a], v[b]).toFixed(1)}`);
    assert.ok(contrast('#ffffff', v.deep) >= 7, t + ' deep');
  }
  for (let i = 0; i < 8; i++) { const p = vars('.p' + i); assert.ok(contrast(p.p, p.pi) >= 4.5, 'papier ' + i); }
});
test('elke ronde krijgt haar eigen thema', () => {
  const T = window.kqTheme, real = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'].map(round => T({round, kind: 'mc'}));
  assert.equal(new Set(real).size, 7);
  assert.equal(T({round: 'x', n: 9, kind: 'fam'}), 'familie'); assert.equal(T({round: 'x', n: 9, kind: 'tie'}), 'finale');
  assert.equal(T({id: 'eigen', n: 2, kind: 'mc'}), 'belgie'); assert.equal(T({id: 'eigen', n: 9, kind: 'mc'}), 'belgie');
  assert.equal(T({round: 'r1', theme: 'ijs'}), 'ijs'); assert.equal(T({round: 'r1', theme: 'bestaat niet'}), 'wereld');
  assert.equal(T(null), ''); assert.equal(window.kqScene('toString'), '');
});
