/* De quiz op papier, voor als het internet uitvalt: vragen met antwoorden, woordkaartjes, bladen per team en een scoreblad. */
(function () {
'use strict';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const L = 'ABCDEFGH', times = (n, f) => Array.from({length: n}, (_, i) => f(i)).join('');
const res = x => x.res ? ' <i>(reserve)</i>' : '';
const plain = q => String(q.show).replace(/^[A-H] · /, '');
const ask = q => (q.e ? `<span class="em">${esc(q.e)}</span> ` : '') + esc(q.q || (q.hint || 'Wat is dit?') + ' (laat de emoji zien)');
const pts = (r, i, q) => q.pts || (r.sub === '369' && i % 3 === 2 ? 3 : r.points || 1);

function juryQuestion(r, q, i) {
  const p = pts(r, i, q);
  let h = `<li${q.res ? ' class="rsv"' : ''}><p class="v"><b>${i + 1}.</b> ${ask(q)}${p > 1 ? ` <b>(${p} punten)</b>` : ''}${res(q)}</p>`;
  if (q.play) h += `<p class="mz">Speel af: <b>${esc(q.play.nummer)}</b>. ${esc(q.play.van)}${q.play.zonder ? ` Geen muziek? Vraag dan: “${esc(q.play.zonder)}”` : ''}</p>`;
  if (q.opts) h += `<p class="k">${q.opts.map((o, k) => `<span${k === q.a ? ' class="goed"' : ''}>${L[k]}. ${esc(o)}</span>`).join(' ')}</p>`;
  return h + `<p class="a">✔ ${q.opts ? L[q.a] + ', ' : ''}${esc(plain(q))}</p></li>`;
}
const RULES = {
  mc: 'Lees de vraag en de keuzes voor. De teams omcirkelen een letter op hun blad.',
  tf: 'Lees de zin voor. De teams omcirkelen Waar of Niet waar.',
  open: 'Lees de vraag voor. De teams schrijven hun antwoord op. Een schrijffout is niet erg.',
  tie: 'Alleen bij een gelijke stand. Elk team schrijft een getal op. Wie het dichtst zit, wint.',
  fam: 'Haal vóór de quiz de formulieren op. Kies per vraag het antwoord van één team en lees het voor zonder de naam. De andere teams schrijven op wie het schreef: 1 punt als het juist is. Raadt niemand het, dan krijgt het team dat het schreef 2 punten.',
};
function juryRound(r) {
  const head = `<h2>Ronde ${esc(r.n)}: ${esc(r.title)}</h2><p class="r">${esc(r.kind === 'act' ? r.desc : RULES[r.kind] || r.desc)}${r.joker ? ' De joker telt hier: vraag vóór de eerste vraag wie hem inzet.' : ''}</p>`;
  let body = '';
  if (r.kind === 'act' && r.stages?.length && r.stages.every(s => s.type === 'words')) body = `<ol><li><p class="v">Per beurt krijgt één speler een kaartje. De kaartjes voor ${r.stages.length} beurten staan verderop.</p></li></ol>`;
  else if (r.kind === 'act') body = `<ol>${(r.stages || []).map(s => s.type === 'words' ? `<li><p class="v"><b>${esc(s.label)}.</b> Zes woorden, zie de kaartjes verderop.${res(s)}</p></li>` : `<li><p class="v"><b>${esc(s.label)}: ${esc(s.title)}.</b> ${esc(s.desc)}${res(s)}</p>${s.need ? `<p class="k">Nodig: ${esc(s.need)}</p>` : ''}</li>`).join('')}</ol>`;
  else if (r.kind === 'fam') body = `<ol>${r.prompts.map((p, i) => `<li><p class="v"><b>${i + 1}.</b> ${esc(p.q)}</p></li>`).join('')}</ol>`;
  else body = `<ol>${(r.questions || []).map((q, i) => juryQuestion(r, q, i)).join('')}</ol>`;
  return `<section class="ronde">${head}${body}</section>`;
}
/* Word cards to cut out: one card per turn, so that the player only sees his own words. */
function cards(quiz) {
  const all = quiz.rounds.flatMap(r => (r.stages || []).filter(s => s.type === 'words'));
  if (!all.length) return '';
  return `<div class="blad"><h2>Woordkaartjes</h2><p class="r">Knip uit en geef elk team één kaartje per beurt. ✏️ is tekenen, 🎭 is uitbeelden zonder te praten, 💬 is omschrijven zonder het woord te zeggen.</p><div class="kaartjes">${all.map(s => `<div class="kaartje"><h3>${esc(s.label)}</h3>${s.words.map(([e, w]) => `<p>${esc(e)} ${esc(w)}</p>`).join('')}</div>`).join('')}</div></div>`;
}
function line(r, q, i) {
  const n = `<b>${i + 1}</b>`;
  if (q.opts) return `<p>${n}${q.opts.map((_, k) => `<span class="o">${L[k]}</span>`).join('')}</p>`;
  if (r.kind === 'tf') return `<p>${n}<span>Waar</span><span>Niet waar</span></p>`;
  return `<p>${n}<span class="s"></span></p>`;
}
function teamSheet(quiz) {
  const rs = quiz.rounds.filter(r => r.kind !== 'act');
  return `<div class="blad"><h2>Antwoordblad</h2><p class="team">Team: <span class="s"></span></p><div class="vakken">${rs.map(r => {
    const qs = r.kind === 'fam' ? r.prompts : r.questions || [];
    return `<div class="vak${r.kind === 'open' || r.kind === 'fam' ? ' lang' : ''}"><h3>${esc(r.n)}. ${esc(r.title)}</h3>${qs.map((q, i) => line(r, q, i)).join('')}${r.joker ? '<p class="j">☐ Hier zetten wij onze joker in</p>' : ''}</div>`;
  }).join('')}</div></div>`;
}
function famSheet(quiz) {
  const r = quiz.rounds.find(x => x.kind === 'fam'); if (!r) return '';
  return `<div class="blad"><h2>${esc(r.title)}: vooraf invullen</h2><p class="r">Laat dit blad aan niemand zien en geef het vóór de quiz aan de quizmaster. De andere teams raden straks wie wat schreef.</p><p class="team">Team: <span class="s"></span></p>${r.prompts.map(p => `<div class="fv"><p class="v">${esc(p.q)}</p><span class="s"></span><span class="s"></span></div>`).join('')}</div>`;
}
function scoreSheet(quiz, teams) {
  const rs = quiz.rounds.filter(r => r.kind !== 'tie');
  return `<div class="blad"><h2>Scoreblad</h2><p class="r">Zet een ster bij de ronde waarin een team zijn joker inzet: die punten tellen dubbel.</p><table><thead><tr><th>Team</th>${rs.map(r => `<th>${esc(r.n)}${r.joker ? '<br><small>joker</small>' : ''}</th>`).join('')}<th>Totaal</th></tr></thead><tbody>${times(Math.max(6, teams), () => `<tr><td></td>${rs.map(() => '<td></td>').join('')}<td></td></tr>`)}</tbody></table><ul class="leg">${rs.map(r => `<li>${esc(r.n)}. ${esc(r.title)}</li>`).join('')}</ul></div>`;
}
window.kqDruk = (quiz, teams) => `<div class="blad"><h1>De Grote Vrienden Nieuwjaarsquiz op papier</h1><p class="r"><b>Alleen voor de quizmaster: hier staan de antwoorden in.</b> Valt het internet uit, dan speel je hiermee verder. Achteraan zitten de woordkaartjes, een antwoordblad en een vriendenblad per team en het scoreblad.</p>${quiz.rounds.map(juryRound).join('')}</div>`
  + cards(quiz) + times(teams, () => famSheet(quiz)) + times(teams, () => teamSheet(quiz)) + scoreSheet(quiz, teams);
})();
