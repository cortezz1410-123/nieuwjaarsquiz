/* Hulppagina vragen.html: vragen ontsleutelen, nakijken en opnieuw versleutelen. */
(function () {
'use strict';
const te = new TextEncoder(), td = new TextDecoder();
const b64 = a => { let s = ''; for (const x of a) s += String.fromCharCode(x); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const normPin = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
async function keyOf(pin, salt, n) {
  const base = await crypto.subtle.importKey('raw', te.encode(normPin(pin)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations: n, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}
async function unlock(blob, pin) {
  const k = await keyOf(pin, unb64(blob.s), blob.n);
  return JSON.parse(td.decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: unb64(blob.i)}, k, unb64(blob.c))));
}
async function lock(quiz, pin) {
  const s = crypto.getRandomValues(new Uint8Array(16)), i = crypto.getRandomValues(new Uint8Array(12)), n = 600000;
  const c = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv: i}, await keyOf(pin, s, n), te.encode(JSON.stringify(quiz))));
  const id = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', c)).slice(0, 4), x => x.toString(16).padStart(2, '0')).join('');
  return {s: b64(s), i: b64(i), c: b64(c), n, id};
}
const fileText = blob => 'window.KQ_KEY = ' + JSON.stringify(blob) + ';\n';

/* Mistakes that would break the quiz. Returns a list of sentences. */
function check(quiz) {
  const out = [], ids = new Set(), KINDS = ['mc', 'tf', 'open', 'act', 'fam', 'tie'];
  const id = (x, where) => {
    if (typeof x !== 'string' || !/^[A-Za-z0-9_-]+$/.test(x)) out.push(`${where}: 'id' ontbreekt of bevat vreemde tekens.`);
    else if (ids.has(x)) out.push(`${where}: het id '${x}' komt twee keer voor.`); else ids.add(x);
  };
  if (!quiz || !Array.isArray(quiz.rounds) || !quiz.rounds.length) return ["Er staan geen rondes in ('rounds')."];
  quiz.rounds.forEach((r, i) => {
    const R = `Ronde ${r?.n ?? i + 1}`;
    if (!r || typeof r !== 'object') { out.push(`${R}: dit is geen ronde.`); return; }
    id(r.id, R);
    if (r.uur != null && !(Number.isInteger(r.uur) && r.uur > 0)) out.push(`${R}: 'uur' (het aantal vragen als je één uur speelt) moet een getal vanaf 1 zijn.`);
    if (!r.title) out.push(`${R}: 'title' ontbreekt.`);
    if (!KINDS.includes(r.kind)) { out.push(`${R}: 'kind' moet een van deze zijn: ${KINDS.join(', ')}.`); return; }
    if (r.kind === 'act') { if (!Array.isArray(r.items) || !r.items.length) out.push(`${R}: 'items' ontbreekt.`); else for (const it of r.items) if (!it.id || !it.label || !(it.max > 0)) out.push(`${R}: elk item heeft 'id', 'label' en 'max' nodig.`); return; }
    if (r.kind === 'fam') { if (!Array.isArray(r.prompts) || !r.prompts.length || r.prompts.some(p => !p.id || !p.q)) out.push(`${R}: elke vriendenvraag in 'prompts' heeft 'id' en 'q' nodig.`); return; }
    if (!Array.isArray(r.questions) || !r.questions.length) { out.push(`${R}: 'questions' ontbreekt.`); return; }
    r.questions.forEach((q, k) => {
      const Q = `${R}, vraag ${k + 1}`;
      id(q.id, Q);
      if (!q.q && !q.e) out.push(`${Q}: de vraag zelf ('q') ontbreekt.`);
      if (q.play && !q.play.nummer) out.push(`${Q}: 'play' heeft 'nummer' nodig (wat de jury moet afspelen).`);
      if (!q.show) out.push(`${Q}: 'show' (het antwoord op het scherm) ontbreekt.`);
      if (r.kind === 'mc') { if (!Array.isArray(q.opts) || q.opts.length < 2) out.push(`${Q}: 'opts' (de keuzes) ontbreekt.`); else if (!Number.isInteger(q.a) || q.a < 0 || q.a >= q.opts.length) out.push(`${Q}: 'a' moet een getal van 0 tot ${q.opts.length - 1} zijn (0 = A).`); }
      if (r.kind === 'tf' && typeof q.a !== 'boolean') out.push(`${Q}: 'a' moet true of false zijn.`);
      if (r.kind === 'tie' && typeof q.num !== 'number') out.push(`${Q}: 'num' (het juiste getal) ontbreekt.`);
      if (r.kind === 'open' && q.num == null && !q.acc?.length && !q.all?.length) out.push(`${Q}: 'acc' (juiste antwoorden), 'all' of 'num' ontbreekt.`);
    });
  });
  return out;
}
window.kqBeheer = {unlock, lock, check, fileText};

const $ = x => document.getElementById(x); if (!$('open')) return;
let pin = '';
function report() {
  let quiz = null, errs;
  try { quiz = JSON.parse($('txt').value); errs = check(quiz); } catch (e) { errs = ['De tekst is geen geldige JSON: ' + e.message]; }
  const box = $('check'); box.textContent = '';
  const p = document.createElement('p'); p.className = errs.length ? 'bad' : 'ok'; p.textContent = errs.length ? 'Los dit eerst op:' : '✓ Geen fouten gevonden.'; box.append(p);
  if (errs.length) { const ul = document.createElement('ul'); for (const x of errs) { const li = document.createElement('li'); li.textContent = x; ul.append(li); } box.append(ul); }
  return errs.length ? null : quiz;
}
$('open').onsubmit = async e => {
  e.preventDefault(); $('openmsg').textContent = 'Even geduld…';
  try {
    const quiz = await unlock(window.KQ_KEY, $('pin').value);
    pin = $('pin').value; $('txt').value = JSON.stringify(quiz, null, 2); $('open').hidden = true; $('edit').hidden = $('druk').hidden = false; report();
  } catch (err) { $('openmsg').textContent = 'Die pincode klopt niet.'; }
};
$('txt').oninput = report;
/* On paper: built only now, and only on this device. */
$('druk').onsubmit = async e => {
  e.preventDefault();
  const quiz = report(); if (!quiz) { $('check').scrollIntoView(); return; }
  $('papier').innerHTML = window.kqDruk(quiz, Math.min(12, Math.max(1, Math.round(Number($('teams').value)) || 4)));
  await document.fonts?.ready; window.print();
};
if (location.hash === '#afdrukken') $('waarom').hidden = false;
$('edit').onsubmit = async e => {
  e.preventDefault();
  const quiz = report(); if (!quiz) { $('check').scrollIntoView(); return; }
  const np = $('pin2').value;
  if (np && normPin(np).length < 6) { alert('Kies een pincode van minstens 6 letters of cijfers.'); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([fileText(await lock(quiz, np || pin))], {type: 'text/javascript'})); a.download = 'vragen.js'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
})();
