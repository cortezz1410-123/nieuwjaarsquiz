{
const app = document.getElementById('app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LET = 'ABCDEFGHIJ';
const EMOJIS = ['🥂','🎆','🎉','🎈','🍾','⭐','🎊','🥳','🍀','🎩','🐷','🧨'];
const NUMW = {nul:0,een:1,twee:2,drie:3,vier:4,vijf:5,zes:6,zeven:7,acht:8,negen:9,tien:10,elf:11,twaalf:12,dertien:13,veertien:14,vijftien:15,zestien:16,zeventien:17,achttien:18,negentien:19,twintig:20};

const S = {noDb:false, readOnly:false, slow:false, err:null, writeErr:null,
  state:null, book:null, teams:{}, answers:{}, quiz:null, my:{}, myExists:false,
  loaded:{state:false, book:false, teams:false, answers:false, quiz:false, my:false}};
let db = null, user = null, me = null, owner = false, mode = 'team', connected = false;
let drafts = {}, juryTab = 'nu', modal = null, teamEdit = false, showAllRev = false, autoT = null, bookT = null, slowT = null;
let busy = false, firedKey = '', timerPref = 45, autoPref = true;
try { const v = localStorage.getItem('nj-timer'); if (v != null && !isNaN(Number(v))) timerPref = Number(v); } catch (e) {}
try { autoPref = localStorage.getItem('nj-auto') !== '0'; } catch (e) {}
const TIMERS = [0, 20, 30, 45, 60];
const ART = window.kqArt; /* the drawings, from thema.js */

/* ---------- timer ---------- */
const left = t => t ? Math.max(0, Math.ceil((t.end - kqNow()) / 1000)) : null;
const timeUp = s => !!(s && s.timer && kqNow() >= s.timer.end);
function timerHTML(t) {
  if (!t) return '';
  const l = left(t);
  return `<span class="timer${l <= 5 ? ' low' : ''}" data-timer>${l > 0 ? l + ' s' : 'Tijd!'}</span>`;
}

/* The clock is a glass of champagne that runs empty with the timer (--f). On tv two glasses toast at true or false. */
const burnt = t => Math.max(0, Math.min(1, (t.end - nowT()) / 1000 / (t.secs || 1)));
function clockHTML(t, two) {
  if (!t) return '';
  const l = left(t);
  return `<div class="klok${two ? ' twee' : ''}${l <= 5 ? ' low' : ''}${l <= 0 ? ' out' : ''}" data-clock style="--f:${burnt(t).toFixed(3)}">${ART.flute()}${two ? ART.stars() + ART.flute('donker') : ''}<b data-timer="kort" class="${l <= 5 ? 'low' : ''}">${l > 0 ? l : 'Tijd!'}</b></div>`;
}

/* ---------- helpers ---------- */
const st = () => S.state || {phase:'lobby', seq:0};
const effOk = e => (e && e.m != null) ? e.m : (e ? e.ok : undefined);
const sameV = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const clone = o => JSON.parse(JSON.stringify(o || {}));
const roundsRaw = () => S.quiz?.rounds || [];
const normF = v => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const cleanFam = v => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 90);
const famRaw = () => roundsRaw().find(r => r.kind === 'fam') || null;
function famOwners(p) { return teamIds().filter(id => { const t = S.answers[id]?.fam?.[p.f]; return !!t && normF(t) === normF(p.text); }); }
function famFooled(q, b) {
  const e = b?.q?.[q.id]; if (!e || !q.ownerIds?.length) return false;
  const others = Object.keys(e).filter(t => !q.ownerIds.includes(t));
  return others.length > 0 && !others.some(t => effOk(e[t]) === true);
}
const famCache = {key: null, val: null};
function famRound(r, b) {
  const plan = b?.fam?.[r.id] || [];
  const owners = plan.map(famOwners);
  const key = JSON.stringify([plan, owners, plan.map(p => p.teams.map(tName))]);
  if (famCache.key === key && famCache.val?.src === r) return famCache.val;
  const pr = Object.fromEntries((r.prompts || []).map(p => [p.id, p]));
  const qs = plan.map((p, k) => {
    const idx = owners[k].map(o => p.teams.indexOf(o)).filter(i => i >= 0);
    return {id: r.id + 'q' + (k + 1), q: pr[p.f]?.q || '', quote: p.text, fam: p.f, opts: p.teams.map(tName), owners: idx, ownerIds: owners[k], a: idx[0] ?? -1, res: !!pr[p.f]?.res, show: owners[k].map(tName).join(' / ') || 'onbekend team'};
  });
  const val = Object.assign({}, r, {kind: 'mc', sub: 'fam', questions: qs, src: r});
  famCache.key = key; famCache.val = val;
  return val;
}
/* Playing time: 0 = everything, 1 = without the spare questions, 2 = about an hour: only the rounds with 'uur',
   and of those the first so many questions (or games, or prompts). What was already played always stays. */
const hasHour = () => roundsRaw().some(r => r.uur > 0);
const lvlOf = b => { const l = Number(b?.short || 0); return l > 1 && !hasHour() ? 1 : l; };
const inPlay = (r, lvl) => lvl < 2 || r.kind === 'tie' || r.uur > 0;
function pick(r, lvl) {
  const all = (r.kind === 'act' ? r.stages || r.items : r.kind === 'fam' ? r.prompts : r.questions) || [];
  if (!lvl || r.kind === 'tie') return all;
  const list = all.filter(x => !x.res);
  return lvl < 2 ? list : list.slice(0, r.uur || 0);
}
function rounds(b = S.book) {
  const lvl = lvlOf(b), s = st(); let n = 0;
  return roundsRaw().filter(r => inPlay(r, lvl) || s.round === r.id || isPlayed(r, b)).map(r => {
    let rr = r.kind === 'fam' ? famRound(r, b) : r;
    if (!lvl) return rr;
    const on = new Set(pick(r, lvl).map(x => x.id));
    if (rr.questions?.length) {
      const qs = rr.questions.filter(q => on.has(q.fam || q.id) || b?.q?.[q.id] || s.qid === q.id);
      if (qs.length < rr.questions.length) rr = Object.assign({}, rr, {questions: qs});
    }
    if (r.kind === 'act') {
      const played = id => Object.values(b?.act?.[r.id]?.[id] || {}).some(v => Number(v) > 0) || s.stage?.id === id, sgs = r.stages || [];
      rr = Object.assign({}, rr, {items: r.items.filter(i => played(i.id) || (sgs.some(x => x.id === i.id) ? on.has(i.id) : !i.res)), stages: sgs.filter(x => on.has(x.id) || played(x.id))});
    }
    return lvl > 1 ? Object.assign({}, rr, {n: ++n}) : rr;
  });
}
function buildFamPlan(r) {
  const opts = teamIds(), phones = opts.filter(id => !isPaper(id));
  const used = Object.fromEntries(phones.map(id => [id, 0]));
  const plan = [];
  for (const p of r?.prompts || []) {
    const c = phones.filter(id => cleanFam(S.answers[id]?.fam?.[p.id]));
    if (!c.length) continue;
    c.sort((x, y) => used[x] - used[y] || hashStr(p.id + x) - hashStr(p.id + y));
    used[c[0]]++;
    plan.push({f: p.id, text: cleanFam(S.answers[c[0]].fam[p.id]), teams: opts});
  }
  return plan;
}
const countQs = lvl => roundsRaw().filter(r => r.kind !== 'tie' && r.kind !== 'act' && inPlay(r, lvl)).reduce((n, r) => n + pick(r, lvl).length, 0);
const roundById = id => rounds().find(r => r.id === id) || null;
function qById(qid) { for (const r of rounds()) for (const q of (r.questions || [])) if (q.id === qid) return [r, q]; return [null, null]; }
const teamIds = () => Object.keys(S.teams).sort((a, b) => (S.teams[a].joinedAt || 0) - (S.teams[b].joinedAt || 0) || (a < b ? -1 : 1));
/* Two phones can choose the same name at the same moment: the later one gets a number. */
const tName = id => {
  const t = S.teams[id], n = t?.name || 'Team', k = normF(n);
  const same = t ? Object.keys(S.teams).filter(x => normF(S.teams[x].name) === k) : [];
  return same.length < 2 ? n : [n, ...same.map((_, i) => `${n} (${i + 2})`)][teamIds().filter(x => same.includes(x)).indexOf(id)];
};
const nameTaken = (n, but) => Object.keys(S.teams).some(x => x !== but && normF(S.teams[x].name) === normF(n));
const emojiTaken = (e, but) => Object.keys(S.teams).some(x => x !== but && S.teams[x].emoji === e);
const isPaper = id => !!S.teams[id]?.paper;
const tagHTML = (id, cls = '', extra = '', style = '') => `<span class="tchip ${cls}" data-k="tag-${esc(id)}"${style ? ` style="${style}"` : ''}>${ART.glass({e: esc(S.teams[id]?.emoji || '🎉')})}<span class="tn">${esc(tName(id))}</span>${extra}</span>`;
const freeEmoji = () => { const used = new Set(Object.values(S.teams).map(t => t.emoji)); return EMOJIS.find(e => !used.has(e)) || EMOJIS[0]; };
const tLabel = id => `<span class="tl"><span class="te">${esc(S.teams[id]?.emoji || '🎉')}</span><span>${esc(tName(id))}</span></span>`;
function fmtV(kind, opts, v) {
  if (v == null || v === '') return '';
  if (kind === 'mc') return opts ? `${LET[v] ?? '?'} · ${opts[v] ?? ''}` : (LET[v] ?? String(v));
  if (kind === 'tf') return (v === true || v === 'true') ? 'Waar' : 'Niet waar';
  return String(v);
}

/* ---------- photos ---------- */
const imgSrc = {};
function picSrc(q) {
  if (!q?.img) return null;
  const st_ = imgSrc[q.id] || 'local';
  return st_ === 'local' ? q.img : st_ === 'remote' ? q.img2 : null;
}
window.kqImgErr = function (el) {
  const id = el.dataset.q; const [, q] = qById(id);
  imgSrc[id] = (imgSrc[id] || 'local') === 'local' && q?.img2 ? 'remote' : 'none';
  sched();
};
function tvPic(q) {
  const src = picSrc(q);
  return src ? `<div class="tvpic" data-k="pic-${esc(q.id)}"><img src="${esc(src)}" alt="" data-q="${esc(q.id)}" onerror="kqImgErr(this)"></div>` : '';
}
/* While the question is open: no photo that gives the answer away (late), and a turning record if the jury plays a song. */
const askPic = q => q?.play ? `<div class="tvpic lp" data-k="lp-${esc(q.id)}">${ART.record()}</div>` : q?.late ? '' : tvPic(q);
/* The song is only for the jury: it never goes to the phones. */
const songLinks = p => { const t = encodeURIComponent(p.zoek || p.nummer); return `<div class="row" style="margin-top:10px"><a class="btn ghost small" target="_blank" rel="noopener noreferrer" href="https://www.youtube.com/results?search_query=${t}">Zoek op YouTube</a><a class="btn ghost small" target="_blank" rel="noopener noreferrer" href="https://open.spotify.com/search/${t}">Zoek op Spotify</a></div>`; };
const songBox = q => q?.play ? `<div class="joker" data-k="song-${esc(q.id)}"><h3>🎵 Speel nu af: ${esc(q.play.nummer)}</h3><p style="margin-top:6px">${esc(q.play.van)}</p>${songLinks(q.play)}<p class="note">Speel het af op een ander toestel dan de tv: de titel verklapt het antwoord.${q.play.zonder ? ` Geen muziek bij de hand? Lees dan voor: “${esc(q.play.zonder)}”` : ''}</p></div>` : '';
const songsOf = r => (r.questions || []).filter(q => q.play).map(q => q.play.nummer);
const nowT = () => (window.kqNow ? window.kqNow() : Date.now());

/* The tv fetches the photos of the next questions ahead of time, one by one, so they are there with the question. */
const ahead = new Map(); let aheadBusy = false;
function preload() {
  if (mode !== 'tv' || aheadBusy || !S.quiz) return;
  const rs = rounds(), s = st(), i = Math.max(0, rs.findIndex(r => r.id === s.round)), qs = rs[i]?.questions || [], k = qs.findIndex(q => q.id === s.qid);
  const list = [...qs.slice(k + 1), ...qs.slice(0, k + 1), ...rs.slice(i + 1).flatMap(r => r.questions || []).slice(0, 4)];
  const src = list.map(picSrc).find(u => { const a = u && ahead.get(u); return u && (!a || (!a.ok && a.n < 3 && Date.now() > a.next)); });
  if (!src) return;
  const a = ahead.get(src) || {n: 0}; ahead.set(src, a);
  aheadBusy = true; a.img = new Image();
  a.img.onload = () => { a.ok = true; aheadBusy = false; preload(); };
  a.img.onerror = () => { a.n++; a.next = Date.now() + 5000; aheadBusy = false; setTimeout(preload, 5100); preload(); };
  a.img.src = src;
}

/* ---------- numbers: 1.250 and 1 250 are thousands, 3,5 and 3.5 are decimals ---------- */
const NUM_RE = /[1-9]\d{0,2}(?:[ .]\d{3})+(?!\d)(?:,\d+)?|\d+(?:[.,]\d+)?/;
const THOUSANDS = /^[1-9]\d{0,2}(?:[ .]\d{3})+(?:,\d+)?$/;
const cleanNum = v => String(v ?? '').replace(/\s+/g, ' ').replace(/[\u2212\u2013]/g, '-').trim();
const toNum = t => Number((THOUSANDS.test(t) ? t.replace(/[ .]/g, '') : t).replace(',', '.'));
function parseNum(v) {
  const m = cleanNum(v).match(/^([+-]?) ?(\d[\d .,]*|[.,]\d+)$/);
  return m ? (m[1] === '-' ? -1 : 1) * toNum(m[2].trim()) : NaN;
}
function findNums(v) {
  const t = cleanNum(v), out = [], re = new RegExp(NUM_RE.source, 'g');
  for (let m; (m = re.exec(t));) out.push((/(^|\s)-$/.test(t.slice(0, m.index)) ? -1 : 1) * toNum(m[0]));
  return out;
}
const gap = (a, b) => Math.round(Math.abs(Number(a) - Number(b)) * 1e6) / 1e6;

/* ---------- automatic grading ---------- */
function norm(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/^(de|het|een|the|a|an|le|la|les)\s+/, '');
}
function lev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({length: n + 1}, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
const sim = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);
const hasWords = (v, a) => (' ' + v + ' ').includes(' ' + a + ' ');
const digits = s => (s.match(/\d+/g) || []).join(' ');
/* Spelled the way it sounds: rudolf = rudolph, noorwegen = norwegen. */
const sound = s => s.replace(/ph/g, 'f').replace(/ck|c(?![eihy])/g, 'k').replace(/ij/g, 'y').replace(/(.)\1+/g, '$1').replace(/ /g, '');
/* A real typing error: two letters swapped, or in a longer word one letter missing or too many.
   Another letter in its place (mario, maria) can be another answer: that is for the jury. */
function typo(v, a) {
  if (digits(v) !== digits(a)) return false;
  if (a.length >= 4 && sound(v) === sound(a)) return true;
  if (a.length < 5) return false;
  if (v.length === a.length) {
    let i = 0; while (i < a.length && v[i] === a[i]) i++;
    return v[i] === a[i + 1] && v[i + 1] === a[i] && v.slice(i + 2) === a.slice(i + 2);
  }
  return a.length >= 7 && Math.abs(v.length - a.length) === 1 && lev(v, a) === 1;
}
const NEG = /\b(niet|geen|nooit|not|no)\b/;
const FILL = new Set('de het een t n the a an le la les is was dat dit die ik we wij denk denken gok misschien van in op met uit en der den'.split(' '));
/* How well a typed answer fits one accepted answer: 2 = right, 1 = the jury decides, 0 = no. */
function fit(v, a) {
  if (!a) return 0;
  if (v === a) return 2;
  if (NEG.test(v) !== NEG.test(a)) return hasWords(v.replace(NEG, ' ').replace(/ +/g, ' ').trim(), a) || hasWords(v, a) ? 1 : 0;
  if (typo(v, a)) return 2;
  if (hasWords(v, a)) return (' ' + v + ' ').replace(' ' + a + ' ', ' ').trim().split(' ').every(w => !w || FILL.has(w)) ? 2 : 1;
  if (v.length >= 4 && hasWords(a, v)) return 1;
  return a.length >= 4 && digits(v) === digits(a) && sim(v, a) >= (a.length < 5 ? 0.7 : 0.6) ? 1 : 0;
}
/* The same, for one part of an answer with several parts. */
function fitIn(v, alts) {
  let best = 0;
  for (const a of alts.map(norm)) {
    if (!a) continue;
    if (hasWords(v, a)) return 2;
    for (const w of v.split(' ')) best = Math.max(best, typo(w, a) ? 2 : a.length >= 4 && digits(w) === digits(a) && sim(w, a) >= 0.7 ? 1 : 0);
  }
  return best;
}
function gradeText(q, raw) {
  const v = norm(raw);
  if (!v) return false;
  if (q.num != null) {
    let ns = findNums(raw);
    if (!ns.length) ns = v.split(' ').filter(w => w in NUMW).map(w => NUMW[w]);
    if (!ns.includes(q.num)) return false;
    return ns.every(n => n === q.num) && !NEG.test(v) ? true : null;
  }
  if (q.all) {
    const f = q.all.map(alts => fitIn(v, alts)), hit = f.filter(x => x > 0).length;
    if (f.every(x => x === 2)) return NEG.test(v) ? null : true;
    return hit >= q.all.length - 1 && hit > 0 ? null : false;
  }
  const best = Math.max(0, ...(q.acc || []).map(a => fit(v, norm(a))));
  if (best === 2) return true;
  if (best === 1 || (q.dbt || []).map(norm).some(d => d && (hasWords(v, d) || fit(v, d) === 2))) return null;
  return false;
}
function grade(r, q, v) {
  if (v == null || v === '') return false;
  if (r.kind === 'mc') return q.owners ? q.owners.includes(Number(v)) : Number(v) === q.a;
  if (r.kind === 'tf') return (v === true || v === 'true') === q.a;
  if (r.kind === 'tie') return null;
  return gradeText(q, v);
}

/* ---------- scores ---------- */
/* Until the first question of a round opens, the choice of the team itself counts; then it is fixed in the book. */
function jokersOf(b, rid) {
  const set = new Set(b?.jokers?.[rid] || []);
  if (!b?.jsnap?.[rid]) for (const id of teamIds()) if (S.teams[id].joker === rid) set.add(id);
  return [...set];
}
function computeBoard(b) {
  const rs = rounds(b);
  const tq = rs.find(r => r.kind === 'tie')?.questions?.[0];
  return teamIds().map(id => {
    const per = {}; let total = 0;
    for (const r of rs) {
      if (r.kind === 'tie') continue;
      let p = 0;
      if (r.kind === 'act') { for (const it of r.items) p += Number(b.act?.[r.id]?.[it.id]?.[id] || 0); }
      else for (const q of r.questions) { const e = b.q?.[q.id]?.[id]; if (effOk(e) === true) p += (q.pts || r.points || 1); if (q.ownerIds?.includes(id) && famFooled(q, b)) p += 2; }
      if (jokersOf(b, r.id).includes(id)) p *= 2;
      per[r.id] = p; total += p;
    }
    const e = tq ? b.q?.[tq.id]?.[id] : null;
    const tie = (e && e.v != null && e.v !== '' && isFinite(Number(e.v))) ? gap(e.v, tq.num) : null;
    return {id, per, total, tie};
  }).sort((a, b) => b.total - a.total || ((a.tie ?? 1e9) - (b.tie ?? 1e9)));
}
function boardRows() {
  const rows = (owner && S.quiz) ? computeBoard(S.book || {}) : (S.book?.board || []);
  return rows.filter(x => S.teams[x.id]).map(x => Object.assign({}, x, {total: Number(x.total) || 0, tie: x.tie == null ? null : Number(x.tie)}));
}
function rankOf(rows, i) {
  const x = rows[i], far = r => r.tie ?? Infinity;
  return 1 + rows.filter(y => y.total > x.total || (y.total === x.total && far(y) < far(x))).length;
}
const listNames = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' en ' + a[a.length - 1];
function winText(rows, what) {
  const w = rows.filter((x, i) => rankOf(rows, i) === 1).map(x => tName(x.id));
  return `${esc(listNames(w))} ${w.length > 1 ? 'winnen samen' : 'wint'}${what}!`;
}

/* ---------- database ---------- */
const queues = {};
function write(path, fn) {
  const p = (queues[path] || Promise.resolve()).then(() => fn(db.doc(path)));
  queues[path] = p.then(() => { if (S.writeErr) { S.writeErr = null; sched(); } }, e => {
    S.writeErr = e?.code || 'fout'; sched();
  });
  return p;
}
function putState(next) {
  next.seq = (st().seq || 0) + 1; next.at = Date.now();
  S.state = next; sched();
  return write('game/state', ref => ref.set(next));
}
function bookNow() { const b = clone(S.book); b.q ??= {}; b.act ??= {}; b.jokers ??= {}; b.jsnap ??= {}; return b; }
/* The book as last received: only what changed since then is sent, so another jury device keeps its work. */
let bookBase = null, boardSent = '';
function sendBook() { const b = clone(S.book), base = bookBase; bookBase = clone(b); return write('game/book', ref => ref.edit(b, base)); }
function finishBook(b) {
  b.board = computeBoard(b);
  b.rounds = rounds(b).filter(r => r.kind !== 'tie').map(r => ({id: r.id, n: r.n, title: r.title, emoji: r.emoji, kind: r.kind, joker: !!r.joker}));
  const fr = famRaw(); b.famRound = fr ? fr.id : null; b.famPrompts = fr ? fr.prompts.map(p => ({id: p.id, q: p.q})) : [];
  b.at = Date.now(); S.book = b; sched();
}
function putBook(b) { clearTimeout(bookT); bookT = null; finishBook(b); return sendBook(); }
function putBookSoon(b) { finishBook(b); clearTimeout(bookT); bookT = setTimeout(() => { bookT = null; sendBook(); }, 500); }
/* Two juries can each add points at the same moment; the scoreboard for the phones is then made again. */
function boardKeep() {
  if (!owner || mode !== 'jury' || busy || bookT || !S.quiz || !S.book || !S.loaded.book || !S.loaded.state || !S.loaded.teams || !S.loaded.answers) return;
  const now = JSON.stringify(computeBoard(S.book));
  if (now === JSON.stringify(S.book.board || []) || now === boardSent) return;
  boardSent = now; putBookSoon(bookNow());
}

function subscribe() {
  const err = e => { S.err = e?.code || 'fout'; clearTimeout(slowT); sched(); };
  const fresh = (k, snap) => { if (!snap.metadata.fromCache) { S.loaded[k] = true; if (S.slow) S.slow = false; } };
  db.doc('game/state').onSnapshot(s => {
    const prev = S.state;
    S.state = s.exists ? s.data() : null;
    if (mode === 'team' && prev?.open && prev.qid && !(S.state?.open && S.state.qid === prev.qid)) flushDraft(prev.qid, prev.pub?.kind);
    if (prev?.qid !== S.state?.qid) S.typeMsg = null;
    fresh('state', s); clearTimeout(slowT); sched();
  }, err);
  db.doc('game/book').onSnapshot(s => { if (!bookT) { const ep = S.book && (S.book.ep || 0); S.book = s.exists ? s.data() : null; bookBase = clone(S.book); if (ep != null && S.book && (S.book.ep || 0) !== ep) forgetTyped(); } fresh('book', s); sched(); }, err);
  db.collection('teams').onSnapshot(qs => {
    const t = {}; qs.docs.forEach(d => { if (d.exists) t[d.id] = d.data(); });
    S.teams = t; fresh('teams', qs); sched();
  }, err);
  if (owner) {
    db.collection('answers').onSnapshot(qs => {
      const a = {}; qs.docs.forEach(d => { if (d.exists) a[d.id] = d.data(); });
      S.answers = a; fresh('answers', qs); sched();
    }, err);
    db.doc('quiz/all').onSnapshot(s => { S.quiz = s.exists ? s.data() : null; fresh('quiz', s); sched(); }, err);
  }
  if (me) {
    db.doc('answers/' + me).onSnapshot(s => { S.my = s.exists ? s.data() : {}; S.myExists = s.exists; fresh('my', s); sched(); }, err);
  }
}

async function connect() {
  slowT = setTimeout(() => { S.slow = true; sched(); }, 10000);
  try { db = await window.claude?.use?.('db'); } catch (e) { db = null; }
  try { user = await window.claude?.use?.('user'); } catch (e) { user = null; }
  if (!db) { clearTimeout(slowT); S.noDb = true; sched(); return; }
  try { owner = !!(await user?.isOwner?.()); } catch (e) { owner = false; }
  try { me = (await user?.id?.()) || null; if (me) db.doc('answers/' + me); } catch (e) { me = null; }
  connected = true;
  pickMode();
  subscribe();
}
function pickMode() {
  const h = location.hash.slice(1);
  mode = owner ? (['jury', 'tv', 'team'].includes(h) ? h : 'jury') : 'team';
  window.kqPing?.();
  sched();
}
addEventListener('hashchange', pickMode);
addEventListener('kq-net', () => sched());

/* ---------- jury actions ---------- */
function roundPub(r) {
  return {round: r.id, theme: r.theme || null, n: r.n, title: r.title, emoji: r.emoji, kind: r.kind, sub: r.sub || null, format: r.format,
    desc: r.desc, joker: !!r.joker, lastJoker: !!r.joker && rounds().filter(x => x.joker).pop()?.id === r.id, total: (r.questions || []).length,
    items: (r.items || []).map(i => ({id: i.id, label: i.label, max: i.max}))};
}
function qPub(r, q, i) {
  return Object.assign(roundPub(r), {qid: q.id, num: i + 1, q: q.q || null, e: q.e || null, hint: q.hint || null,
    opts: q.opts || null, pts: q.pts || r.points || 1, quote: q.quote || null, fam: q.fam || null, play: !!q.play});
}
function lockQ(qid, b) {
  const [r, q] = qById(qid); if (!q) return;
  const prev = b.q[qid] || {}, cur = {};
  for (const tid of Object.keys(S.teams)) {
    if (q.ownerIds?.includes(tid)) continue;
    const v = S.answers[tid]?.[qid]?.v;
    const p = prev[tid];
    if (p && p.m != null && (v == null || sameV(p.v, v))) { cur[tid] = p; continue; }
    if (v == null || v === '') continue;
    cur[tid] = {v, ok: grade(r, q, v)};
  }
  b.q[qid] = cur;
}
/* Pause: the question is hidden and the clock stands still. Everything goes on where it stopped. */
const unpaused = s => s.pause ? Object.assign({}, s, {pause: null, open: !!s.pause.open, timer: s.pause.left > 0 ? {end: nowT() + s.pause.left * 1000, secs: s.pause.secs} : null}) : s;
function pauseQuiz() {
  const s = st(); if (s.pause || !s.round || ['lobby', 'end'].includes(s.phase)) return;
  putState(Object.assign({}, s, {open: false, timer: null, board: false, pause: {open: !!s.open, left: s.timer ? Math.max(1, (s.timer.end - nowT()) / 1000) : 0, secs: s.timer?.secs || 0}}));
}
function resumeQuiz() {
  const s = st(); if (!s.pause) return;
  if (s.pause.open && S.book?.qat?.[s.qid]) { const b = bookNow(); delete b.qat[s.qid]; putBook(b); } /* no fair speed for this question */
  putState(Object.assign({}, unpaused(s), {board: false, aftel: null}));
}
/* Closing a question: first tell the phones (they send what is still typed), then lock after a short grace. */
function closeThen(next) {
  const s = unpaused(st());
  if (busy) return;
  if (!(s.open && s.qid)) { if (lockPending()) lockAnswers(s.qid, s.shut); next?.(); return; }
  busy = true;
  const shut = nowT(), wait = everyone(s) ? 800 : 3000; /* nothing left to wait for when all answers are in */
  putState(Object.assign({}, s, {open: false, timer: null, shut}));
  setTimeout(() => {
    lockAnswers(s.qid, shut);
    busy = false; sched(); next?.();
  }, wait);
}
function lockAnswers(qid, shut) {
  const b = bookNow(), s = st(); lockQ(qid, b);
  b.shut = (s.qid === qid && s.shut) || shut; (b.shuts ??= {})[qid] = b.shut; putBook(b);
}
/* Closed but never locked: the jury page was reloaded during the grace period. */
function lockPending() { const s = st(); return s.phase === 'question' && !s.open && !!s.qid && !!s.shut && S.book?.shut !== s.shut; }
function recoverLock() {
  if (!canRun()) return;
  if (lockPending() && nowT() - st().shut > (mode === 'jury' ? 5000 : 9000)) lockAnswers(st().qid, st().shut);
}
const canRun = () => owner && !busy && S.quiz && S.loaded.book && S.loaded.state && S.loaded.teams && S.loaded.answers;
/* When the time is up the jury screen closes the question. If that is asleep, the tv screen does it a little later. */
let lastBeat = Date.now(), wokeAt = 0, allSig = '', allAt = 0;
/* Every team that can answer did so. Typed answers are left to the timer or the jury: somebody may still be typing. */
function everyone(s) {
  const q = s.open && s.qid ? qById(s.qid)[1] : null;
  if (!q || !['mc', 'tf'].includes(s.pub?.kind)) return false;
  const who = teamIds().filter(id => !q.ownerIds?.includes(id));
  return who.some(id => !isPaper(id)) && who.every(id => S.answers[id]?.[s.qid]?.v != null);
}
function autoClose() {
  const now = Date.now(); if (now - lastBeat > 3000) wokeAt = now; lastBeat = now;
  const s = S.state;
  if (!canRun() || !s?.open || !s.qid || s.phase !== 'question') return;
  /* All answers in: three quiet seconds to change your mind, then the question closes. */
  const sig = s.auto && everyone(s) ? s.qid + JSON.stringify(teamIds().map(id => S.answers[id]?.[s.qid])) : '';
  if (sig !== allSig) { allSig = sig; allAt = now; }
  const late = mode === 'jury' ? 0 : 4000;
  if (!(sig && now - allAt >= 3000 + late) && !(s.timer && nowT() - s.timer.end >= late)) return;
  if (now - wokeAt < 4000 || !(window.kqOnline?.() ?? true)) return; /* first hear what happened meanwhile */
  closeThen(null);
}
/* Keep the jury and tv screens on all evening, a phone only while a question is open. */
let awake = null, awakeBusy = false, awakeNext = 0;
function keepAwake() {
  if (!navigator.wakeLock) return;
  const s = st(), want = !document.hidden && connected && (mode !== 'team' || (s.phase === 'question' && !!s.open));
  if (!want) { if (awake) { const l = awake; awake = null; l.release().catch(() => {}); } return; }
  if (awake || awakeBusy || Date.now() < awakeNext) return;
  awakeBusy = true;
  navigator.wakeLock.request('screen').then(l => {
    awake = l; l.addEventListener('release', () => { if (awake === l) awake = null; });
  }, () => { awakeNext = Date.now() + 5000; }).finally(() => { awakeBusy = false; });
}
document.addEventListener('pointerdown', () => { awakeNext = 0; });
const newTimer = secs => secs > 0 ? {end: nowT() + secs * 1000, secs} : null;
function startRound(rid) { juryTab = 'nu'; closeThen(() => doStartRound(rid)); }
function doStartRound(rid) {
  let r = roundById(rid); if (!r) return;
  if (r.sub === 'fam' && !r.questions.length) { const b = bookNow(); (b.fam ??= {})[rid] = buildFamPlan(r.src); putBook(b); r = roundById(rid); }
  if (S.book?.jsnap?.[rid]) { /* played again: the teams choose their joker again */
    const b = bookNow(); delete b.jsnap[rid]; b.jokers[rid] = (b.jokers[rid] || []).filter(id => S.teams[id]?.joker !== rid); putBook(b);
  }
  putState({phase: r.kind === 'act' ? 'activity' : 'intro', round: rid, qid: null, open: false, reveal: false, board: false, rq: null, timer: null, stage: null, pub: roundPub(r)});
}
function openQ(qid) { juryTab = 'nu'; closeThen(() => doOpenQ(qid)); }
function doOpenQ(qid) {
  const [r, q] = qById(qid); if (!q) return;
  const b = bookNow();
  if (r.joker && !b.jsnap[r.id]) {
    const set = new Set(b.jokers[r.id] || []);
    for (const t of Object.keys(S.teams)) if (S.teams[t].joker === r.id) set.add(t);
    b.jokers[r.id] = [...set]; b.jsnap[r.id] = true;
  }
  const again = !!b.q[qid];
  (b.qat ??= {})[qid] = nowT(); if (b.shown) delete b.shown[qid];
  putBook(b);
  putState({phase: 'question', round: r.id, qid, open: true, reveal: false, board: false, stage: null, auto: autoPref && !again, timer: newTimer(q.play && timerPref ? Math.max(60, timerPref) : timerPref), pub: qPub(r, q, r.questions.indexOf(q))});
}
function lockNow() { closeThen(null); }
function setShort(lvl) {
  if (lvlOf(S.book) === lvl) return;
  const b = bookNow(); b.short = lvl; putBook(b);
  const s = st(), r = roundById(s.round);
  if (r && s.phase !== 'end') {
    const q = s.qid ? r.questions?.find(x => x.id === s.qid) : null;
    putState(Object.assign({}, s, {pub: q ? qPub(r, q, r.questions.indexOf(q)) : roundPub(r)}));
  }
}
/* A rough guess per round: a knowledge question takes a good minute, a game two and a half. Drawing takes one turn per team. */
function roundMinutes(r, lvl) {
  if (r.kind === 'tie' || !inPlay(r, lvl)) return 0;
  const k = pick(r, lvl).length, t = teamIds().length;
  if (r.kind !== 'act') return k * 1.1 + 3;
  return 2.5 * (t > 1 && r.stages?.length && r.stages.every(x => x.type === 'words') ? Math.min(k, t) : k);
}
const playMinutes = lvl => roundsRaw().reduce((n, r) => n + roundMinutes(r, lvl), lvl > 1 ? 15 : 25);
const rawOf = r => roundsRaw().find(x => x.id === r.id) || r;
const fmtDur = (m, step = 15) => { const t = Math.max(step, Math.round(m / step) * step), h = Math.floor(t / 60), r = t % 60; return h ? `${h}u${r ? String(r).padStart(2, '0') : ''}` : `${r} min`; };
const isPlayed = (r, b = S.book) => r.kind === 'act' ? Object.keys(b?.act?.[r.id] || {}).length > 0 : Object.keys(b?.q || {}).some(k => r.kind === 'fam' ? k.startsWith(r.id + 'q') : (r.questions || []).some(q => q.id === k));
/* After a round: how long are we busy, how long to go, and a way to stop here in style. */
function paceBar(r) {
  const rs = rounds().map(rawOf), i = rs.findIndex(x => x.id === r.id), rest = rs.slice(i + 1).filter(x => x.kind !== 'tie' && !isPlayed(x)), tie = rs.find(x => x.kind === 'tie');
  if (r.kind === 'tie' || i < 0) return '';
  const t0 = Math.min(...Object.values(S.book?.qat || {})), on = isFinite(t0) ? (nowT() - t0) / 60000 : 0;
  const jk = teamIds().filter(id => !Object.values(S.book?.jokers || {}).some(a => a.includes(id)));
  const spare = rs.some(x => x.joker) && jk.length ? ` ${esc(listNames(jk.map(tName)))} ${jk.length > 1 ? 'hebben' : 'heeft'} de joker nog; die vervalt dan.` : '';
  return `<div class="pace"><div><b>${on >= 3 ? `Al ${fmtDur(on, 5)} bezig. ` : ''}${rest.length ? `Nog ± ${fmtDur(rest.reduce((n, x) => n + roundMinutes(x, lvlOf(S.book)), 10), 5)}` : 'Alle rondes zijn gespeeld'}</b>${rest.length ? ` <span class="muted">voor ${rest.length === 1 ? 'nog één ronde' : `nog ${rest.length} rondes`} en de finale.</span>` : ''}</div>
    ${rest.length ? `<button class="btn ghost small" data-act="${tie ? 'start' : 'finish'}"${tie ? ` data-v="${esc(tie.id)}"` : ''}>Naar de finale</button><p class="note">Genoeg gespeeld? Sla de andere rondes over.${spare}</p>` : ''}</div>`;
}
function shortBar() {
  const lvl = lvlOf(S.book), names = roundsRaw().filter(r => r.kind !== 'tie' && inPlay(r, 2)).map(r => r.title);
  const say = [`${countQs(0)} vragen en alle doe-rondes.`, `Reservevragen worden overgeslagen: ${countQs(1)} vragen in plaats van ${countQs(0)}.`, `Alleen ${esc(listNames(names))}, met ${countQs(2)} vragen, en dan de finale.`][lvl];
  return `<div class="shortbar" style="margin-top:14px"><div class="seg">${['Alles spelen', 'Kort spelen', ...(hasHour() ? ['Eén uur'] : [])].map((t, v) => `<button data-act="short" data-v="${v}" aria-pressed="${lvl === v}">${t}</button>`).join('')}</div><span class="muted" style="font-size:14px">${say} Speelduur ± ${fmtDur(playMinutes(lvl))}.</span></div>`;
}
function reopen() { const s = st(); if (s.qid) putState(Object.assign({}, s, {open: true, phase: 'question', reveal: false, board: false, sol: null, auto: false, timer: newTimer(timerPref)})); }
function addTime(secs) {
  const s = st(), t = s.timer;
  putState(Object.assign({}, s, {timer: t && nowT() < t.end ? {end: t.end + secs * 1000, secs: t.secs + secs} : newTimer(secs)}));
}
const stopTimer = () => putState(Object.assign({}, st(), {timer: null}));
function setStage(id) {
  const s = st(), r = roundById(s.round); if (!r) return;
  const sg = (r.stages || []).find(x => x.id === id); if (!sg) return;
  const cur = s.stage?.id === id;
  putState(Object.assign({}, s, {stage: cur ? null : sg, board: false, timer: null}));
}
function nextQ() {
  const s = st(), r = roundById(s.round); if (!r) return;
  const qs = r.questions || [], i = qs.findIndex(q => q.id === s.qid);
  if (i >= 0 && i < qs.length - 1) openQ(qs[i + 1].id); else endRound();
}
function prevQ() {
  const s = st(), r = roundById(s.round); if (!r) return;
  const qs = r.questions || [], i = qs.findIndex(q => q.id === s.qid);
  if (i > 0) openQ(qs[i - 1].id);
}
function endRound() { closeThen(() => putState(Object.assign({}, st(), {phase: 'review', open: false, board: false, sol: null, timer: null}))); }
const revItem = (r, q, i) => ({id: q.id, num: i + 1, q: q.q || null, e: q.e || null, opts: q.opts || null, show: q.show, pts: q.pts || r.points || 1, goal: q.num ?? null, quote: q.quote || null, owners: q.ownerIds || null, fooled: q.ownerIds ? famFooled(q, S.book || {}) : null});
/* The solution of a closed question at once. After the round only the solutions that were not shown yet come one by one. */
function solve() {
  const s = st(), [r, q] = qById(s.qid); if (!q || s.open || s.phase !== 'question' || r.kind === 'tie') return;
  const b = bookNow(); (b.shown ??= {})[q.id] = 1; putBook(b);
  putState(Object.assign({}, s, {board: false, sol: {round: r.id, kind: r.kind, n: r.questions.length, items: [revItem(r, q, r.questions.indexOf(q))]}}));
}
const solFrom = (items, i) => { const k = (items || []).findIndex((it, j) => j >= i && !S.book?.shown?.[it.id]); return k < 0 ? null : k; };
function reveal(one) {
  const s = st(), r = roundById(s.round); if (!r) return;
  putState(Object.assign({}, s, {phase: 'results', open: false, reveal: true, board: false, rq: one ? solFrom(r.questions, 0) : null,
    rev: {round: r.id, kind: r.kind, items: (r.questions || []).map((q, i) => revItem(r, q, i))}}));
}
function nextSolution() {
  const s = st();
  putState(Object.assign({}, s, {board: false, rq: s.rq != null ? solFrom(s.rev?.items, s.rq + 1) : null}));
}
function computeAwards(b) {
  const rows = computeBoard(b).filter(x => S.teams[x.id]), ids = rows.map(x => x.id), rs = rounds(b);
  const per = id => rows.find(x => x.id === id)?.per || {};
  const best = (vals, low) => {
    const ent = Object.entries(vals).filter(([, v]) => v != null && isFinite(v) && (low || v > 0));
    if (!ent.length) return null;
    const m = low ? Math.min(...ent.map(e => e[1])) : Math.max(...ent.map(e => e[1]));
    return {w: ent.filter(e => e[1] === m).map(e => e[0]), m};
  };
  const out = [];
  const add = (ic, t, d, r, fmt) => { if (r) out.push({ic, t, d, w: r.w, v: fmt(r.m)}); };
  const of = f => Object.fromEntries(ids.map(id => [id, f(id)]));
  const r369 = rs.find(r => r.sub === '369');
  if (r369) add('🧠', 'Slimste Feestmens', `Meeste punten in ${r369.title}`, best(of(id => per(id)[r369.id] || 0)), m => `${m} punten`);
  const acts = rs.filter(r => r.kind === 'act');
  if (acts.length) add('🤸', 'Doe-kampioen', 'Meeste punten in de doe-rondes', best(of(id => acts.reduce((n, r) => n + (per(id)[r.id] || 0), 0))), m => `${m} punten`);
  const fr = rs.find(r => r.sub === 'fam');
  if (fr) add('🤫', 'Beste pokerface', 'Niemand raadde hun antwoord in de vriendenronde', best(of(id => (fr.questions || []).filter(q => q.ownerIds?.includes(id) && famFooled(q, b)).length * 2)), m => `+${m} bonuspunten`);
  add('🃏', 'Jokerkoning', 'Haalde het meeste uit de joker', best(of(id => { const jr = rs.find(r => (b.jokers?.[r.id] || []).includes(id)); return jr ? (per(id)[jr.id] || 0) / 2 : 0; })), m => `+${m} extra punten`);
  const know = rs.filter(r => ['mc', 'tf', 'open'].includes(r.kind) && r.sub !== 'fam');
  add('⚡', 'Snelste vingers', 'Snelst met een juist antwoord', best(of(id => {
    if (isPaper(id)) return null;
    const ts = [];
    for (const r of know) for (const q of r.questions || []) {
      const e = b.q?.[q.id]?.[id], t0 = b.qat?.[q.id], t1 = S.answers[id]?.[q.id]?.t;
      if (e && effOk(e) === true && t0 && t1 && t1 > t0 && t1 - t0 < 600000) ts.push((t1 - t0) / 1000);
    }
    return ts.length >= 3 ? ts.reduce((a, x) => a + x, 0) / ts.length : null;
  }), true), m => `gemiddeld ${m.toFixed(1).replace('.', ',')} seconden`);
  add('🎯', 'Bijna helderziend', 'Dichtst bij op de schiftingsvraag', best(of(id => rows.find(x => x.id === id)?.tie ?? null), true), m => m === 0 ? 'precies juist!' : `${m} ernaast`);
  add('📣', 'Grootste supporters', 'Stuurden de meeste emoji naar de tv', best(of(id => S.answers[id]?.react?.n || 0)), m => `${m} reacties`);
  const got = new Set(out.flatMap(a => a.w));
  const extra = ids.filter(id => !got.has(id)).map(id => {
    const rb = rs.filter(r => r.kind !== 'tie').map(r => [r, per(id)[r.id] || 0]).sort((a, c) => c[1] - a[1])[0];
    return rb && rb[1] > 0 ? {ic: '⭐', t: 'Topronde', w: [id], v: `${rb[0].title}: ${rb[1]} punten`} : {ic: '💪', t: 'Doorzetter', w: [id], v: 'Tot het einde meegespeeld'};
  });
  return {list: out, extra};
}
const showAwards = on => putState(Object.assign({}, st(), {awards: on ? computeAwards(S.book || {}) : null}));
const setBoard = on => putState(Object.assign({}, st(), {board: on}));
const finish = () => closeThen(() => putState(Object.assign({}, st(), {phase: 'end', board: false, open: false, timer: null, stage: null, rv: 0, awards: null, alle: null})));
const toLobby = () => putState({phase: 'lobby', round: null, qid: null, open: false, reveal: false, board: false, timer: null, stage: null, awards: null});
function revealNext(all) {
  const s = st(), rows = boardRows(), n = rows.length;
  let rv = Math.min(n, (s.rv || 0) + 1);
  while (rv < n && rankOf(rows, n - rv - 1) === rankOf(rows, n - rv)) rv++; /* a shared place appears in one go */
  putState(Object.assign({}, s, {rv: all ? n : rv}));
}
function mark(qid, tid) {
  const [r, q] = qById(qid); if (!q) return;
  const b = bookNow(), s = st();
  const live = S.answers[tid]?.[qid]?.v;
  let e = b.q[qid]?.[tid];
  const isOpen = s.open && s.qid === qid;
  if (!e && !isOpen && lateFor(q, tid)) return countLate(qid, tid);
  if (!e || (isOpen && live != null && !sameV(e.v, live))) e = {v: live ?? null, ok: live == null ? false : grade(r, q, live)};
  e.m = effOk(e) === true ? false : true;
  (b.q[qid] ??= {})[tid] = e;
  putBook(b);
}
function setAct(rid, iid, tid, n) { const b = bookNow(); ((b.act[rid] ??= {})[iid] ??= {})[tid] = n; putBookSoon(b); }
function toggleJoker(rid, tid) {
  const b = bookNow(), list = b.jokers[rid] || [], t = S.teams[tid]; if (!t) return;
  const on = jokersOf(b, rid).includes(tid), inBook = !!b.jsnap[rid] || roundById(rid)?.kind === 'act';
  const own = joker => { S.teams = Object.assign({}, S.teams, {[tid]: Object.assign({}, t, {joker})}); write('teams/' + tid, ref => ref.update({joker})); };
  if (on && t.joker === rid) own(null);
  if (!on && !inBook) own(rid);
  if (on || inBook) b.jokers[rid] = on ? list.filter(id => id !== tid) : [...list, tid];
  putBook(b);
}
let paperAt = 0;
async function addPaperTeam() {
  const name = (drafts.pname || '').trim().slice(0, 30);
  if (!name && Date.now() - paperAt < 700) return; /* second half of a double click */
  if (!name || nameTaken(name)) { S.paperMsg = name ? `Er is al een team ‘${name}’. Kies een andere naam.` : 'Geef het team eerst een naam.'; sched(); return; }
  const id = 'papier-' + Math.random().toString(36).slice(2, 10);
  const used = new Set(Object.values(S.teams).map(t => t.emoji));
  const t = {name, emoji: EMOJIS.find(e => !used.has(e)) || '📝', joinedAt: Date.now(), joker: null, paper: true};
  paperAt = Date.now(); drafts.pname = ''; S.paperMsg = null;
  const inp = document.getElementById('pname'); if (inp) inp.value = '';
  S.teams = Object.assign({}, S.teams, {[id]: t}); sched();
  await write('teams/' + id, ref => ref.set(t));
  await write('answers/' + id, ref => ref.set({joined: Date.now()}));
}
function paperAnswer(pid, qid, v) {
  const entry = {v, t: Date.now()};
  S.answers = Object.assign({}, S.answers, {[pid]: Object.assign({}, S.answers[pid], {[qid]: entry})}); sched();
  write('answers/' + pid, async ref => {
    try { await ref.update({[qid]: entry}); }
    catch (e) { if (e?.code === 'invalid_argument') await ref.set(Object.assign({}, S.answers[pid])); else throw e; }
  });
  const s = st();
  if (!(s.open && s.qid === qid)) {
    const [r, q] = qById(qid); if (!q) return;
    const b = bookNow(); (b.q[qid] ??= {})[pid] = {v, ok: grade(r, q, v)}; putBook(b);
  }
}
async function removeTeam(tid) {
  await write('teams/' + tid, ref => ref.delete());
  await write('answers/' + tid, ref => ref.delete());
  const b = bookNow();
  for (const q of Object.values(b.q)) delete q[tid];
  for (const r of Object.values(b.act)) for (const i of Object.values(r)) delete i[tid];
  for (const rid in b.jokers) b.jokers[rid] = b.jokers[rid].filter(id => id !== tid);
  putBook(b);
}
async function resetAll(alsoTeams) {
  const short = lvlOf(S.book); /* a choice, not a result */
  const ids = new Set([...Object.keys(S.answers), ...Object.keys(S.teams)]);
  for (const id of ids) { const fam = !alsoTeams && S.answers[id]?.fam; await write('answers/' + id, ref => fam ? ref.set({fam}) : ref.delete()); }
  if (alsoTeams) for (const id of Object.keys(S.teams)) await write('teams/' + id, ref => ref.delete());
  else for (const id of Object.keys(S.teams)) if (S.teams[id].joker) await write('teams/' + id, ref => ref.update({joker: null}));
  clearTimeout(bookT); bookT = null; S.book = null; bookBase = null; boardSent = ''; forgetTyped();
  await write('game/book', ref => ref.set({q: {}, act: {}, jokers: {}, jsnap: {}, board: [], short, at: Date.now(), ep: Date.now()}));
  await toLobby();
}

/* ---------- team actions ---------- */
function teamAnswer(qid, v) {
  const entry = {v, t: nowT()};
  S.my = Object.assign({}, S.my, {[qid]: entry}); sched();
  return write('answers/' + me, async ref => {
    try { await ref.update({[qid]: entry}); }
    catch (e) { if (e?.code === 'invalid_argument') await ref.set(Object.assign({}, S.my)); else throw e; }
  });
}
async function joinTeam() {
  const name = (drafts.name || '').trim().slice(0, 30);
  if (!name) { S.joinMsg = 'Geef je team eerst een naam.'; sched(); return; }
  if (nameTaken(name, me)) { S.joinMsg = `Er is al een team ‘${name}’. Kies een andere naam.${S.teams[me] ? '' : ' Is dat jullie team op een andere gsm? Gebruik dan de overnamecode hieronder.'}`; sched(); return; }
  let em = drafts.emoji || S.teams[me]?.emoji;
  if (!em || (emojiTaken(em, me) && !emojiTaken(freeEmoji(), me))) em = freeEmoji();
  const t = {name, emoji: em, joinedAt: S.teams[me]?.joinedAt || Date.now(), joker: S.teams[me]?.joker ?? null};
  S.teams = Object.assign({}, S.teams, {[me]: t}); teamEdit = false; S.joinMsg = null; sched();
  try { localStorage.setItem('nj-team-last', name); } catch (e) {}
  try {
    await write('teams/' + me, ref => ref.set(t));
    if (!S.myExists) await write('answers/' + me, ref => ref.set(Object.assign({joined: Date.now()}, S.my)));
  } catch (e) { S.joinMsg = 'Meedoen lukt niet. Vraag de quizmaster om je uit te nodigen als bewerker.'; sched(); }
}
function setJoker(rid) { write('teams/' + me, ref => ref.update({joker: rid})); }
/* What was typed before the jury wiped everything must not be sent again. */
const forgetTyped = () => { const {name, emoji, tcode, pname} = drafts; drafts = {name, emoji, tcode, pname}; clearTimeout(autoT); };
function flushDraft(qid, kind) {
  if (!qid || (kind !== 'open' && kind !== 'tie')) return;
  const d = drafts[qid]; if (d == null || d.trim() === '') return;
  saveText(qid, kind, true);
}
function saveText(qid, kind, force) {
  clearTimeout(autoT);
  const s = st(); if (!force && (!s.open || s.qid !== qid || timeUp(s))) return;
  let v = (drafts[qid] ?? '').trim();
  if (kind === 'tie') {
    if (v === '') return;
    const n = parseNum(v); if (!isFinite(n)) { S.typeMsg = 'Typ één getal, bijvoorbeeld 85.'; sched(); return; }
    v = n;
  } else v = v.slice(0, 120);
  S.typeMsg = null;
  if (v === '' || sameV(S.my?.[qid]?.v, v)) { sched(); return; }
  teamAnswer(qid, v);
}

/* ---------- rendering ---------- */
let rq = 0, lastKey = '';
function sameNode(c, n) {
  if (c.nodeType !== n.nodeType || c.nodeName !== n.nodeName) return false;
  if (c.nodeType !== 1) return true;
  return (c.id || '') === (n.id || '') && (c.getAttribute('data-k') || '') === (n.getAttribute('data-k') || '');
}
function morphChildren(cur, nxt) {
  const a = [...cur.childNodes], b = [...nxt.childNodes];
  for (let i = 0; i < b.length; i++) {
    const n = b[i], c = a[i];
    if (!c) { cur.appendChild(n); continue; }
    if (!sameNode(c, n)) { cur.replaceChild(n, c); continue; }
    if (c.nodeType !== 1) { if (c.nodeValue !== n.nodeValue) c.nodeValue = n.nodeValue; continue; }
    for (const at of [...c.attributes]) if (!n.hasAttribute(at.name) && !(c.tagName === 'DETAILS' && at.name === 'open')) c.removeAttribute(at.name);
    for (const at of [...n.attributes]) if (c.getAttribute(at.name) !== at.value) c.setAttribute(at.name, at.value);
    if (c.type === 'checkbox') c.checked = n.hasAttribute('checked');
    else if (c.tagName === 'INPUT' && c !== document.activeElement) { const v = n.getAttribute('value') ?? ''; if (c.value !== v) c.value = v; }
    morphChildren(c, n);
  }
  for (let i = b.length; i < a.length; i++) a[i].remove();
}
function sched() { if (!rq) rq = setTimeout(() => { rq = 0; render(); }, 16); }
function paint(html, key) {
  const a = document.activeElement;
  const typing = a && app.contains(a) && a.tagName === 'INPUT';
  /* Leave an answer that is being typed alone; every other screen keeps updating around the field. */
  if (typing && (a.dataset.qid || a.dataset.fam) && key === lastKey) {
    const t = document.createElement('template'); t.innerHTML = html;
    for (const el of app.querySelectorAll('[data-live]')) {
      const n = t.content.querySelector(`[data-live="${el.dataset.live}"]`);
      if (n && (n.dataset.sig ? n.dataset.sig !== el.dataset.sig : n.innerHTML !== el.innerHTML)) { el.innerHTML = n.innerHTML; if (n.dataset.sig) el.dataset.sig = n.dataset.sig; }
    }
    return;
  }
  lastKey = key;
  const keep = typing ? {id: a.id, v: a.value, s: a.selectionStart, e: a.selectionEnd} : null;
  const tpl = document.createElement('template'); tpl.innerHTML = html;
  morphChildren(app, tpl.content);
  if (keep?.id) { const n = document.getElementById(keep.id); if (n && n !== a) { n.value = keep.v; n.focus(); try { n.setSelectionRange(keep.s, keep.e); } catch (e) {} } }
}
/* The colours of the round, for tv and phones; the start, the standings and the jury keep the red of the quiz. */
const themeOf = r => window.kqTheme?.(r) || '';
const scene = r => window.kqScene?.(themeOf(r)) || '';
let themeWas = null;
function setTheme() {
  const s = st(), root = document.documentElement;
  const t = connected && s.aftel && mode !== 'jury' && (mode === 'tv' || S.teams[me]) ? 'finale' : !connected || mode === 'jury' || (!s.pub && s.phase !== 'end') || s.phase === 'lobby' || (mode === 'tv' && s.board && s.phase !== 'end') || (mode === 'team' && !S.teams[me]) ? '' : s.phase === 'end' ? 'finale' : themeOf(s.pub);
  if (t === themeWas) return;
  themeWas = t; if (t) root.dataset.theme = t; else delete root.dataset.theme;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim());
}
function render() {
  setTheme();
  if (S.noDb) return paint(msgView('De quiz kon niet laden', 'Herlaad de pagina of open de link opnieuw.'), 'nodb');
  if (!connected) return paint(msgView('Verbinden met de nieuwjaarsquiz…', S.slow ? 'Dit duurt langer dan normaal. Controleer je internetverbinding.' : 'Even geduld, de quiz wordt geladen.'), 'wait');
  if (mode === 'jury') return paint(juryView(), 'jury');
  if (mode === 'tv') return paint(tvView(), 'tv');
  const [html, key] = teamView();
  paint(html, key);
}
const render0 = render;
let tabWas = null;
function juryAfter() {
  if (mode !== 'jury') { tabWas = null; return; }
  if (tabWas && tabWas !== juryTab) scrollTo(0, 0); /* a new screen starts at the top */
  tabWas = juryTab;
  if (modal && !modal.seen) { modal.seen = true; app.querySelector('[data-act=modal-no]')?.focus(); }
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal) { modal = null; sched(); } });
render = function () { render0(); juryAfter(); try { fxAfter(); } catch (e) {} try { famKeep(); boardKeep(); } catch (e) {} try { flyReacts(); preload(); fitPhone(); } catch (e) {} };
function famKeep() {
  if (!owner || mode !== 'jury' || !S.quiz || !S.loaded.book || !S.loaded.state || busy) return;
  const fr = famRaw(); if (!fr) return;
  if (!S.book?.famPrompts?.length) { putBookSoon(bookNow()); return; }
  const s = st();
  if (s.round === fr.id && s.phase === 'intro' && !Object.keys(S.book?.q || {}).some(k => k.startsWith(fr.id + 'q'))) {
    const plan = buildFamPlan(fr);
    if (JSON.stringify(plan) !== JSON.stringify(S.book?.fam?.[fr.id] || [])) {
      const b = bookNow(); (b.fam ??= {})[fr.id] = plan; putBookSoon(b);
      const r = roundById(fr.id); if (r) putState(Object.assign({}, s, {pub: roundPub(r)}));
    }
  }
}
/* Is the phone of this team still there? */
const phoneState = id => isPaper(id) ? 'ok' : window.kqPhone?.(id) || '?';
const offTag = id => { const p = phoneState(id); return p === 'weg' ? '<span class="tag off">⚠ gsm niet verbonden</span>' : p === 'slaapt' ? '<span class="tag">scherm uit</span>' : ''; };
window.kqTell = () => mode === 'tv' ? 'tv' + (!snd.on ? 0 : snd.ctx?.state === 'running' ? 2 : 1) : mode === 'jury' ? 'j' : document.hidden ? '0' : '1';
document.addEventListener('visibilitychange', () => window.kqPing?.());
addEventListener('pagehide', () => window.kqPing?.());
function msgView(t, sub) { return `<div class="wrap"><div class="card"><h2>${esc(t)}</h2><p class="muted" style="margin-top:8px">${esc(sub)}</p></div></div>`; }
function errLine() {
  const nl = window.kqNetLine?.(); if (nl) return nl;
  if (S.writeErr) return `<div class="err">Opslaan lukte niet. Controleer je verbinding; probeer het opnieuw.</div>`;
  if (S.err) return `<div class="err">De verbinding met de quiz viel weg. Herlaad de pagina.</div>`;
  if (S.slow) return `<div class="err">De quiz is nog niet bereikbaar. Wat je ziet kan verouderd zijn.</div>`;
  return '';
}
function modeBar(label) {
  if (!owner) return '';
  const b = (h, t) => `<button data-act="mode" data-v="${h}" aria-pressed="${mode === h}">${t}</button>`;
  return `<header class="bar"><div class="brand">Nieuwjaarsquiz <small>${esc(label)}</small></div><div class="seg">${b('jury', 'Jury')}${b('tv', 'Tv-scherm')}${b('team', 'Test als team')}</div></header>`;
}

/* --- effects --- */
const hashStr = t => { let h = 7; for (const ch of String(t)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
const pickBy = (k, arr) => arr[hashStr(k) % arr.length];
const STAMPS = ['Pennen neer! ✋', 'Rien ne va plus! 🎰', 'Gesloten! 🔒', 'Te laat is te laat! ⏰', 'Klaar is Kees! 🧀', 'Stop! Handen omhoog! 🙌'];
function emojiSpans(e) {
  let parts;
  try { parts = [...new Intl.Segmenter('nl', {granularity: 'grapheme'}).segment(e)].map(x => x.segment); } catch (err) { parts = [e]; }
  return parts.map((g, i) => g.trim() ? `<span class="fx-e" style="animation-delay:${0.15 + i * 0.28}s">${esc(g)}</span>` : esc(g)).join('');
}
function boardTag(rows, i) {
  if (rows.length < 2) return '';
  if (i === 0 && rows[0].total > (rows[1]?.total ?? -1)) return ' <span class="tag fx-wiggle">👑</span>';
  const last = rows.length - 1;
  if (rows.length >= 3 && i === last && rows[last].total < rows[last - 1].total) return ' <span class="tag" title="rode lantaarn">🏮</span>';
  return '';
}
const snd = {
  on: false, ctx: null,
  init() { try { this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)(); if (this.ctx.state === 'suspended') this.ctx.resume(); } catch (e) { this.ctx = null; } },
  toggle() { if (this.on && this.ctx?.state !== 'running') { this.init(); setTimeout(() => { sched(); window.kqPing?.(); }, 300); return; } this.on = !this.on; setTimeout(() => window.kqPing?.(), 300); try { localStorage.setItem('nj-snd', this.on ? '1' : '0'); } catch (e) {} if (this.on) { this.init(); this.ding(); } },
  tone(f, t0, dur, type = 'sine', vol = 0.2, f2) {
    const c = this.ctx; if (!c || !this.on || c.state !== 'running') return;
    try {
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + t0;
      o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
    } catch (e) {}
  },
  ding() { this.tone(880, 0, 0.35); this.tone(1320, 0.12, 0.5); },
  tick() { this.tone(1500, 0, 0.05, 'square', 0.05); },
  clack() { this.tone(180, 0, 0.12, 'square', 0.12, 90); },
  wah() { this.tone(392, 0, 0.32, 'sawtooth', 0.09, 370); this.tone(370, 0.34, 0.32, 'sawtooth', 0.09, 349); this.tone(349, 0.68, 0.9, 'sawtooth', 0.09, 290); },
  whoosh() { this.tone(160, 0, 0.55, 'triangle', 0.14, 900); },
  boing() { this.tone(200, 0, 0.35, 'sine', 0.25, 700); },
  burst() { [660, 880, 1100].forEach((f, i) => this.tone(f, i * 0.07, 0.25, 'triangle', 0.15)); },
  drum() { for (let i = 0; i < 12; i++) this.tone(120 + (i % 2) * 8, i * 0.055, 0.05, 'triangle', 0.12); this.tone(70, 0.7, 0.35, 'sine', 0.3); },
  klok(l) { this.tone(l > 3 ? 660 : 880, 0, 0.3, 'triangle', 0.25); },
  kurk() { this.tone(900, 0, 0.09, 'square', 0.3, 140); this.tone(300, 0.03, 0.2, 'sine', 0.4, 80); },
  klokken() { for (let i = 0; i < 6; i++) for (const [f, v] of [[523, .2], [1047, .1], [1318, .07], [1568, .04]]) this.tone(f, 0.5 + i * 1.1, 2.2, 'sine', v); setTimeout(() => this.fanfare(), 1100); },
  fanfare() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.15, i === 3 ? 1.1 : 0.22, 'triangle', 0.2)); },
};
try { snd.on = localStorage.getItem('nj-snd') !== '0'; } catch (e) {}
document.addEventListener('pointerdown', e => { if (owner && snd.on && !e.target.closest?.('[data-act=snd]')) { snd.init(); if (mode === 'tv') setTimeout(() => { sched(); window.kqPing?.(); }, 300); } });
let fxPrev = null, tickL = null, boardWas = null;
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
function boardMoves() {
  const rows = [...app.querySelectorAll('[data-row]')], was = boardWas;
  boardWas = Object.fromEntries(rows.map((el, i) => [el.dataset.row, {i, t: Number(el.querySelector('[data-pts]').dataset.pts)}]));
  if (calm() || !rows.length) return;
  const step = rows.length > 1 ? rows[1].offsetTop - rows[0].offsetTop : 0;
  rows.forEach((el, i) => {
    const w = was?.[el.dataset.row] || {i, t: 0}, now = boardWas[el.dataset.row].t, bar = el.querySelector('.barfg'), num = el.querySelector('[data-pts]');
    const top = Math.max(1, ...Object.values(boardWas).map(x => x.t));
    bar.animate([{width: Math.min(100, 100 * w.t / top) + '%'}, {width: bar.style.width}], {duration: 1100, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards', delay: 250});
    if (w.i !== i) el.animate([{transform: `translateY(${(w.i - i) * step}px)`}, {transform: 'none'}], {duration: 900, delay: 1350, easing: 'cubic-bezier(.5,0,.2,1.15)', fill: 'backwards'});
    const t0 = performance.now() + 250;
    const run = t => { const f = Math.max(0, Math.min(1, (t - t0) / 1100)); if (!num.isConnected) return; num.textContent = Math.round(w.t + (now - w.t) * f); if (f < 1) requestAnimationFrame(run); };
    if (w.t !== now) requestAnimationFrame(run);
  });
}
function fxAfter() {
  fitTv();
  const s = st(), pub = s.pub || {};
  const jk = Object.keys(S.teams).filter(id => S.teams[id].joker).length;
  const cur = {qid: s.qid || null, open: !!s.open, phase: s.phase, round: s.round || null, rv: s.rv || 0, stage: s.stage?.id || null, rq: s.phase === 'results' ? s.rq ?? null : s.sol ? 'sol-' + s.qid : null, pause: !!s.pause, jk, up: timeUp(s), board: !!s.board, aw: !!s.awards};
  const p = fxPrev; fxPrev = cur;
  if (!p || (mode !== 'tv' && mode !== 'team')) return;
  const newQ = cur.phase === 'question' && cur.open && (cur.qid !== p.qid || !p.open);
  if (mode === 'team') {
    if (newQ) try { navigator.vibrate?.(90); } catch (e) {}
    if (cur.phase === 'question' && p.open && !cur.open && !cur.pause) try { navigator.vibrate?.([60, 60, 60]); } catch (e) {}
    return;
  }
  if (newQ) { snd.ding(); if (pub.sub === '369' && pub.pts > 1) setTimeout(() => snd.burst(), 450); }
  if (cur.pause && !p.pause) { snd.whoosh(); return; }
  if (cur.phase === 'question' && p.open && !cur.open) (p.up ? snd.wah() : snd.clack());
  if ((cur.phase === 'intro' || cur.phase === 'activity') && cur.round !== p.round) snd.whoosh();
  if (cur.stage && cur.stage !== p.stage) snd.whoosh();
  if (cur.jk > p.jk) snd.boing();
  if (cur.board && !p.board) { snd.whoosh(); boardMoves(); }
  if (cur.rq != null && cur.rq !== p.rq) { snd.drum(); setTimeout(() => snd.ding(), 1900); }
  if (cur.phase === 'end' && cur.rv > p.rv) { const R_ = revealState(s); R_.done ? snd.fanfare() : snd.drum(); }
  if (cur.aw && !p.aw) { snd.fanfare(); setTimeout(() => snd.burst(), 900); }
}

/* --- midnight: a countdown over everything else. It stops the clock of the quiz, which goes on afterwards where it was. --- */
const midnight = () => { const d = new Date(nowT()), y = d.getFullYear(); return new Date(d.getMonth() === 0 && d.getDate() === 1 && d.getHours() < 6 ? y : y + 1, 0, 1).getTime(); };
function setAftel(v) {
  if (v === '0') { putState(Object.assign({}, st(), {aftel: null})); return; }
  if (st().open || st().timer) pauseQuiz();
  putState(Object.assign({}, st(), {board: false, aftel: v === 'proef' ? {to: nowT() + 21000, proef: true} : {to: midnight()}}));
}
const aftelLeft = a => Math.ceil((a.to - nowT()) / 1000);
const two = n => String(n).padStart(2, '0');
function aftelParts(l) {
  const d = Math.floor(l / 86400), h = Math.floor(l % 86400 / 3600), m = Math.floor(l % 3600 / 60), s = l % 60;
  return {d, t: d || h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`};
}
const cijfers = t => [...t].map(c => `<span${c === ':' ? ' class="dp"' : ''}>${c}</span>`).join('');
const daysTxt = d => d ? `${d} ${d === 1 ? 'dag' : 'dagen'} en ` : '';
function tvAftel(a) {
  const l = aftelLeft(a);
  if (l <= 0) return ['v-aftel nul', `<div class="val" aria-hidden="true"></div><div class="hoek">${ART.bottle()}</div><div class="nj"><h1>Gelukkig nieuwjaar!</h1><p class="jaar">${ART.year}</p></div>${confetti()}`];
  if (l <= 10) return ['v-aftel tien', `<p class="tel" data-k="tel-${l}">${l}</p>`];
  const p = aftelParts(l);
  return ['v-aftel', `<div class="val" aria-hidden="true"></div><div class="hoek dicht">${ART.bottle()}</div><div class="nj"><h1>${l <= 60 ? 'Glazen vol? Daar gaan we!' : `Nog even tot ${ART.year}`}</h1><p class="wijzer${p.t.length > 7 ? ' langst' : p.t.length > 6 ? ' lang' : ''}" role="timer">${cijfers(p.t)}</p><p class="ds">${p.d ? `en nog ${p.d} ${p.d === 1 ? 'dag' : 'dagen'} erbij` : l <= 60 ? 'Tel straks allemaal mee af van tien.' : 'tot middernacht'}</p></div>`];
}
function teamAftel(a) {
  const l = aftelLeft(a), p = aftelParts(Math.max(0, l));
  return l <= 0 ? `<div class="card aft" data-k="aft-0"><h2>Gelukkig nieuwjaar!</h2><p class="jaar">${ART.year}</p><p class="big">Schol! En veel kussen.</p></div>${confetti()}`
    : `<div class="card aft" data-k="aft-1"><h2>${l <= 10 ? 'Tel mee af!' : `Nog even tot ${ART.year}`}</h2>${p.d ? `<p class="big">${daysTxt(p.d).trim()}</p>` : ''}<p class="wijzer">${l <= 10 ? l : p.t}</p><p class="big">Kijk naar het tv-scherm en hou je glas klaar.</p></div>`;
}
function aftelCard() {
  const s = st(), a = s.aftel, l = Math.ceil((midnight() - nowT()) / 1000), soon = l > 0 && l < 1800, p = aftelParts(Math.max(0, a ? aftelLeft(a) : l));
  if (a) return `<div class="card" data-k="aftel"><h2>🕛 De aftelklok staat op tv</h2><p class="big" style="margin-top:8px">${aftelLeft(a) > 0 ? `Nog <b>${daysTxt(p.d)}${p.t}</b>${a.proef ? ' (proef)' : ' tot middernacht'}. Bij nul knalt de kurk vanzelf.` : 'De kurk is geknald. Gelukkig nieuwjaar!'}</p><div class="ctrl"><button class="btn" data-act="aftel" data-v="0">${s.pause ? 'Aftelklok weghalen' : 'Aftelklok weghalen en verder spelen'}</button></div></div>`;
  return `<div class="card" data-k="aftel"><h3>🕛 Aftelklok naar middernacht</h3><p class="muted" style="margin-top:6px">${soon ? `<b class="bad">Nog ${Math.ceil(l / 60)} ${Math.ceil(l / 60) === 1 ? 'minuut' : 'minuten'} tot middernacht!</b> ` : ''}Zet een grote klok op tv. Om 0.00 uur knalt de kurk. Een open vraag gaat in pauze, zodat je daarna gewoon verder speelt.</p><div class="ctrl"><button class="btn${soon ? '' : ' ghost'} small" data-act="aftel" data-v="1">Aftelklok op tv zetten</button><button class="btn ghost small" data-act="aftel" data-v="proef">Proef: laatste 20 seconden</button></div></div>`;
}
/* Every second a new picture, and on tv the sounds: the last ten seconds, the cork and the bells. */
let aftelL = null;
function aftelTick() {
  const a = S.state?.aftel; if (!a) { aftelL = null; return; }
  const l = Math.max(0, aftelLeft(a)); if (l === aftelL) return;
  const was = aftelL; aftelL = l; sched();
  if (mode === 'tv' && l > 0 && l <= 10) snd.klok(l);
  if (l === 0 && was != null) { if (mode === 'tv') { snd.kurk(); snd.klokken(); } else if (mode === 'team') try { navigator.vibrate?.([120, 60, 120, 60, 300]); } catch (e) {} }
}

/* --- board --- */
function boardHTML(title) {
  const rows = boardRows();
  if (!rows.length) return `<div class="card"><h2>${esc(title)}</h2><p class="empty" style="margin-top:8px">Nog geen teams.</p></div>`;
  const max = Math.max(1, ...rows.map(x => x.total));
  return `<div class="card"><h2>${esc(title)}</h2><div class="tbl-board">${rows.map((x, i) => `
    <div class="brow${x.id === me && mode === 'team' ? ' me' : ''}"><span class="rk">${rankOf(rows, i)}</span>${tLabel(x.id)}<span class="pt">${x.total}</span>
    <div class="barbg"><div class="barfg" style="width:${Math.round(100 * x.total / max)}%"></div></div></div>`).join('')}</div></div>`;
}

/* --- final reveal: from last place up --- */
function revealState(s) {
  const rows = boardRows(), n = rows.length, rv = Math.min(n, s.rv || 0);
  return {rows, n, rv, shown: i => i >= n - rv, done: n > 0 && rv >= n};
}
function tieNote(rows, i) {
  const x = rows[i];
  return rows.some((y, j) => j !== i && y.total === x.total) && x.tie != null ? `schiftingsvraag: ${x.tie} ernaast` : '';
}
function confetti() {
  return `<div class="confetti" aria-hidden="true">${Array.from({length: 48}, (_, i) => `<span class="c${i % 4}" style="left:${(i * 37) % 100}%;animation-delay:${(i % 9) * 0.4}s;animation-duration:${3.2 + (i % 5) * 0.7}s"></span>`).join('')}</div>`;
}
function revealCard(s) {
  const R_ = revealState(s);
  const mine = R_.rows.findIndex(x => x.id === me);
  const msg = R_.done ? winText(R_.rows, ' de nieuwjaarsquiz') : `Nog ${R_.n - R_.rv} ${R_.n - R_.rv === 1 ? 'plaats' : 'plaatsen'} te onthullen…`;
  const max = Math.max(1, ...R_.rows.map(x => x.total));
  return `<div class="card"><h2>${msg}</h2>
    ${mine >= 0 && R_.shown(mine) ? `<p class="winner">Jullie eindigen op ${R_.rows.some((x, i) => i !== mine && rankOf(R_.rows, i) === rankOf(R_.rows, mine)) ? 'een gedeelde plaats' : 'plaats'} ${rankOf(R_.rows, mine)}!</p>` : ''}
    <div class="tbl-board">${R_.rows.map((x, i) => R_.shown(i) ? `
      <div class="brow fx-flip${x.id === me ? ' me' : ''}" data-k="rv-${esc(x.id)}"><span class="rk">${rankOf(R_.rows, i)}</span><span>${tLabel(x.id)}${tieNote(R_.rows, i) ? `<br><small class="muted">${tieNote(R_.rows, i)}</small>` : ''}</span><span class="pt">${x.total}</span>
      <div class="barbg"><div class="barfg" style="width:${Math.round(100 * x.total / max)}%"></div></div></div>` : `
      <div class="brow hidrow" data-k="h-${i}"><span class="rk">${i + 1}</span><span class="tl">???</span><span class="pt muted">?</span></div>`).join('')}</div>
    ${R_.done ? '<p class="muted big" style="margin-top:14px">Bedankt om mee te spelen en een gelukkig nieuwjaar!</p>' : ''}</div>${R_.done ? confetti() : ''}`;
}

/* --- souvenir: the final standings as a picture, made on this device --- */
let photo = null, photoBusy = false;
const photoSig = s => JSON.stringify([boardRows().map(x => [x.id, x.total, tName(x.id)]), s.awards ? 1 : 0]);
function photoCard(s) {
  if (!revealState(s).done) return '';
  const ok = photo && photo.sig === photoSig(s);
  return `<div class="card" data-k="photo"><h2>Een aandenken</h2>${ok ? `<img class="keep" src="${photo.url}" alt="Eindstand van de nieuwjaarsquiz"><div class="ctrl"><button class="btn" data-act="photo-save">${photo.share ? 'Delen of bewaren' : 'Afbeelding bewaren'}</button></div>`
    : `<p class="muted" style="margin-top:8px">${photo?.fail ? 'De afbeelding maken lukte niet. Probeer het opnieuw.' : 'Bewaar de eindstand als afbeelding, bijvoorbeeld voor de groepschat.'}</p><div class="ctrl"><button class="btn" data-act="photo"${photoBusy ? ' disabled' : ''}>${photoBusy ? 'Even geduld…' : 'Afbeelding maken'}</button></div>`}</div>`;
}
async function makePhoto() {
  if (photoBusy) return;
  photoBusy = true; sched();
  const s = st(), sig = photoSig(s), rows = boardRows(), W = 1080, H = 1350;
  try {
    await Promise.all(['400 90px Limelight', '700 40px Jost'].map(f => document.fonts.load(f))).catch(() => {});
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), fit = (t, max, size, font) => { do g.font = font.replace('#', size); while (g.measureText(t).width > max && (size -= 2) > 20); return size; };
    const cut = (t, max) => { if (g.measureText(t).width <= max) return t; while (t && g.measureText(t + '…').width > max) t = [...t].slice(0, -1).join(''); return t + '…'; };
    const box = (x, y, w, h, r, col) => { g.fillStyle = col; g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); g.fill(); };
    g.fillStyle = '#17130F'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 420; i++) { const x = (i * 397.3) % W, y = Math.pow(((i * 211.7) % 1000) / 1000, 3) * 620, z = 3 + i % 6; if (y > 58 && y < 262 && x > 60 && x < W - 60) continue; g.save(); g.translate(x, y); g.rotate(i); g.fillStyle = ['#F6DFA6', '#D9AC55', '#B9832F', '#EDB6A4'][i % 4]; g.fillRect(-z / 2, -z / 3, z, z / 1.5); g.restore(); }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const d = new Date(nowT()), year = d.getFullYear() + (d.getMonth() > 8 ? 1 : 0);
    g.fillStyle = '#F6DDA4'; g.font = '700 38px Jost, sans-serif'; g.fillText('De Grote Vrienden Nieuwjaarsquiz ' + year, W / 2, 92);
    const w = rows.filter((x, i) => rankOf(rows, i) === 1).map(x => tName(x.id)), win = `${listNames(w)} ${w.length > 1 ? 'winnen samen' : 'wint'}!`;
    g.fillStyle = '#FFF8E7'; fit(win, W - 140, 92, '400 #px Limelight, serif'); g.fillText(cut(win, W - 120), W / 2, 196);
    const show = rows.slice(0, 8), h = Math.min(156, Math.floor(740 / show.length) - 16);
    show.forEach((x, i) => {
      const y = 300 + i * (h + 16), rk = rankOf(rows, i), z = Math.min(46, h * .44), m = y + h / 2;
      box(80, y, W - 160, h, 0, '#FFF8E7'); box(80, y, h, h, 0, rk === 1 ? '#EDC265' : '#F6DDA4');
      g.fillStyle = '#17130F'; g.textAlign = 'center'; g.font = `400 ${z * 1.3}px Limelight, serif`; g.fillText(rk, 80 + h / 2, m); g.font = `700 ${z}px Jost, sans-serif`;
      g.textAlign = 'right'; const p = ptsWord(x.total); g.fillText(p, W - 112, m); const pw = g.measureText(p).width;
      g.textAlign = 'left'; const t = `${S.teams[x.id]?.emoji || '🎉'} ${tName(x.id)}`, room = W - 160 - h - pw - 84; fit(t, room, z, '700 #px Jost, sans-serif'); g.fillText(cut(t, room), 80 + h + 28, m);
    });
    if (rows.length > 8) { g.fillStyle = '#FFF8E7'; g.textAlign = 'center'; g.font = '700 32px Jost, sans-serif'; g.fillText(`en nog ${rows.length - 8} teams`, W / 2, 1066); }
    const mine = mode === 'team' && s.awards ? [...(s.awards.list || []), ...(s.awards.extra || [])].find(a => a.w.includes(me)) : null;
    if (mine) { const t = `${mine.ic} Award voor ${tName(me)}: ${mine.t}`; g.fillStyle = '#F6DDA4'; g.textAlign = 'center'; fit(t, W - 140, 36, '700 #px Jost, sans-serif'); g.fillText(cut(t, W - 140), W / 2, rows.length > 8 ? 1112 : 1086); }
    await new Promise(ok => { const im = new Image(); im.onload = () => { g.drawImage(im, 0, H - 196, W, 180); ok(); }; im.onerror = ok; im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(ART.band()); });
    const blob = await new Promise(ok => c.toBlob(ok, 'image/png')); if (!blob) throw new Error('leeg');
    const file = new File([blob], `nieuwjaarsquiz-${year}.png`, {type: 'image/png'});
    if (photo?.url) URL.revokeObjectURL(photo.url);
    photo = {sig, file, url: URL.createObjectURL(blob), share: !!navigator.canShare?.({files: [file]})};
  } catch (e) { photo = {fail: true}; }
  photoBusy = false; sched();
}
async function savePhoto() {
  if (!photo?.file) return;
  if (photo.share) try { await navigator.share({files: [photo.file]}); return; } catch (e) { if (e?.name === 'AbortError') return; photo.share = false; sched(); }
  const a = document.createElement('a'); a.href = photo.url; a.download = photo.file.name; document.body.appendChild(a); a.click(); a.remove();
}

/* --- awards --- */
function awardsCard(A) {
  const nm = ids => ids.map(id => `${esc(S.teams[id]?.emoji || '🎉')} ${esc(tName(id))}`).join(' & ');
  const all = [...(A.list || []), ...(A.extra || [])];
  const mine = all.filter(a => a.w.includes(me));
  return `<div class="card"><h2>De Nieuwjaarsawards</h2>
    ${mode === 'team' && mine.length ? `<p class="winner">Jullie winnen: ${mine.map(a => `${esc(a.ic)} ${esc(a.t)}`).join(', ')}!</p>` : ''}
    <div class="awl">${all.map(a => `<div class="awi${mode === 'team' && a.w.includes(me) ? ' me' : ''}"><span class="ai">${esc(a.ic)}</span><div><b>${esc(a.t)}</b>: ${nm(a.w)}<div class="muted" style="font-size:14px">${esc(a.v)}${a.d ? ' · ' + esc(a.d) : ''}</div></div></div>`).join('')}</div></div>`;
}
function tvAwards(A) {
  const nm = ids => ids.map(id => `${esc(S.teams[id]?.emoji || '🎉')} ${esc(tName(id))}`).join(' & ');
  const all = [...(A.list || []), ...(A.extra || [])];
  return `<h1 class="endt" data-k="awh">De Nieuwjaarsawards</h1><div class="awgrid${all.length > 8 ? ' dense' : ''}" data-k="awg">${all.map((a, i) => `<div class="aw" style="--d:${(0.3 + i * 0.3).toFixed(1)}s"><span class="ai">${esc(a.ic)}</span><span class="at">${esc(a.t)}</span><span class="aw-w">${nm(a.w)}</span><span class="ad">${esc(a.v)}</span></div>`).join('')}</div>`;
}

/* --- reactions --- */
const REACTS = ['😂', '👏', '😱', '🥳'];
let reactLast = 0, reactSent = null;
function reactBar() {
  return `<p class="react-l">Reageer op het tv-scherm</p><div class="react">${REACTS.map(e => `<button data-act="react" data-v="${e}" class="${reactSent === e ? 'sent' : ''}"${reactSent ? ' disabled' : ''} aria-label="Stuur ${e} naar de tv">${e}</button>`).join('')}</div>`;
}
function sendReact(e) {
  const t = Date.now(); if (t - reactLast < 1500 || !me) return;
  reactLast = t; reactSent = e; setTimeout(() => { reactSent = null; sched(); }, 1500);
  const entry = {e, n: (S.my?.react?.n || 0) + 1, at: nowT()};
  S.my = Object.assign({}, S.my, {react: entry}); sched();
  write('answers/' + me, async ref => {
    try { await ref.update({react: entry}); }
    catch (err) { if (err?.code === 'invalid_argument') await ref.set(Object.assign({}, S.my)); else throw err; }
  });
}
const reactSeen = {};
function flyReacts() {
  if (mode !== 'tv') return;
  let box = document.getElementById('kq-fly');
  if (!box) { box = document.createElement('div'); box.id = 'kq-fly'; box.setAttribute('aria-hidden', 'true'); document.body.appendChild(box); }
  const now = nowT();
  for (const [tid, a] of Object.entries(S.answers || {})) {
    const r = a?.react; if (!r || !r.at || !REACTS.includes(r.e)) continue;
    const seen = reactSeen[tid];
    reactSeen[tid] = Math.max(seen || 0, r.at);
    if ((seen && r.at <= seen) || now - r.at > 10000) continue;
    const el = document.createElement('div'); el.className = 'fly';
    el.style.left = (6 + Math.random() * 82) + '%';
    el.style.setProperty('--dx', (Math.random() * 16 - 8) + 'vw');
    el.style.setProperty('--rot', (Math.random() * 40 - 20) + 'deg');
    el.innerHTML = `<span class="fe">${r.e}</span><span class="fn">${esc(tName(tid))}</span>`;
    box.appendChild(el); setTimeout(() => el.remove(), 4400);
    if (snd.on) snd.tone(700 + Math.random() * 500, 0, 0.12, 'sine', 0.08);
  }
}

/* --- team view --- */
function teamView() {
  const s = st(), pub = s.pub || {}, t = me ? S.teams[me] : null;
  if (!me) return [msgView('Meedoen lukt niet', 'Herlaad de pagina of open de link opnieuw.'), 'noid'];
  if (S.readOnly) return [msgView('Je kan nog niet meespelen', 'Herlaad de pagina of open de link opnieuw.'), 'ro'];
  if (!S.loaded.teams && !Object.keys(S.teams).length) return [modeBar('team-test') + msgView('Even geduld…', 'De quiz wordt geladen.') + errLine(), 'load'];
  if (s.phase && s.phase !== 'lobby') teamEdit = false;
  if (!t || teamEdit) return [modeBar('team-test') + joinView(t) + errLine(), 'join'];
  const band = `<div class="tband"><span class="tl"><span class="te">${esc(t.emoji || '🎉')}</span><span>${esc(tName(me))}</span></span>${pub.n ? `<span class="pill">${pub.kind === 'tie' ? 'Finale' : `Ronde ${esc(pub.n)}${pub.num ? ` · vraag ${esc(pub.num)}/${esc(pub.total)}` : ''}`}</span>` : ''}</div>`;
  let body = '', key = s.phase + '|' + (s.rq ?? '') + '|' + (s.qid || '') + '|' + !!s.open + '|' + timeUp(s);
  if (s.aftel) return [modeBar('team-test') + band + `<div class="wrap">${errLine()}${teamAftel(s.aftel)}${reactBar()}</div>`, 'aftel'];
  if (s.board) body += boardHTML(s.phase === 'end' ? 'Eindstand' : 'Tussenstand');
  if (s.pause) body += `<div class="card" data-k="pause"><h2>Even pauze ☕</h2><p class="muted big" style="margin-top:8px">${s.pause.open ? 'De klok staat stil. Straks gaat de vraag verder waar ze gebleven was.' : 'We spelen zo verder. Deze pagina verandert vanzelf.'}</p></div>${famCard(famOpen)}`;
  else if (s.phase === 'lobby' || !S.state) body += teamLobby(t) + famCard(famOpen || true);
  else if (s.phase === 'intro') body += teamIntro(t, pub) + famCard(famOpen || pub.sub === 'fam');
  else if (s.phase === 'activity') body += teamActivity(pub);
  else if (s.phase === 'question') body += teamQuestion(s, pub);
  else if (s.phase === 'review') body += `<div class="card"><p class="eyebrow">Ronde ${esc(pub.n)} · ${esc(pub.title)}</p><h2 style="margin-top:6px">Ronde klaar!</h2><p class="muted big" style="margin-top:8px">De jury kijkt de antwoorden na. Straks zie je hier hoeveel punten jullie scoorden.</p></div>`;
  else if (s.phase === 'results' && s.alle && s.rq == null) body += `<div class="card" data-k="alle-${s.alle.i}"><p class="eyebrow">Alle antwoorden · ${s.alle.i + 1} van ${s.alle.n}</p><h2 style="margin-top:6px">${esc(s.alle.q)}</h2><div class="res">${s.alle.list.filter(x => S.teams[x.t]).map(x => `<div class="resrow"><b style="overflow-wrap:anywhere">“${esc(x.v)}”</b><span class="muted">${esc(S.teams[x.t].emoji || '🎉')} ${esc(tName(x.t))}</span></div>`).join('')}</div></div>`;
  else if (s.phase === 'results') body += teamResults(s) + (s.rq == null ? famCard(famOpen) : '');
  else if (s.phase === 'end') body += (s.awards ? awardsCard(s.awards) : '') + revealCard(s) + photoCard(s);
  if (S.state && s.phase !== 'lobby' && !isPaper(me)) body += reactBar();
  return [modeBar('team-test') + band + `<div class="wrap">${errLine()}${body}</div>`, key + '|' + !!s.board + '|' + !!s.awards + '|' + !!s.pause + '|' + !!s.sol + '|' + (s.alle?.i ?? '')];
}
function joinView(t) {
  if (drafts.name == null && !t && !owner) try { drafts.name = localStorage.getItem('nj-team-last') || ''; } catch (e) {}
  const name = drafts.name ?? t?.name ?? '';
  const em = drafts.emoji ?? t?.emoji ?? freeEmoji();
  return `<div class="wrap${t ? '' : ' strooi'}">${t ? '' : '<h1 class="title"><span>De Grote Vrienden</span> <span>Nieuwjaarsquiz</span></h1>'}<div class="card"><h2>${t ? 'Teamnaam wijzigen' : 'Doe mee!'}</h2>
  <p class="muted" style="margin-top:8px">Eén gsm per team. Kies een naam en een feesticoon.</p>
  <form class="stack" data-form="join" style="margin-top:16px">
    <label for="tname" style="font-weight:800">Teamnaam</label>
    <input id="tname" maxlength="30" autocomplete="off" value="${esc(name)}" placeholder="Bijvoorbeeld De Vuurpijlen">
    <span style="font-weight:800;margin-top:6px">Icoon</span>
    <div class="emojis">${EMOJIS.map(e => `<button type="button" data-act="emoji" data-v="${e}" aria-pressed="${e === em}" aria-label="Icoon ${e}"${emojiTaken(e, me) && EMOJIS.some(x => !emojiTaken(x, me)) ? ' disabled' : ''}>${e}</button>`).join('')}</div>
    <button class="btn wide" type="submit" style="margin-top:10px">${t ? 'Opslaan' : 'Meedoen'}</button>${t ? '<button class="btn ghost wide" type="button" data-act="edit-no">Annuleren</button>' : ''}
    ${S.joinMsg ? `<p class="bad" style="font-weight:700">${esc(S.joinMsg)}</p>` : ''}
  </form></div>${!t && !owner && window.kqTakeover && teamIds().length ? `<div class="card" data-k="take"><h3>Andere gsm voor jullie team?</h3><p class="muted" style="margin-top:6px">Is jullie vorige gsm uitgevallen? Vraag de quizmaster om de overnamecode. Jullie punten en antwoorden blijven behouden.</p>
  <form class="stack" data-form="take" style="margin-top:12px"><label for="tcode" style="font-weight:800">Overnamecode</label><input id="tcode" inputmode="numeric" maxlength="7" autocomplete="off" value="${esc(drafts.tcode || '')}" placeholder="5 cijfers"><button class="btn ghost wide" type="submit">Verder als dat team</button>
  ${S.takeMsg ? `<p class="bad" style="font-weight:700" role="alert">${esc(S.takeMsg)}</p>` : ''}</form></div>` : ''}</div>`;
}
let famDraft = {}, famT = null;
function famLocked() {
  const fid = S.book?.famRound, s = st();
  if (!fid || !(S.book?.fam?.[fid] || []).length) return false;
  return !(s.round === fid && s.phase === 'intro');
}
function famStatus() {
  const saved = S.my?.fam || {};
  const dirty = Object.entries(famDraft).some(([k, v]) => cleanFam(v) !== cleanFam(saved[k]));
  return dirty ? '<span class="doubt">Nog niet bewaard: dat gebeurt vanzelf als je stopt met typen.</span>' : (Object.values(saved).some(v => cleanFam(v)) ? (isSent('fam') ? '<span class="ok">✓ Bewaard</span>' : '<span class="doubt">Versturen… Laat deze pagina nog even open.</span>') : '<span class="muted">Nog niets ingevuld.</span>');
}
function famCard(top) {
  const P = S.book?.famPrompts || [];
  if (!P.length || !me || isPaper(me)) return '';
  const saved = S.my?.fam || {}, n = P.filter(p => cleanFam(saved[p.id])).length;
  const fid = S.book?.famRound;
  if (fid && Object.keys(S.book?.q || {}).some(k => k.startsWith(fid + 'q'))) return '';
  if (famLocked()) return n ? `<div class="card"><p class="eyebrow">Vriendenronde</p><h3 style="margin-top:6px">✓ Jullie antwoorden zijn binnen (${n}/${P.length})</h3><p class="muted" style="margin-top:6px">Ze komen straks terug in de quiz… 🤫</p></div>` : '';
  if (!top && n === P.length) return `<div class="card"><p class="eyebrow">Vriendenronde</p><h3 style="margin-top:6px">✓ Alle vriendenvragen ingevuld</h3><button class="btn ghost small" data-act="famedit" style="margin-top:10px">Antwoorden bekijken of wijzigen</button></div>`;
  return `<div class="card famcard" data-k="famcard"><p class="eyebrow">Vriendenronde · vul alvast in</p><h3 style="margin-top:6px">Over onze vriendengroep ${n === P.length ? '✓' : `(${n}/${P.length})`}</h3><p class="muted" style="margin-top:6px">Later raden de andere teams welk team wat schreef. Raadt niemand jullie antwoord, dan krijgen jullie bonuspunten. Maak het grappig, maar verraad jezelf niet! 🤫</p>
    <form class="stack" data-form="fam" style="margin-top:12px">${P.map(p => `<label for="fam-${esc(p.id)}" style="font-weight:800">${esc(p.q)}</label><input id="fam-${esc(p.id)}" data-fam="${esc(p.id)}" maxlength="90" autocomplete="off" value="${esc(famDraft[p.id] ?? saved[p.id] ?? '')}" placeholder="Typ hier">`).join('')}
    <button class="btn wide" type="submit" style="margin-top:8px">Bewaren</button><p class="status" data-live="famstatus">${famStatus()}</p></form></div>`;
}
let famOpen = false;
function saveFam() {
  clearTimeout(famT);
  if (famLocked() || !me) return;
  const P = S.book?.famPrompts || [];
  const fam = Object.assign({}, S.my?.fam || {});
  for (const p of P) if (famDraft[p.id] != null) fam[p.id] = cleanFam(famDraft[p.id]);
  famDraft = {};
  S.my = Object.assign({}, S.my, {fam}); sched();
  return write('answers/' + me, async ref => {
    try { await ref.update({fam}); }
    catch (e) { if (e?.code === 'invalid_argument') await ref.set(Object.assign({}, S.my)); else throw e; }
  });
}
function teamLobby(t) {
  const others = teamIds();
  return `<div class="card"><h2>Je bent erbij!</h2><p class="muted big" style="margin-top:8px">Wacht tot de quizmaster de eerste ronde start. Deze pagina verandert vanzelf.</p>
    <button class="btn ghost small" data-act="edit" style="margin-top:14px">Naam of icoon wijzigen</button></div>
    <div class="card"><h3>${others.length} ${others.length === 1 ? 'team doet' : 'teams doen'} mee</h3><div class="row" style="margin-top:10px">${others.map(id => `<span class="pill">${esc(S.teams[id].emoji || '🎉')} ${esc(tName(id))}</span>`).join('')}</div></div>`;
}
function jokerUsedIn() {
  const t = S.teams[me]; const b = S.book?.jokers || {};
  for (const [rid, ids] of Object.entries(b)) if ((ids || []).includes(me)) return rid;
  return (t?.joker && !S.book?.jsnap?.[t.joker]) ? t.joker : null;
}
function roundNumById(rid) { const r = (S.book?.rounds || []).find(x => x.id === rid); return r ? r.n : '?'; }
function teamIntro(t, pub) {
  let jk = '';
  if (pub.joker) {
    const used = jokerUsedIn(), later = (S.book?.rounds || []).filter(r => r.joker && r.n > pub.n).map(r => String(r.n));
    if (used === pub.round) jk = `<div class="joker jk"><h3>🃏 Joker ingezet!</h3><p class="muted" style="margin-top:6px">Jullie punten van deze ronde tellen dubbel.</p>${t.joker === pub.round && !(S.book?.jokers?.[pub.round] || []).includes(me) ? '<button class="btn ghost small" data-act="joker" data-v="" style="margin-top:12px">Toch niet</button>' : ''}</div>`;
    else if (used) jk = `<div class="joker"><p class="muted">Jullie joker is al gebruikt in ronde ${esc(roundNumById(used))}.</p></div>`;
    else if (pub.lastJoker) jk = `<div class="joker jk"><h3>🃏 Laatste kans voor jullie joker!</h3><p class="muted" style="margin-top:6px">Dit is de laatste ronde waarin de joker nog kan. Zet hem in, anders gaat hij verloren: de punten van deze ronde tellen dan dubbel.</p><button class="btn gold" data-act="joker" data-v="${esc(pub.round)}" style="margin-top:12px">Joker inzetten voor deze ronde</button></div>`;
    else jk = `<div class="joker jk"><h3>🃏 Joker inzetten?</h3><p class="muted" style="margin-top:6px">Elk team mag één keer een joker inzetten: dan tellen de punten van die ronde dubbel. Kies vóór de eerste vraag.${later.length ? ` Later kan het ook nog in ronde ${esc(listNames(later).replace(/ en (?=[^ ]*$)/, ' of '))}.` : ''}</p><button class="btn gold" data-act="joker" data-v="${esc(pub.round)}" style="margin-top:12px">Joker inzetten voor deze ronde</button></div>`;
  }
  return `<div class="card intro" data-k="in-${esc(pub.round)}"><div class="pscene">${scene(pub)}</div><h2>${esc(pub.title)}</h2><p class="muted big" style="margin-top:8px">${esc(pub.desc)} De eerste vraag komt zo.</p>${jk}</div>`;
}
function teamActivity(pub) {
  const act = S.book?.act?.[pub.round] || {};
  const mine = (pub.items || []).reduce((n, it) => n + Number(act[it.id]?.[me] || 0), 0);
  return `<div class="card"><p class="eyebrow">Ronde ${esc(pub.n)} · Doe-ronde</p><h2 style="margin-top:6px">${esc(pub.emoji)} ${esc(pub.title)}</h2>
    ${st().stage ? (st().stage.type === 'game'
      ? `<div class="joker"><p class="eyebrow">${esc(st().stage.label)}</p><h3 style="margin-top:4px">${esc(st().stage.e)} ${esc(st().stage.title)}</h3><p style="margin-top:6px">${esc(st().stage.desc)}</p><p class="muted" style="margin-top:6px">Nodig: ${esc(st().stage.need)}</p>${st().timer ? `<p style="margin-top:10px">${timerHTML(st().timer)}</p>` : ''}</div>`
      : `<div class="joker"><h3>${esc(st().stage.label)} is bezig</h3><p class="muted" style="margin-top:6px">Raders: niet spieken op het scherm!</p>${st().timer ? `<p style="margin-top:10px">${timerHTML(st().timer)}</p>` : ''}</div>`) : ''}
    <p class="muted big" style="margin-top:8px">Leg de gsm even weg en volg de quizmaster. De jury vult jullie punten in.</p>
    <p class="big" style="margin-top:14px" data-live="actpts">Jullie punten in deze ronde: <b>${mine}</b></p></div>`;
}
function teamQuestion(s, pub) {
  const qid = s.qid, saved = S.my?.[qid]?.v, kind = pub.kind, form = formOf(pub);
  if (s.sol && !s.open) return teamOne(s.sol, 0);
  let head = `<div class="qhead"><span class="eyebrow">Vraag ${esc(pub.num)} van ${esc(pub.total)}</span>${pub.sub === '369' ? `<span class="pill${pub.pts > 1 ? ' gold' : ''}">${pub.pts > 1 ? '3 punten' : '1 punt'}</span>` : ''}${pub.play ? '<span class="pill gold">🎵 Luister goed!</span>' : ''}</div>`;
  if (pub.sub === '369') head += `<div class="glazen" aria-hidden="true">${Array.from({length: pub.total || 0}, (_, i) => ART.glass({v: i < pub.num ? .9 : 0, cls: ((i + 1) % 3 ? '' : 'roze') + (i + 1 === pub.num ? ' nu' : '')})).join('')}</div>`;
  let q = pub.e ? `<p class="qemoji">${esc(pub.e)}</p><p class="muted" style="text-align:center;font-weight:800">${esc(pub.hint)}</p>` : `<p class="qtext">${esc(pub.q)}</p>`;
  const mine = !!pub.quote && normF(S.my?.fam?.[pub.fam]) === normF(pub.quote);
  if (pub.quote) q = `<p class="muted" style="font-weight:800">${esc(pub.q)}</p><p class="qquote">“${esc(pub.quote)}”</p><p class="muted">Welk team schreef dit?</p>`;
  if (mine && s.open && !timeUp(s)) return `<div class="card vr fx-up" data-k="tq-${esc(qid)}">${head}${q}<div class="joker"><h3>🤫 Dit is jullie antwoord!</h3><p class="big" style="margin-top:6px">Hou je pokerface en kijk onschuldig rond. Raadt niemand het, dan krijgen jullie 2 bonuspunten.</p></div></div>`;
  if (kind === 'tie') head = `<div class="qhead"><span class="eyebrow">Schiftingsvraag</span></div>`;
  if (s.open) head += `<div class="clk" data-live="clk" data-sig="${s.timer?.end || 0}">${clockHTML(s.timer)}</div>`;
  if (!s.open || timeUp(s)) {
    return `<div class="card vr fx-shake" data-k="tc-${esc(qid)}">${head}${q}<div class="joker"><h3>${s.open ? 'De tijd is om! ⏰' : pickBy(qid, STAMPS)}</h3><p class="big" style="margin-top:6px">${mine ? '🤫 Dit was jullie eigen antwoord.' : saved != null && saved !== '' ? `Jullie antwoord: <b>${esc(fmtV(kind, pub.opts, saved))}</b>` : '<span class="muted">Jullie gaven geen antwoord.</span>'}</p>${!mine && saved != null && saved !== '' && !s.open ? lateNote(qid, saved) : ''}<p class="muted" style="margin-top:6px">Wacht op de volgende vraag.</p></div></div>`;
  }
  let input = '';
  if (kind === 'mc') input = `<div class="opts${saved != null ? ' picked' : ''}">${(pub.opts || []).map((o, i) => `<button class="opt" data-act="mc" data-v="${i}" aria-pressed="${sameV(saved, i)}">${form === 'masker' ? ART.mask(i) : form === 'coupe' ? ART.glass({t: LET[i]}) : ''}${form === 'coupe' ? '' : `<i class="lt">${LET[i]}</i>`}<span>${esc(o)}</span></button>`).join('')}</div>`;
  else if (kind === 'tf') input = `<div class="opts tf${saved != null ? ' picked' : ''}"><button class="opt ja" data-act="tf" data-v="1" aria-pressed="${saved === true}">${ART.flute()}<span>Waar</span></button><button class="opt nee" data-act="tf" data-v="0" aria-pressed="${saved === false}">${ART.flute('donker')}<span>Niet waar</span></button></div>`;
  else {
    const val = drafts[qid] ?? (saved != null ? String(saved) : '');
    input = `<form class="ansform" data-form="ans"><label for="ans-${esc(qid)}" style="font-weight:800">${kind === 'tie' ? 'Jullie getal' : 'Jullie antwoord'}</label>
      <input id="ans-${esc(qid)}" data-qid="${esc(qid)}" data-kind="${esc(kind)}" value="${esc(val)}" maxlength="120" autocomplete="off" ${kind === 'tie' ? 'inputmode="decimal" placeholder="Bijvoorbeeld 85"' : 'placeholder="Typ hier"'}>
      <button class="btn wide" type="submit">Antwoord versturen</button></form>`;
  }
  return `<div class="card vr f-${form} fx-up" data-k="tq-${esc(qid)}">${head}${q}${input}<p class="status" data-live="status">${statusText(qid, kind, saved)}</p><p class="note">Je kan je antwoord wijzigen tot de jury de vraag sluit.</p></div>`;
}
/* 'Saved' is only true once a server confirmed it. */
const isSent = key => !window.kqSent || !S.my?.[key] || sameV(window.kqSent('answers/' + me)?.[key], S.my[key]);
function sentText(qid, txt) {
  if (isSent(qid)) return `<span class="ok fx-pop" data-k="sv-${esc(txt)}">✓ Opgeslagen: ${esc(txt)}</span>`;
  setTimeout(sched, 1000);
  if (nowT() - (S.my[qid].t || 0) < 3000 && (window.kqOnline?.() ?? true)) return `<span class="muted" data-k="snd-${esc(txt)}">Versturen: ${esc(txt)}…</span>`;
  return `<span class="bad" data-k="uns-${esc(txt)}">⚠ Nog niet verstuurd: ${esc(txt)}. Er is geen verbinding. Laat deze pagina open, we blijven proberen.</span>`;
}
function statusText(qid, kind, saved) {
  if (S.typeMsg) return `<span class="bad">${esc(S.typeMsg)}</span>`;
  const has = saved != null && saved !== '';
  if (kind === 'mc' || kind === 'tf') return has ? sentText(qid, fmtV(kind, st().pub?.opts, saved)) : '<span class="muted">Tik op jullie antwoord.</span>';
  const d = drafts[qid];
  if (d != null && d.trim() !== '' && !sameV(kind === 'tie' ? parseNum(d) : d.trim(), saved)) return '<span class="doubt">Nog niet verstuurd: dat gebeurt vanzelf als je stopt met typen.</span>';
  return has ? sentText(qid, String(saved)) : '<span class="muted">Nog geen antwoord.</span>';
}
function lateNote(qid, saved) {
  if (!isSent(qid)) return '<p class="bad" style="margin-top:6px;font-weight:700" data-k="unsent">⚠ Dit antwoord is nog niet verstuurd: er is geen verbinding.</p>';
  const bq = S.book?.q?.[qid];
  return bq && !sameV(bq[me]?.v, saved) && S.book?.shut === st().shut ? '<p class="doubt" style="margin-top:6px;font-weight:700" data-k="late">⏰ Jullie antwoord kwam te laat binnen. De jury beslist of het nog telt.</p>' : '';
}
/* One solution at a time: the phone waits for the tv and then shows only how this team did. */
function teamOne(rev, i) {
  const it = rev.items[i], e = S.book?.q?.[it.id]?.[me], ok = effOk(e), own = it.owners?.includes(me);
  const [cls, word, sub] = own ? (it.fooled ? ['goed', 'Niemand raadde het!', '+2 punten voor jullie pokerface'] : ['zelf', 'Dit schreven jullie zelf', ''])
    : !e ? ['leeg', 'Geen antwoord', ''] : ok === true ? ['goed', 'Juist!', `+${it.pts} ${it.pts === 1 ? 'punt' : 'punten'}`] : ok === false ? ['leeg', 'Helaas, fout', ''] : ['zelf', 'De jury twijfelt nog', ''];
  return `<div class="card one" data-k="one-${esc(it.id)}"><p class="muted">Vraag ${it.num}</p><p class="qtext">${esc(it.quote ? '“' + it.quote + '”' : (it.e || it.q))}</p>
    <div class="verdict ${cls}">${ART.glass({b: 1})}<p class="vw">${word}</p>${sub ? `<p>${sub}</p>` : ''}</div>
    <div class="after">${e && !own ? `<p>Jullie antwoord: <b>${esc(fmtV(rev.kind, it.opts, e.v) || '(op papier)')}</b></p>` : ''}<p>Juiste antwoord: <b class="ok">${esc(it.show)}</b></p></div></div>`;
}
function teamResults(s) {
  const rev = s.rev || {items: []}, pub = s.pub || {};
  if (s.rq != null && rev.items[s.rq]) return teamOne(s.rev, s.rq);
  if (rev.kind === 'tie') {
    const it = rev.items[0], e = S.book?.q?.[it.id]?.[me];
    const d = e && isFinite(Number(e.v)) ? gap(e.v, it.goal ?? String(it.show).replace(/\D/g, '')) : null;
    return `<div class="card"><p class="eyebrow">Schiftingsvraag</p><h2 style="margin-top:6px">${esc(it.show)}</h2><p class="big" style="margin-top:8px">${e ? `Jullie gokten <b>${esc(e.v)}</b>${d != null ? `: ${d} ernaast.` : '.'}` : 'Jullie gaven geen getal.'}</p></div>`;
  }
  let pts = 0;
  const rows = rev.items.map(it => {
    const e = S.book?.q?.[it.id]?.[me], ok = effOk(e);
    if (ok === true) pts += it.pts;
    let word = !e ? (S.my?.[it.id]?.v != null && S.my[it.id].v !== '' ? '<span class="muted">Te laat binnen</span>' : '<span class="muted">Geen antwoord</span>') : ok === true ? `<span class="ok">Juist · +${it.pts}</span>` : ok === false ? '<span class="bad">Fout</span>' : '<span class="doubt">Nog niet beslist</span>';
    if (it.owners?.includes(me)) { word = it.fooled ? '<span class="ok">Niemand raadde het · +2 🤫</span>' : '<span class="muted">Jullie eigen antwoord</span>'; if (it.fooled) pts += 2; }
    return `<div class="resrow fx-up" style="animation-delay:${0.08 * (it.num - 1)}s"><div class="top"><b>${it.num}. ${esc(it.quote ? '“' + it.quote + '”' : (it.e || it.q))}</b>${word}</div>${e ? `<span class="muted">Jullie: ${esc(fmtV(rev.kind, it.opts, e.v))}</span>` : ''}<span>Juist: <b class="ok">${esc(it.show)}</b></span></div>`;
  }).join('');
  const jk = (S.book?.jokers?.[rev.round] || []).includes(me);
  return `<div class="card"><p class="eyebrow">Ronde ${esc(pub.n)} · ${esc(pub.title)}</p><h2 style="margin-top:6px" class="fx-pop" data-k="pts-${esc(pub.round)}">${jk ? pts * 2 : pts} ${(jk ? pts * 2 : pts) === 1 ? 'punt' : 'punten'}${jk ? ' (joker ×2) 🃏' : ''}${(jk ? pts * 2 : pts) >= rev.items.length * 0.75 ? ' 🔥' : ''}</h2><div class="res">${rows}</div></div>`;
}

/* --- jury view --- */
function juryView() {
  const tabs = [['nu', 'Nu'], ['rondes', 'Rondes'], ['teams', `Teams (${teamIds().length})`], ['scores', 'Scores']];
  let body = '';
  if (S.loaded.quiz && !S.quiz) body = `<div class="err">De antwoordsleutel kon niet geopend worden. Herlaad de pagina en typ de pincode opnieuw.</div>`;
  else if (!S.quiz) body = `<div class="card"><p class="muted">De vragen worden geladen…</p></div>`;
  else if (juryTab === 'rondes') body = juryRounds();
  else if (juryTab === 'teams') body = juryTeams();
  else if (juryTab === 'scores') body = juryScores();
  else body = juryNow();
  const m = modal ? `<div class="modal" role="dialog" aria-modal="true"><div class="card"><h3>${esc(modal.title)}</h3><p class="muted" style="margin-top:8px">${esc(modal.text)}</p><div class="ctrl"><button class="btn" data-act="modal-yes">${esc(modal.yes)}</button><button class="btn ghost" data-act="modal-no">Annuleren</button></div></div></div>` : '';
  const wait = busy && juryTab !== 'nu' ? '<div class="wait" role="status">Even geduld, de laatste antwoorden komen binnen…</div>' : '';
  return modeBar('jurypaneel') + greyOut(`<nav class="tabs">${tabs.map(([k, l]) => `<button data-act="tab" data-v="${k}" aria-pressed="${juryTab === k}">${l}</button>`).join('')}</nav>${st().pub && !['lobby', 'end'].includes(st().phase) ? `<div class="rstrip" data-theme="${themeOf(st().pub)}"></div>` : ''}<div class="jwrap">${errLine()}${body}</div>${wait}${m}`);
}
function nextRoundOf(rid) { const rs = rounds(), i = rs.findIndex(r => r.id === rid); return i >= 0 ? rs[i + 1] || null : rs[0]; }
function roundBtn(r, cls = 'btn') { return r ? `<button class="${cls}" data-act="start" data-v="${r.id}">${r.kind === 'tie' ? 'Start de schiftingsvraag' : `Start ronde ${r.n}: ${esc(r.title)}`}</button>` : ''; }
const finishBtn = cls => `<button class="btn${cls || ''}" data-act="finish">Eindstand tonen</button>`;
const afterRound = nr => nr ? roundBtn(nr) : finishBtn();
function boardToggle() { if (st().phase === 'end') return ''; return `<button class="btn ghost" data-act="board" data-v="${st().board ? 0 : 1}">${st().board ? 'Scorebord verbergen' : 'Scorebord tonen'}</button>`; }
function entryFor(r, q, tid) {
  const s = st(), isOpen = s.open && s.qid === q.id;
  const be = S.book?.q?.[q.id]?.[tid];
  if (!isOpen) return be || null;
  const live = S.answers[tid]?.[q.id]?.v;
  if (be && be.m != null && (live == null || sameV(be.v, live))) return be;
  if (live == null || live === '') return null;
  return {v: live, ok: grade(r, q, live)};
}
/* An answer that came in after the question was locked: the jury sees it and decides. */
function lateFor(q, tid) {
  const s = st(), bq = S.book?.q?.[q.id];
  if (!bq || (s.open && s.qid === q.id) || isPaper(tid) || q.ownerIds?.includes(tid)) return null;
  const a = S.answers[tid]?.[q.id];
  return a && a.v != null && a.v !== '' && !sameV(bq[tid]?.v, a.v) ? a : null;
}
function lateHTML(r, q, tid) {
  const a = lateFor(q, tid); if (!a) return '';
  const shut = S.book?.shuts?.[q.id], after = shut && a.t ? Math.round((a.t - shut) / 1000) : null;
  const when = after == null ? '' : after <= 1 ? ', gekozen vóór het sluiten' : `, gekozen ${after} s na het sluiten`;
  return `<div class="late"><span>⏰ Te laat binnen: <b>${esc(fmtV(r.kind, q.opts, a.v))}</b>${when}</span><button class="btn ghost small" data-act="late" data-q="${esc(q.id)}" data-t="${esc(tid)}">Toch meetellen</button></div>`;
}
function countLate(qid, tid) {
  const [r, q] = qById(qid), a = q && lateFor(q, tid); if (!a) return;
  const b = bookNow(); (b.q[qid] ??= {})[tid] = {v: a.v, ok: grade(r, q, a.v)}; putBook(b);
}
function markBtn(qid, tid, e, kind, opts, label) {
  const ok = effOk(e);
  const cls = !e ? 'none' : ok === true ? 'ok' : ok === false ? 'bad' : 'doubt';
  const word = !e ? 'geen antwoord' : ok === true ? 'juist' : ok === false ? 'fout' : 'twijfel';
  if (label) return `<button class="chip ${cls}" data-act="mark" data-q="${esc(qid)}" data-t="${esc(tid)}" aria-label="${esc(tName(tid))}: ${word}, tik om te wijzigen">${esc(S.teams[tid]?.emoji || '')} ${esc(tName(tid))} <span class="cv">${e ? esc(fmtV(kind, opts, e.v) || '(op papier)') : '—'}</span> <span class="${cls === 'none' ? 'muted' : cls}">${word}</span></button>`;
  return `<button class="mark ${cls}" data-act="mark" data-q="${esc(qid)}" data-t="${esc(tid)}">${word}</button>`;
}
function answersBlock(r, q) {
  const ids = teamIds();
  if (!ids.length) return '<p class="empty" style="margin-top:12px">Nog geen teams.</p>';
  const phones = ids.filter(id => !isPaper(id));
  const n = phones.filter(id => S.answers[id]?.[q.id]?.v != null).length;
  return `<p class="muted" style="margin-top:14px;font-weight:700">${n} van ${phones.length} gsm-teams hebben geantwoord. Tik op een beoordeling om ze om te draaien.</p><div class="alist">${ids.map(id => {
    const e = entryFor(r, q, id), paper = isPaper(id), cur = S.answers[id]?.[q.id]?.v;
    let pin = '';
    if (paper && r.kind === 'mc') pin = `<div class="pans">${(q.opts || []).map((o, k) => `<button data-act="pans" data-t="${esc(id)}" data-q="${esc(q.id)}" data-v="${k}" aria-pressed="${sameV(cur, k)}" aria-label="${LET[k]}: ${esc(o)}">${LET[k]}</button>`).join('')}</div>`;
    if (paper && r.kind === 'tf') pin = `<div class="pans"><button data-act="pans" data-t="${esc(id)}" data-q="${esc(q.id)}" data-v="true" aria-pressed="${cur === true}">Waar</button><button data-act="pans" data-t="${esc(id)}" data-q="${esc(q.id)}" data-v="false" aria-pressed="${cur === false}">Niet waar</button></div>`;
    if (paper && r.kind === 'tie') pin = `<div class="pans"><input class="pnum" id="pt-${esc(id)}" data-paper="${esc(id)}" data-q="${esc(q.id)}" inputmode="decimal" value="${esc(S.numMsg?.id === id ? S.numMsg.v : cur ?? '')}" aria-label="Getal van ${esc(tName(id))}" placeholder="Getal">${S.numMsg?.id === id ? '<span class="bad" role="alert">Typ één getal, bijvoorbeeld 85.</span>' : ''}</div>`;
    if (paper && r.kind === 'open') pin = '<div class="v">Op papier: tik op de beoordeling.</div>';
    return `<div class="arow"><div>${tLabel(id)}${paper ? '<span class="tag">papier</span>' : offTag(id)}<div class="v">${e ? esc(fmtV(r.kind, q.opts, e.v) || 'Geen antwoord, wel punt gegeven') : '<span class="empty">nog niets</span>'}</div>${pin}${lateHTML(r, q, id)}</div>${r.kind === 'tie' ? (e && e.v != null ? `<span class="pill">${isFinite(Number(e.v)) ? gap(e.v, q.num) + ' ernaast' : '?'}</span>` : '') : markBtn(q.id, id, e, r.kind, q.opts)}</div>`;
  }).join('')}</div>`;
}
function timerCtrl(s) {
  return `<div class="row" style="margin-top:14px"><span class="muted" style="font-weight:800">Timer per vraag:</span><div class="seg">${TIMERS.map(t => `<button data-act="tpref" data-v="${t}" aria-pressed="${timerPref === t}">${t ? t + ' s' : 'Uit'}</button>`).join('')}</div>
    ${s.open && s.timer ? '<button class="btn ghost small" data-act="tadd" data-v="15">+15 s</button><button class="btn ghost small" data-act="tstop">Timer stoppen</button>' : ''}</div>
    ${['mc', 'tf'].includes(s.pub?.kind) ? `<label class="check"><input type="checkbox" data-pref="auto"${(s.open ? s.auto : autoPref) ? ' checked' : ''}> Sluit vanzelf zodra elk team gekozen heeft${s.open && !s.auto && autoPref ? ' (nu uit: deze vraag is opnieuw geopend)' : ''}</label>` : ''}`;
}
/* Before the start: everything the quizmaster has to know at a glance. */
function startCheck(ids) {
  const [on, all] = window.kqServers?.() || [0, 0], tvs = window.kqTvs?.() || [], off = ids.filter(id => phoneState(id) === 'weg'), snds = tvs.map(t => Number(t[2]));
  const row = (ok, t, d) => `<li class="${ok === true ? 'y' : ok === false ? 'n' : 'm'}"><span aria-hidden="true">${ok === true ? '✓' : ok === false ? '!' : '–'}</span><div><b>${t}</b>${d ? `<br><span class="muted">${d}</span>` : ''}</div></li>`;
  return `<div class="card check-card" data-k="check"><h2>Alles klaar?</h2><ul class="checks">
    ${row(on > 0, on ? `Verbonden met ${on} van ${all} servers` : 'Geen verbinding met de servers', on > 1 ? '' : on ? 'Eén server volstaat, maar er is geen reserve als die uitvalt.' : 'Controleer de wifi van dit toestel.')}
    ${row(ids.length ? !off.length : null, ids.length ? `${ids.length} ${ids.length === 1 ? 'team' : 'teams'} aangemeld` : 'Nog geen teams', off.length ? `Gsm niet verbonden: ${esc(listNames(off.map(tName)))}. Laat dat team de pagina opnieuw openen.` : ids.length ? '' : 'Laat ze de QR-code op het tv-scherm scannen.')}
    ${row(tvs.length ? true : null, tvs.length ? 'Tv-scherm staat open' : 'Tv-scherm nog niet geopend', tvs.length ? '' : 'Open het in een tweede venster of op een ander toestel. Wissel je op dit toestel zelf naar Tv-scherm, dan mag je dit negeren.')}
    ${tvs.length ? row(snds.includes(2) ? true : false, snds.includes(2) ? 'Geluid op tv staat aan' : snds.includes(1) ? 'Geluid op tv wacht op een klik' : 'Geluid op tv staat uit', snds.includes(2) ? '' : snds.includes(1) ? 'Klik één keer op het tv-scherm.' : 'Klik op ‘Geluid uit’ onderaan het tv-scherm.') : ''}
    ${navigator.wakeLock ? '' : row(false, 'Dit scherm kan in slaap vallen', 'Zet de automatische vergrendeling uit voor je begint.')}
    ${rounds().some(x => songsOf(x).length) ? row(null, `Muziek voor ronde ${esc(listNames(rounds().filter(x => songsOf(x).length).map(x => String(x.n))))}`, `Zoek deze nummers vooraf op, op een ander toestel dan de tv: ${esc(listNames(rounds().flatMap(songsOf)))}.`) : ''}
    ${row(null, 'Reserve op papier', '<a class="lnk" href="vragen.html#afdrukken" target="_blank" rel="noopener">Druk de quiz af</a> of bewaar ze als pdf. Zo kan je verder als het internet uitvalt.')}
    ${row(true, `Speelduur ± ${fmtDur(playMinutes(lvlOf(S.book)))}`, 'Je kan na elke ronde stoppen met ‘Naar de finale’.')}
    </ul>${shortBar()}</div>`;
}
const PAUSE = '<button class="btn ghost" data-act="pause">Pauze</button>';
/* The countdown stands on top when it runs or when midnight is near, else at the bottom. */
function juryNow() {
  const s = st(), l = (midnight() - nowT()) / 1000, card = busy || !S.loaded.state ? '' : aftelCard();
  return s.aftel || (l > 0 && l < 1800) ? card + juryStep() : juryStep() + card;
}
function juryStep() {
  const s = st(), r = roundById(s.round);
  const ids = teamIds();
  if (busy) return `<div class="card"><h2>Even geduld…</h2><p class="muted big" style="margin-top:8px">De vraag is gesloten. De laatste antwoorden die nog getypt werden, komen binnen.</p></div>`;
  if (s.pause) return `<div class="card"><h2>Pauze</h2><p class="muted big" style="margin-top:8px">${s.pause.open ? `De vraag is verborgen op tv en gsm${s.pause.left ? ` en de klok staat stil op ${Math.ceil(s.pause.left)} s` : ''}. Antwoorden die er al zijn, blijven staan.` : 'Op tv en gsm staat ‘Even pauze’.'}</p><div class="ctrl"><button class="btn" data-act="resume">Verder spelen</button>${boardToggle()}</div></div>`;
  if (!S.state || s.phase === 'lobby') {
    return `<div class="card"><p class="eyebrow">Klaar om te beginnen</p><h2 style="margin-top:6px">${ids.length} ${ids.length === 1 ? 'team is' : 'teams zijn'} aangemeld</h2>
      <div class="row" style="margin-top:12px">${ids.map(id => `<span class="pill">${esc(S.teams[id].emoji || '🎉')} ${esc(tName(id))}</span>`).join('') || '<span class="empty">Nog geen teams. Kijk bij Teams hoe je ze uitnodigt.</span>'}</div>
      <div class="ctrl">${roundBtn(rounds()[0])}${boardToggle()}${rounds().some(x => isPlayed(x)) ? finishBtn(' ghost') : ''}</div>${famJuryInfo()}</div>${startCheck(ids)}${window.kqInvite?.() || ''}`;
  }
  if (!r && s.phase !== 'end') return `<div class="card"><p>Onbekende ronde.</p><div class="ctrl"><button class="btn" data-act="lobby">Terug naar het begin</button></div></div>`;
  const head = !r ? '' : `<p class="eyebrow">Ronde ${esc(r.n)} · ${esc(r.format)}</p><h2 style="margin-top:6px">${esc(r.emoji)} ${esc(r.title)}</h2>`;
  if (s.phase === 'intro' && r.sub === 'fam') {
    const ok = r.questions.length;
    return `<div class="card">${head}<p class="muted" style="margin-top:8px">${esc(r.desc)}</p>${famJuryInfo()}
      ${ok ? `<p style="margin-top:10px"><b>${ok} ${ok === 1 ? 'vraag' : 'vragen'} klaar.</b> <span class="muted">Teams die nu nog invullen, komen er vanzelf bij tot je de eerste vraag opent.</span></p>` : '<p class="bad" style="margin-top:10px;font-weight:700">Nog geen antwoorden. Vraag de teams om de vriendenvragen op hun gsm in te vullen; de ronde vult zich vanzelf.</p>'}
      <div class="ctrl">${ok ? `<button class="btn" data-act="open" data-v="${r.questions[0].id}">Vraag 1 openen</button>` : roundBtn(nextRoundOf(r.id), 'btn ghost')}${boardToggle()}${PAUSE}</div>${ok ? '' : '<p class="note">Vult niemand iets in? Sla de ronde dan over met de knop hierboven.</p>'}${shortBar()}</div>`;
  }
  if (s.phase === 'intro') {
    const jk = jokersOf(S.book, r.id).filter(id => S.teams[id]);
    return `<div class="card">${head}<p class="muted" style="margin-top:8px">${r.joker ? 'De teams kunnen nu hun joker inzetten.' : ''}</p>
      ${r.joker ? `<p style="margin-top:8px"><b>Joker gekozen:</b> ${jk.length ? jk.map(id => esc(tName(id))).join(', ') : '<span class="muted">nog niemand</span>'}</p>` : ''}
      ${songsOf(r).length ? `<div class="joker"><h3>🎵 Leg deze muziek klaar</h3><p style="margin-top:6px">${esc(listNames(songsOf(r)))}</p><p class="note">Bij de juiste vraag zie je hier wat je moet afspelen. Gebruik een ander toestel dan de tv.</p></div>` : ''}
      <div class="ctrl"><button class="btn" data-act="open" data-v="${r.questions[0].id}">${r.kind === 'tie' ? 'Vraag openen' : 'Vraag 1 openen'}</button>${boardToggle()}${PAUSE}</div>${r.kind === 'tie' ? '' : shortBar()}</div>`;
  }
  if (s.phase === 'activity') {
    const act = S.book?.act?.[r.id] || {};
    const nr = nextRoundOf(r.id);
    const stages = r.stages || [];
    return `<div class="card">${head}
      ${stages.length ? `<div class="joker"><h3>Op het tv-scherm</h3><p class="muted" style="margin-top:4px">Tik op een ${r.id === 'r3' ? 'beurt' : 'spel'} om het op tv te tonen, en start dan de timer.</p>
        <div class="stagebtns">${stages.map(sg => `<button class="btn small ghost" data-act="stage" data-v="${esc(sg.id)}" aria-pressed="${s.stage?.id === sg.id}">${esc(sg.label)}${sg.title ? ' · ' + esc(sg.title) : ''}</button>`).join('')}</div>
        <div class="row" style="margin-top:12px">${s.stage ? `<button class="btn gold small" data-act="tstart" data-v="60">Start 60 s</button>${s.timer ? '<button class="btn ghost small" data-act="tstop">Timer stoppen</button>' : ''}${timerHTML(s.timer)}` : '<span class="muted">Kies eerst wat er op tv komt.</span>'}</div></div>` : ''}
      <p class="muted" style="margin-top:14px">Vul per team de punten in. Ze tellen meteen mee.</p>
      ${r.items.map(it => `<div style="margin-top:14px"><h3>${esc(it.label)}</h3>${ids.map(id => `<div class="steprow">${tLabel(id)}<div class="steps">${Array.from({length: it.max + 1}, (_, n) => `<button data-act="act" data-r="${r.id}" data-i="${it.id}" data-t="${esc(id)}" data-v="${n}" aria-pressed="${Number(act[it.id]?.[id] || 0) === n}">${n}</button>`).join('')}</div></div>`).join('') || '<p class="empty">Nog geen teams.</p>'}</div>`).join('')}
      <div class="ctrl">${afterRound(nr)}${boardToggle()}${PAUSE}</div>${isPlayed(r) ? paceBar(r) : ''}</div>`;
  }
  if (s.phase === 'question') {
    const q = r.questions.find(x => x.id === s.qid);
    if (!q) return `<div class="card">${head}<p class="muted big" style="margin-top:8px">Deze vraag zit niet meer in de ronde.</p><div class="ctrl"><button class="btn" data-act="next">Ronde afsluiten</button></div></div>`;
    const i = r.questions.indexOf(q), last = i === r.questions.length - 1;
    return `<div class="card"><div class="qhead"><span class="eyebrow">${r.kind === 'tie' ? 'Finale · Schiftingsvraag' : `Ronde ${esc(r.n)} · vraag ${i + 1} van ${r.questions.length}`}</span><span class="row"><span class="pill${s.open ? ' red' : ''}">${s.open ? 'Teams kunnen antwoorden' : s.sol ? 'Oplossing staat op tv' : 'Gesloten'}</span>${s.open ? timerHTML(s.timer) : ''}</span></div>
      <p class="qtext">${q.e ? esc(q.e) + ' <span class="muted" style="font-size:18px">' + esc(q.hint) + '</span>' : esc(q.q)}</p>
      <p class="answer">Antwoord: ${esc(q.show)}${q.pts > 1 ? ' · 3 punten' : ''}</p>${s.sol ? '' : songBox(q)}
      <div class="ctrl"><button class="btn" data-act="next">${last ? (r.kind === 'tie' ? 'Afsluiten' : 'Ronde afsluiten') : 'Volgende vraag'}</button>
      ${s.open ? '<button class="btn ghost" data-act="lock">Sluiten</button>' : s.sol ? '' : `${r.kind === 'tie' ? '' : '<button class="btn ghost" data-act="solve">Oplossing nu tonen</button>'}<button class="btn ghost" data-act="reopen">Heropenen</button>`}
      ${i > 0 ? '<button class="btn ghost" data-act="prev">Vorige</button>' : ''}${s.board ? boardToggle() : ''}${PAUSE}</div>
      ${timerCtrl(s)}
      ${answersBlock(r, q)}</div>`;
  }
  if (s.phase === 'review' || s.phase === 'results') {
    const nr = nextRoundOf(r.id);
    let doubts = 0, lates = 0, list = '';
    for (const q of r.questions) {
      const chips = ids.map(id => { const e = S.book?.q?.[q.id]?.[id]; if (r.kind !== 'tie' && e && effOk(e) === null) doubts++; return {id, e}; });
      const late = ids.map(id => lateHTML(r, q, id)).map((h, k) => h ? h.replace('Te laat binnen:', 'Te laat van ' + esc(tName(ids[k])) + ':') : '').filter(Boolean);
      lates += late.length;
      const show = late.length || r.kind === 'tie' || showAllRev || chips.some(c => c.e && effOk(c.e) === null);
      if (!show) continue;
      list += `<div class="qrev"><div><b>${r.questions.indexOf(q) + 1}. ${esc(q.e || q.q)}</b><div class="answer" style="font-size:15px;margin-top:2px">${esc(q.show)}</div></div><div class="chips">${r.kind === 'tie'
        ? chips.map(c => `<span class="chip">${esc(tName(c.id))} <span class="cv">${c.e ? esc(c.e.v) + ' · ' + gap(c.e.v, q.num) + ' ernaast' : '—'}</span></span>`).join('')
        : chips.map(c => markBtn(q.id, c.id, c.e, r.kind, q.opts, true)).join('')}</div>${late.join('')}</div>`;
    }
    const pts = computeBoard(S.book || {});
    const ptsRow = r.kind === 'tie' ? '' : `<div class="row" style="margin-top:12px">${pts.map(x => `<span class="pill">${esc(tName(x.id))}: ${x.per[r.id] ?? 0}${jokersOf(S.book, r.id).includes(x.id) ? ' (joker)' : ''}</span>`).join('')}</div>`;
    const primary = s.phase === 'review'
      ? (r.kind === 'tie' ? '<button class="btn" data-act="reveal">Oplossing tonen</button>'
        : solFrom(r.questions, 0) == null ? '<button class="btn" data-act="reveal">Punten van de ronde tonen</button>'
        : `<button class="btn" data-act="reveal1">${r.questions.some(q => S.book?.shown?.[q.id]) ? 'Overige oplossingen' : 'Oplossingen'} één voor één tonen</button><button class="btn ghost" data-act="reveal">Alles meteen tonen</button>`)
      : s.rq != null ? `<button class="btn" data-act="rnext">${solFrom(s.rev?.items, s.rq + 1) != null ? `Oplossing ${solFrom(s.rev.items, s.rq + 1) + 1} tonen` : 'Punten van de ronde tonen'}</button><button class="btn ghost" data-act="rall">Alles meteen tonen</button>`
      : r.kind === 'tie' ? finishBtn()
      : r.sub === 'fam' && s.alle ? `<button class="btn" data-act="alle" data-v="${s.alle.i + 1}">${s.alle.i + 1 < s.alle.n ? `Antwoorden op vraag ${s.alle.i + 2} tonen` : 'Terug naar de punten'}</button>`
      : r.sub === 'fam' && famAnswered().length ? `<button class="btn" data-act="alle" data-v="0">Toon wie wat schreef</button>${afterRound(nr).replace('class="btn"', 'class="btn ghost"')}` : afterRound(nr);
    return `<div class="card">${head}<p class="big" style="margin-top:8px">${s.phase === 'review' ? (doubts ? `<span class="doubt">${doubts} twijfelgeval${doubts > 1 ? 'len' : ''}</span>: tik op juist of fout. Wat je niet beslist, telt niet.` : lates ? '' : 'Alles is nagekeken.') + (lates ? ` <span class="doubt">${lates} te laat ${lates > 1 ? 'binnengekomen antwoorden' : 'binnengekomen antwoord'}</span>: jij beslist of het telt.` : '') : s.alle ? `Op tv staan alle antwoorden op vraag ${s.alle.i + 1} van ${s.alle.n}, met de naam van het team erbij: <b>${esc(s.alle.q)}</b>` : s.rq != null ? `Op tv: oplossing ${s.rq + 1} van ${r.questions.length}, <b>${esc(r.questions[s.rq]?.show)}</b>` : 'De teams zien nu hun antwoorden en punten.'}</p>
      ${ptsRow}
      <div class="ctrl">${primary}${boardToggle()}${PAUSE}${r.kind === 'tie' ? '' : `<button class="btn ghost" data-act="showall">${showAllRev ? 'Alleen twijfels' : 'Alle antwoorden'}</button>`}</div>${s.phase === 'results' && s.rq == null ? paceBar(r) : ''}
      <div class="stack" style="margin-top:14px">${list || '<p class="empty">Geen twijfelgevallen. Tik op ‘Alle antwoorden’ om alles na te kijken.</p>'}</div></div>`;
  }
  if (s.phase === 'end') {
    const R_ = revealState(s);
    const nextPlace = R_.done ? 0 : rankOf(R_.rows, R_.n - R_.rv - 1);
    return `<div class="card"><h2>Eindstand onthullen</h2><p class="muted big" style="margin-top:8px">${R_.done ? 'Iedereen ziet nu het volledige klassement.' : `${R_.rv} van ${R_.n} plaatsen onthuld. Op tv en de gsm’s verschijnt telkens één plaats, van laatste naar eerste.`}</p>
      <div class="ctrl">${R_.done ? (s.awards ? '<button class="btn ghost" data-act="awards" data-v="0">Eindstand weer tonen</button>' : '<button class="btn" data-act="awards" data-v="1">🎁 Nieuwjaarsawards tonen</button>') : `<button class="btn" data-act="rv" data-v="1">Onthul plaats ${nextPlace}</button><button class="btn ghost" data-act="rv" data-v="all">Alles tonen</button>`}<button class="btn ghost" data-act="lobby">Terug naar het begin</button></div>${R_.done && !s.awards ? '<p class="muted" style="margin-top:10px">Na de eindstand: de Nieuwjaarsawards zetten elk team even in de bloemetjes, ook wie niet won.</p>' : ''}</div>` + (s.awards ? awardsCard(s.awards) : '') + photoCard(s) + boardHTML('Volledige eindstand (alleen voor jou)');
  }
  return '';
}
function roundStatus(r) {
  if (r.kind === 'act') { const a = S.book?.act?.[r.id]; return a && Object.keys(a).length ? 'punten ingevuld' : 'nog niet gespeeld'; }
  const done = r.questions.filter(q => S.book?.q?.[q.id]).length;
  return done ? `${done} van ${r.questions.length} vragen gespeeld` : 'nog niet gespeeld';
}
function famJuryInfo() {
  const P = famRaw()?.prompts || []; if (!P.length) return '';
  const phones = teamIds().filter(id => !isPaper(id));
  const n = id => P.filter(p => cleanFam(S.answers[id]?.fam?.[p.id])).length;
  const done = phones.filter(id => n(id) > 0).length;
  return `<div class="joker" style="margin-top:14px"><h3>🙌 Vriendenronde: ${done} van ${phones.length} teams vulden in</h3><div class="row" style="margin-top:8px">${phones.map(id => `<span class="pill">${esc(S.teams[id].emoji || '🎉')} ${esc(tName(id))}: ${n(id)}/${P.length}</span>`).join('') || '<span class="muted">Nog geen gsm-teams.</span>'}</div></div>`;
}
function juryRounds() {
  const s = st();
  return `<div class="card" style="margin-bottom:14px"><h3>Speelduur</h3>${shortBar()}</div><div class="rlist">${rounds().map(r => {
    const cur = s.round === r.id;
    return `<div class="rcard${cur ? ' cur' : ''}"><div class="qhead"><div><p class="eyebrow">${r.kind === 'tie' ? 'Finale' : `Ronde ${r.n} · ${esc(r.format)}`}</p><h3 style="margin-top:4px"><i class="rdot" data-theme="${themeOf(r)}"></i>${esc(r.emoji)} ${esc(r.title)}</h3><p class="muted" style="font-size:14px">${roundStatus(r)}${r.kind === 'tie' ? '' : `, ± ${fmtDur(roundMinutes(rawOf(r), lvlOf(S.book)), 5)}`}</p></div>
      <button class="btn small${cur ? ' ghost' : ''}" data-act="start" data-v="${r.id}">${cur ? 'Opnieuw starten' : 'Start'}</button></div>
      ${cur && r.questions ? `<div class="qlist">${r.questions.map((q, i) => `<button class="qitem${s.qid === q.id ? ' cur' : ''}" data-act="open" data-v="${q.id}"><span class="n">${i + 1}</span><span>${esc(q.e || q.q)}</span><span class="muted" style="font-size:13px">${S.book?.q?.[q.id] ? 'gespeeld' : 'open'}</span></button>`).join('')}</div>` : ''}</div>`;
  }).join('')}</div>`;
}
function juryTeams() {
  const ids = teamIds();
  return `${window.kqInvite?.() || ''}
    <div class="card"><h2>Team zonder gsm</h2><p class="muted" style="margin-top:8px">Voor wie geen gsm heeft. Dat team schrijft zijn antwoorden op papier of zegt ze; jij duidt ze aan in het jurypaneel.</p>
      <form class="row" data-form="paper" style="margin-top:12px"><input id="pname" maxlength="30" autocomplete="off" placeholder="Bijvoorbeeld Oma en opa" value="${esc(drafts.pname || '')}" style="flex:1;min-width:180px" aria-label="Naam van het team zonder gsm"><button class="btn small" type="submit">Toevoegen</button></form>
      ${S.paperMsg ? `<p class="bad" style="font-weight:700;margin-top:8px">${esc(S.paperMsg)}</p>` : ''}</div>
    <div class="card"><h2>${ids.length} ${ids.length === 1 ? 'team' : 'teams'}</h2><div class="alist">${ids.map(id => `<div class="arow"><div>${tLabel(id)}${isPaper(id) ? '<span class="tag">papier</span>' : offTag(id) || (phoneState(id) === 'ok' ? '<span class="tag on">verbonden</span>' : '')}<div class="v">${id === me ? 'jouw testteam · ' : ''}${S.teams[id].joker ? 'joker: ronde ' + esc(roundById(S.teams[id].joker)?.n ?? '?') : 'joker nog niet gebruikt'}${!isPaper(id) && famRaw() ? ` · vriendenvragen ${(famRaw().prompts || []).filter(p => cleanFam(S.answers[id]?.fam?.[p.id])).length}/${famRaw().prompts.length}` : ''}${!isPaper(id) && window.kqTeamCode ? ` · overnamecode <b class="tcode">${esc(window.kqTeamCode(id))}</b>` : ''}</div></div><button class="btn ghost small" data-act="ask-remove" data-v="${esc(id)}">Verwijderen</button></div>`).join('') || '<p class="empty">Nog geen teams aangemeld.</p>'}</div></div>
    <div class="card"><h2>Opnieuw beginnen</h2><p class="muted" style="margin-top:8px">Na een proefronde kan je alle antwoorden en punten wissen. De vragen blijven staan.</p>
      <div class="ctrl"><button class="btn ghost" data-act="ask-reset" data-v="0">Antwoorden en punten wissen</button><button class="btn ghost" data-act="ask-reset" data-v="1">Ook alle teams verwijderen</button></div></div>`;
}
function juryScores() {
  const rows = computeBoard(S.book || {});
  const rs = rounds().filter(r => r.kind !== 'tie');
  const jk = Object.fromEntries(rs.map(r => [r.id, jokersOf(S.book, r.id)]));
  return `<div class="card"><h2>Scores per ronde</h2><p class="muted" style="margin-top:6px">Een joker verdubbelt de punten van die ronde (gemarkeerd met ×2).</p><div class="scroll"><table class="sc"><thead><tr><th>Team</th><th>Totaal</th>${rs.map(r => `<th>R${r.n}</th>`).join('')}<th>Schifting</th></tr></thead><tbody>${rows.map(x => `<tr><td>${tLabel(x.id)}</td><td class="tot">${x.total}</td>${rs.map(r => `<td>${x.per[r.id] ?? 0}${(jk[r.id] || []).includes(x.id) ? ' ×2' : ''}</td>`).join('')}<td>${x.tie == null ? '–' : x.tie + ' ernaast'}</td></tr>`).join('') || `<tr><td colspan="${rs.length + 3}" class="empty">Nog geen teams.</td></tr>`}</tbody></table></div>
    <div class="ctrl">${boardToggle()}</div></div>
    <div class="card"><h2>Jokers aanpassen</h2><p class="muted" style="margin-top:6px">Tik om een joker per ronde aan of uit te zetten, bijvoorbeeld als een team te laat was.</p>${rows.map(x => `<div class="steprow">${tLabel(x.id)}<div class="steps">${rs.filter(r => r.joker).map(r => `<button data-act="jk" data-r="${r.id}" data-t="${esc(x.id)}" aria-pressed="${(jk[r.id] || []).includes(x.id)}">R${r.n}</button>`).join('')}</div></div>`).join('')}</div>`;
}

/* --- tv view --- */
/* Every round has its own layout on tv; the kind of question decides what the answers look like:
   coupe (glasses on a tray), bord (plates), envelop (sealed envelopes), masker (masks), klink (two sides toasting), and for typed answers
   doek (theatre curtain), toren (champagne tower), fles (popping bottle) or kaart (menu card). */
function formOf(pub) {
  const t = themeOf(pub);
  if (pub.kind === 'tie') return 'fles';
  if (pub.kind === 'tf') return 'klink';
  if (pub.kind === 'mc') return pub.sub === 'fam' ? 'masker' : t === 'tafel' ? 'bord' : t === 'loper' ? 'envelop' : 'coupe';
  if (t === 'toren' && pub.total >= 6 && pub.total <= 21) return 'toren';
  return t === 'theater' ? 'doek' : 'kaart';
}
const FULL = new Set(['klink', 'doek', 'fles']); /* the teams stand on a dark strip */
const actPoints = (pub, id) => (pub.items || []).reduce((n, it) => n + Number(S.book?.act?.[pub.round]?.[it.id]?.[id] || 0), 0);
const ptsWord = n => `${n} ${n === 1 ? 'punt' : 'punten'}`;
const barHTML = inner => `<div class="tchips bar">${inner}</div>`;
const fitBox = (group, cls, inner, k = '') => `<div class="${cls}" data-box="${group}"${k ? ` data-k="${k}"` : ''}><div>${inner}</div></div>`;
function tvView() {
  const s = st(), pub = s.pub || {}, ids = teamIds();
  const ctrl = owner ? `<div class="tvctrl"><button data-act="snd" aria-pressed="${snd.on}">${!snd.on ? '🔈 Geluid uit' : snd.ctx?.state === 'running' ? '🔊 Geluid aan' : '🔈 Klik voor geluid'}</button><button data-act="mode" data-v="jury">Jury</button></div>` : '';
  let cls = '', inner = '';
  if (s.aftel) [cls, inner] = tvAftel(s.aftel);
  else if (s.board && s.phase !== 'end') { cls = 'v-board'; inner = `<h1 class="kop">Tussenstand</h1>` + tvBoard(boardRows()); }
  else if (s.pause) { cls = 'v-intro still'; inner = `<div class="intro-t" data-k="pause"><h1>Even pauze</h1><p class="ds">Tijd om de glazen bij te vullen. We spelen zo verder.</p></div>${scene(pub)}`; }
  else if (!S.state || s.phase === 'lobby') { cls = 'v-lobby'; inner = tvLobby(ids); }
  else if (s.phase === 'end' && s.awards) { cls = 'v-awards'; inner = tvAwards(s.awards) + confetti(); }
  else if (s.phase === 'end') { cls = 'v-end'; inner = tvPodium(s); }
  else if (s.phase === 'activity' && s.stage) { cls = 'v-stage ' + (s.stage.type === 'words' ? 'f-gangen' : 'f-spel'); inner = tvStage(s, pub, ids); }
  else if (s.phase === 'intro' || s.phase === 'activity') { cls = 'v-intro'; inner = tvIntro(s, pub, ids); }
  else if (s.phase === 'question' && s.sol && !s.open) { cls = oneCls(s.sol, 0, pub); inner = tvOne(s.sol, 0, pub, ids); }
  else if (s.phase === 'question') { const f = formOf(pub); cls = `v-q f-${f}${FULL.has(f) ? ' strook' : ''}${pub.opts?.length > 6 ? ' many' : ''}${askPic(qById(s.qid)[1]) ? ' haspic' : ''}`; inner = tvQuestion(s, pub, ids); }
  else if (s.phase === 'review') { cls = 'v-intro still'; inner = `<div class="intro-t" data-k="review-${esc(pub.round)}"><h1>Pennen neer!</h1><p class="ds">De jury kijkt de antwoorden na.</p></div>` + scene(pub); }
  else if (s.phase === 'results') {
    const rev = s.rev || {items: []};
    if (rev.kind === 'tie') { cls = 'v-one f-fles'; inner = tvTie(rev, ids); }
    else if (s.rq != null && rev.items[s.rq]) { cls = oneCls(rev, s.rq, pub); inner = tvOne(rev, s.rq, pub, ids); }
    else if (s.alle) { cls = 'v-alle f-masker'; inner = tvAll(s.alle); }
    else { cls = 'v-res'; inner = tvSolutions(rev, pub); }
  }
  return `<div class="tv ${cls}${ids.length > 7 ? ' crowd' : ids.length < 5 ? ' cosy' : ''}">${inner}</div>${ctrl}`;
}
/* The text grows as large as its place on the screen allows. Boxes of one group (data-box) share one size,
   so all answers stay equally large. If a screen is still too full, everything becomes a bit smaller (--k). */
let fitSig = '';
function fitTv(force) {
  const tv = mode === 'tv' && app.querySelector('.tv'), root = document.documentElement;
  if (!tv) return;
  const sig = tv.className + [...tv.querySelectorAll('[data-box],.bar,.rest,.podium')].map(e => e.textContent).join('|');
  if (!force && sig === fitSig) return;
  fitSig = sig;
  const over = el => {
    const c = getComputedStyle(el), kids = [...el.children].filter(k => k.offsetParent && !['absolute', 'fixed'].includes(getComputedStyle(k).position));
    if (!kids.length) return false;
    const h = Math.max(...kids.map(k => k.offsetTop + k.offsetHeight)) - Math.min(...kids.map(k => k.offsetTop));
    return h > el.clientHeight - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom) + 3;
  };
  const boxes = [tv, ...tv.querySelectorAll('.tvboard,.podium,.rest,.awgrid')], groups = {};
  for (const b of tv.querySelectorAll('[data-box]')) (groups[b.dataset.box] ??= []).push(b);
  const set = (g, v) => root.style.setProperty('--fit-' + g, v);
  const fits = g => groups[g].every(b => { const i = b.firstElementChild; return i.offsetHeight <= b.clientHeight - parseFloat(getComputedStyle(b).paddingBottom) + 1 && i.scrollWidth <= i.clientWidth + 1; });
  delete root.dataset.breek;
  const sizes = () => { for (const g in groups) {
    set(g, 1); if (fits(g)) continue;
    let lo = .4, hi = 1; for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; set(g, m); if (fits(g)) lo = m; else hi = m; }
    set(g, Math.floor(lo * 100) / 100); if (lo === .4) root.dataset.breek = '1';
  } };
  /* the teams fit on one row if the names allow it, else on two */
  const chips = [...tv.querySelectorAll('.bar .tchip')], oneRow = () => new Set(chips.map(c => Math.round(c.offsetTop / 8))).size < 2;
  let b = 1; set('b', b); while (b > .68 && !oneRow()) set('b', b = Math.round((b - .04) * 100) / 100);
  if (!oneRow()) set('b', .74);
  let k = 1; root.style.setProperty('--k', k); sizes();
  while (k > 0.6 && boxes.some(over)) { root.style.setProperty('--k', k = Math.round((k - 0.04) * 100) / 100); sizes(); }
}
/* On a phone every answer should be in view without scrolling: tighter spacing first, then two columns, then smaller type. */
let phoneSig = '';
function fitPhone(force) {
  const root = document.documentElement, box = mode === 'team' && app.querySelector('.opts');
  if (!box) { if (phoneSig) { phoneSig = ''; delete root.dataset.fit; } return; }
  const sig = st().qid + '|' + (app.querySelector('.err') ? 1 : 0);
  if (!force && sig === phoneSig) return;
  phoneSig = sig; delete root.dataset.fit;
  const low = () => Math.max(...[...box.children].map(x => x.getBoundingClientRect().bottom)) + scrollY - innerHeight + 6;
  let best = '', least = low();
  for (const f of ['1', '1 2', '1 2 3']) { if (least <= 0) break; root.dataset.fit = f; const l = low(); if (l < least) { least = l; best = f; } }
  if (best) root.dataset.fit = best; else delete root.dataset.fit;
}
addEventListener('resize', () => { fitTv(true); fitPhone(true); });
document.fonts?.ready.then(() => { fitTv(true); fitPhone(true); });
document.fonts?.addEventListener?.('loadingdone', () => { fitTv(true); fitPhone(true); });
let mouseT = null;
document.addEventListener('pointermove', () => { document.body.classList.add('mouse'); clearTimeout(mouseT); mouseT = setTimeout(() => document.body.classList.remove('mouse'), 3000); });
function tvLobby(ids) {
  const info = `<p class="tvsub">${ids.length ? `${ids.length} ${ids.length === 1 ? 'team doet' : 'teams doen'} mee.` : 'Welk team is er als eerste bij?'}${S.book?.famPrompts?.length ? ' Vul op je gsm ook de vriendenvragen in: die komen later terug!' : ''}</p>`;
  return `<div class="val" aria-hidden="true"></div><div class="lob"><h1 class="title"><span>De Grote Vrienden</span> <span>Nieuwjaarsquiz</span></h1><p class="jaar" aria-hidden="true">${ART.year}</p>${info}</div>${window.kqTvJoin?.() || ''}${barHTML(ids.map(id => tagHTML(id, 'done')).join(''))}`;
}
function tvIntro(s, pub, ids) {
  const jk = ids.filter(id => S.teams[id].joker === pub.round), act = s.phase === 'activity';
  const extra = !act && pub.joker ? `<div class="jkr">${jk.length ? `<span>🃏 Joker van</span>${jk.map(id => tagHTML(id, 'done fx-pop')).join('')}` : '<span>🃏 Wie zet zijn joker in? Kies op je gsm.</span>'}</div>` : '';
  return `<div class="intro-t" data-k="intro-${esc(pub.round)}"><p class="rn">${pub.kind === 'tie' ? 'Finale' : `Ronde ${esc(pub.n)}`}</p>${fitBox('q', 'ttl', `<h1>${esc(pub.title)}</h1>`)}<p class="ds">${esc(pub.desc)}</p>${extra}</div>${themeOf(pub) === 'theater' ? '<i class="gordijn l"></i><i class="gordijn r"></i>' : ''}${scene(pub)}${act ? barHTML(ids.map(id => tagHTML(id, 'done', `<b>${actPoints(pub, id)}</b>`)).join('')) : ''}`;
}
/* The clock: a glass of champagne that runs empty. Two glasses for the toast. */
const tvClock = (t, two) => t ? clockHTML(t, two) : '';
function tvStage(s, pub, ids) {
  const sg = s.stage, pts = barHTML(ids.map(id => tagHTML(id, 'done', `<b>${actPoints(pub, id)}</b>`)).join(''));
  const rn = `<p class="rn">${esc(pub.title)}</p>`;
  if (sg.type === 'words') return `<div class="tijd"><p class="beurt">${esc(sg.label)}</p>${tvClock(s.timer) || '<p class="sec">60 seconden</p>'}<p class="cnt">Raders: rug naar het scherm!</p></div>
    <div class="plaat" data-k="w-${esc(sg.id)}">${(sg.words || []).map(([m, w]) => `<div class="gang"><i>${m === '🎭' ? 'Beeld uit' : m === '✏️' ? 'Teken' : 'Omschrijf'}</i>${fitBox('q', 'wd', `<strong>${esc(w)}</strong>`)}</div>`).join('')}</div>${pts}`;
  const l = s.timer ? left(s.timer) : 60;
  return `<div class="bal">${ART.ball()}<b class="schijf${s.timer && l <= 5 ? ' low' : ''}"${s.timer ? ' data-timer="kort"' : ''}>${l > 0 ? l : 'Tijd!'}</b></div><div class="spel" data-k="g-${esc(sg.id)}"><p class="rn">${esc(pub.title)}, ${esc(String(sg.label).toLowerCase())}</p>${fitBox('q', 'ttl', `<h1>${esc(sg.title)}</h1>`)}<p class="gd">${esc(sg.desc)}</p><p class="gn">Nodig: ${esc(String(sg.need || '').replace(/^./, c => c.toLowerCase()))}</p></div>${pts}`;
}
const sheetHTML = (it, k, ask = '') => fitBox('q', `sheet${it.quote ? ' quote' : ''}`, it.quote ? `<p class="tvquote">“${esc(it.quote)}”</p>` : it.e ? `<p class="tvemoji">${emojiSpans(it.e)}</p>${it.hint ? `<p class="sq">${esc(it.hint)}</p>` : ''}` : `<p class="tvq">${esc(it.q)}</p>`, k);
const rnHTML = (it, txt) => `<p class="rn">${it.quote ? esc(it.q || 'Welk team schreef dit?') : txt}</p>`;
/* The answers of a question: letter, text, value, and the glass, plate, mask or side they stand on. */
const optsOf = (pub, opts) => pub.kind === 'mc' ? (opts || []).map((o, v) => ({l: LET[v] ?? '', o, v})) : pub.kind === 'tf' ? [{l: '✓', o: 'Waar', v: true}, {l: '✗', o: 'Niet waar', v: false}] : [];
function optHTML(form, x, cls = '', many = false) {
  const text = fitBox('o', 'lb', `${['bord', 'masker', 'envelop'].includes(form) ? `<i class="lt">${x.l}</i> ` : ''}<span>${esc(x.o)}</span>`);
  if (form === 'klink') return `<div class="tvopt ${x.v ? 'ja' : 'nee'} ${cls}"><p class="wrd">${x.v ? 'Waar' : 'Niet<br>waar'}</p></div>`;
  return `<div class="tvopt ${cls}">${form === 'masker' ? ART.mask(x.v) : form === 'coupe' ? ART.glass({t: x.l, b: !many}) : ''}${text}</div>`;
}
const colsOf = n => n > 6 ? Math.ceil(n / 2) : n;
function tvQuestion(s, pub, ids) {
  const qq = qById(s.qid)[1], ownQ = qq?.ownerIds || [], form = formOf(pub);
  const phones = ids.filter(id => !isPaper(id) && !ownQ.includes(id)), has = id => S.answers[id]?.[s.qid]?.v != null, n = phones.filter(has).length;
  const all = s.open && !timeUp(s) && phones.length && n === phones.length;
  let fx = '';
  if (s.open && pub.sub === '369' && pub.pts > 1) fx = `<div class="fx-burst" data-k="burst-${esc(s.qid)}" aria-hidden="true">3 punten!</div>`;
  if (!s.open) fx = `<div class="fx-stamp" data-k="stamp-${esc(s.qid)}" aria-hidden="true">${pickBy(s.qid, STAMPS)}</div>`;
  const pic = askPic(qq), opts = optsOf(pub, pub.opts), many = opts.length > 6;
  const rn = rnHTML(pub, pub.kind === 'tie' ? 'Schiftingsvraag' : `${esc(pub.title)}, vraag ${esc(pub.num)} van ${esc(pub.total)}`);
  const cnt = `<p class="cnt${all ? ' vol' : ''}" data-k="cnt">${!s.open ? 'Antwoorden gesloten' : all ? 'Iedereen is klaar!' : timeUp(s) ? 'De tijd is om!' : phones.length ? `<b>${n}</b> van ${phones.length} ${phones.length === 1 ? 'team' : 'teams'}` : ''}</p>`;
  const clock = `<div class="tijd">${s.open ? tvClock(s.timer, form === 'klink') : form === 'klink' ? `<div class="klok twee dicht">${ART.flute()}${ART.stars()}${ART.flute('donker')}</div>` : ''}${cnt}</div>`;
  const worth = pub.pts > 1 ? `<p class="pt">${form === 'toren' ? 'Roze glas: ' : ''}${pub.pts} punten</p>` : '';
  const ask = pub.quote ? '' : `<p class="ask">${s.open ? (pub.play ? 'Luister goed en typ jullie antwoord' : 'Typ jullie antwoord op je gsm') : ''}</p>`;
  const sheet = sheetHTML(pub, 'q-' + esc(s.qid)), qz = `<div class="qz">${rn}${sheet}${worth}</div>`;
  const list = opts.length ? `<div class="tvopts" data-k="o-${esc(s.qid)}" style="--n:${colsOf(opts.length)};--r:${many ? 2 : 1}">${form === 'klink' ? optHTML(form, opts[0]) + clock + optHTML(form, opts[1]) : opts.map(x => optHTML(form, x, '', many)).join('')}</div>` : '';
  const pts = form === 'toren' ? roundById(pub.round)?.questions?.map(q => q.pts || 1) : null;
  const body = {
    coupe: () => qz + pic + clock + list, bord: () => qz + pic + clock + list, envelop: () => qz + pic + clock + list, masker: () => `<div class="qz">${rn}${sheet}<p class="ask">Welk team schreef dit?</p></div>` + clock + list,
    klink: () => `<div class="plaat">${pic}${qz}</div>${list}`,
    doek: () => `<i class="gordijn l"></i><i class="gordijn r"></i>${clock}${pic}<div class="qz">${rn}${sheet}${worth}${ask}</div>`,
    toren: () => `${qz}<div class="onder">${pic}${clock}</div>${ART.tower(pub.total, pub.num, k => pts ? pts[k - 1] > 1 : k % 3 === 0)}`,
    fles: () => `<div class="hoek">${ART.bottle()}</div><div class="plaat">${rn}${sheet}<div class="onder">${pic}<p class="ask">Wie het dichtst zit, wint</p>${clock}</div></div>`,
    kaart: () => `${clock}<div class="plaat">${rn}<div class="twee">${sheet}${pic}</div>${worth}${ask}</div>`,
  }[form]();
  return body + fx + barHTML(ids.map(id => tagHTML(id, isPaper(id) ? 'paper' : has(id) ? 'done' : '')).join(''));
}
const oneCls = (rev, i, pub) => `v-one f-${formOf(pub)}${['mc', 'tf'].includes(rev.kind) && picSrc(qById(rev.items[i]?.id)[1]) ? ' haspic' : ''}`;
/* The moment of truth: the teams stand with the answer they chose, then every wrong glass runs empty. */
function tvOne(rev, i, pub, ids) {
  const it = rev.items[i], q = qById(it.id)[1] || {}, bq = S.book?.q?.[it.id] || {}, form = formOf(pub);
  const typed = !['mc', 'tf'].includes(rev.kind);
  const head = `<div class="kopr"><div class="qz">${rnHTML(it, `${esc(pub.title)}, oplossing ${it.num} van ${rev.n || rev.items.length}`)}${it.quote ? `<p class="opl">Oplossing ${it.num} van ${rev.n || rev.items.length}</p>` : ''}${sheetHTML(it, 'one-' + esc(it.id))}</div>${typed ? '' : tvPic(q)}</div>`;
  let k = 0; const drop = () => `--d:${(0.4 + k++ * 0.1).toFixed(2)}s`;
  const writers = (it.owners || []).filter(id => S.teams[id]);
  if (rev.kind === 'mc' || rev.kind === 'tf') {
    const opts = optsOf({kind: rev.kind}, it.opts).map(x => Object.assign(x, {ok: rev.kind === 'tf' ? q.a === x.v : q.owners ? q.owners.includes(x.v) : q.a === x.v})), many = opts.length > 6;
    const cnt = opts.map(o => ids.filter(id => sameV(bq[id]?.v, o.v)).length), most = Math.max(...cnt); /* six teams with the same answer: the names need the room */
    const none = ids.filter(id => !writers.includes(id) && !opts.some(o => sameV(bq[id]?.v, o.v)));
    const foot = (writers.length ? `<span class="late1">Geschreven door ${esc(listNames(writers.map(tName)))}${it.fooled ? '. Niemand raadde het: +2 punten!' : ''}</span>` : '') + (none.length ? `<span class="geen">Geen antwoord: ${esc(listNames(none.map(tName)))}</span>` : '');
    return head + `<div class="rcols${most > 5 && !many ? ' vol' : ''}" data-k="rc-${esc(it.id)}" style="--n:${colsOf(opts.length)};--r:${many ? 2 : 1}${most > 5 && !many && form !== 'klink' ? `;grid-template-columns:${cnt.map((c, i) => `minmax(0,${i === cnt.indexOf(most) ? 1.85 : 1}fr)`).join(' ')}` : ''}">${opts.map(o => `<div class="rcol ${o.ok ? 'yes' : 'no'}${o.v === false ? ' nee' : ''}">${fitBox('t', 'rstack', ids.filter(id => sameV(bq[id]?.v, o.v)).map(id => tagHTML(id, 'done drop', o.ok ? `<b class="late1">+${it.pts || 1}</b>` : '', drop())).join(''))}${optHTML(form, o, '', many)}${o.ok ? ART.stars() : ''}</div>`).join('')}</div><p class="voet">${foot}</p>`;
  }
  const rows = ids.map(id => ({id, e: bq[id], ok: effOk(bq[id])})).sort((a, b) => (b.ok === true) - (a.ok === true) || !!b.e - !!a.e);
  return head + `<div class="solve" data-k="sv-${esc(it.id)}">${tvPic(q)}<div class="tvopt sol">${fitBox('o', 'lb', `<span>${esc(it.show)}</span>`)}</div></div>${answersHTML(rows.map(x => tagHTML(x.id, `drop ${x.ok === true ? 'done good' : x.e ? 'wrong' : 'niets'}`, `<em>${x.e ? esc(fmtV('open', null, x.e.v) || (x.ok ? 'juist' : 'op papier')) : 'geen antwoord'}</em>`, drop())))}`;
}
const answersHTML = tags => fitBox('t', 'answers', `<div class="alijst" style="--n:${tags.length > 6 ? 3 : tags.length > 2 ? 2 : 1}">${tags.join('')}</div>`);
function tvTie(rev, ids) {
  const it = rev.items[0] || {}, goal = it.goal ?? 0;
  const rows = ids.map(id => ({id, v: S.book?.q?.[it.id]?.[id]?.v})).filter(x => x.v != null && isFinite(Number(x.v))).map(x => Object.assign(x, {g: gap(x.v, goal)})).sort((a, b) => a.g - b.g);
  return `<div class="kopr"><div class="qz"><p class="rn">Schiftingsvraag</p>${sheetHTML(it, 'one-' + esc(it.id))}</div></div><div class="solve" data-k="tie">${tvPic(qById(it.id)[1])}<div class="tvopt sol">${fitBox('o', 'lb', `<span>${esc(it.show)}</span>`)}</div></div>${answersHTML(rows.map((x, i) => tagHTML(x.id, 'drop done' + (x.g === rows[0].g ? ' good' : ''), `<em>${esc(x.v)}</em><b>${x.g ? x.g + ' ernaast' : 'precies juist!'}</b>`, `--d:${(0.5 + i * 0.13).toFixed(2)}s`)))}`;
}
/* All solutions of a round over the full width, every question in full; the points of the round stand with the teams below. */
function tvSolutions(rev, pub) {
  const rows = boardRows().map(x => ({id: x.id, p: x.per?.[rev.round] ?? 0})).sort((a, b) => b.p - a.p), jk = S.book?.jokers?.[rev.round] || [], n = rev.items.length, cols = n > 12 ? 3 : n > 5 ? 2 : 1, rij = Math.ceil(n / cols);
  return `<div class="oplk"><h1 class="kop">De oplossingen</h1><p class="rn">${esc(pub.title)}</p>${rev.items.some(it => qById(it.id)[1]?.img) ? '<p class="tvcred">Foto’s: Flickr, licentie CC BY 2.0. De makers staan in FOTOS.md bij de code van de quiz.</p>' : ''}</div>${fitBox('o', 'tvans k' + cols, `<div class="tvlijst">${Array.from({length: cols}, (_, c) => `<div>${rev.items.slice(c * rij, (c + 1) * rij).map(it => `<p><b>${it.num}</b><span><strong>${esc(it.show)}${it.fooled ? ' <small>niemand raadde het: +2</small>' : ''}</strong><span class="qx">${esc(it.quote ? '“' + it.quote + '”' : (it.e || it.q))}</span></span></p>`).join('')}</div>`).join('')}</div>`, 'res-' + esc(rev.round))}
    ${barHTML(rows.map(x => tagHTML(x.id, 'done', `<b>+${x.p}${jk.includes(x.id) ? ' 🃏' : ''}</b>`)).join(''))}`;
}
/* The masks come off: after the friends' round, all answers to one question with the name of the team. */
const famAnswered = () => (famRaw()?.prompts || []).filter(p => teamIds().some(id => cleanFam(S.answers[id]?.fam?.[p.id])));
function showAll(i) {
  const P = famAnswered(), p = P[i];
  putState(Object.assign({}, st(), {board: false, alle: p ? {i, n: P.length, q: p.q, list: teamIds().map(id => ({t: id, v: cleanFam(S.answers[id]?.fam?.[p.id])})).filter(x => x.v)} : null}));
}
function tvAll(a) {
  const list = a.list.filter(x => S.teams[x.t]), n = list.length;
  return `<div class="kopr"><div class="qz"><p class="rn">De maskers gaan af, vraag ${a.i + 1} van ${a.n}</p>${sheetHTML({q: a.q}, 'alle-' + a.i)}</div></div>${fitBox('t', 'alle', `<div class="alijst" style="--n:${n > 6 ? 3 : n > 3 ? 2 : 1}">${list.map((x, k) => `<div class="antw" style="--d:${(.2 + k * .15).toFixed(2)}s"><p>“${esc(x.v)}”</p>${tagHTML(x.t, 'done')}</div>`).join('')}</div>`, 'al-' + a.i)}`;
}
function tvBoard(rows) {
  const max = Math.max(1, ...rows.map(x => x.total));
  return `<div class="tvboard${rows.length > 7 ? ' dense' : rows.length < 6 ? ' tall' : ''}" data-k="board">${rows.map((x, i) => `<div class="tvrow" data-row="${esc(x.id)}" data-k="row-${esc(x.id)}"><span class="rk">${rankOf(rows, i)}</span>${ART.glass({e: esc(S.teams[x.id].emoji || '🎉'), v: Math.max(.12, Math.min(.92, .92 * x.total / max)).toFixed(2)})}<span class="nm">${esc(tName(x.id))}${boardTag(rows, i)}</span><div class="barbg"><div class="barfg" style="width:${Math.round(100 * x.total / max)}%"></div></div><span class="pt" data-pts="${x.total}">${x.total}</span></div>`).join('') || '<p class="tvsub">Nog geen teams.</p>'}</div>`;
}
/* The three best stand on blocks of glitter, the others in the list beside them. */
function tvPodium(s) {
  const R_ = revealState(s), rows = R_.rows, rest = rows.slice(3), icon = (x, i) => R_.shown(i) ? esc(S.teams[x.id].emoji || '🎉') : '';
  const note = i => { const t = tieNote(rows, i); return t ? `<small>${t}</small>` : ''; };
  return `<div class="val" aria-hidden="true"></div>${fitBox('q', 'endt', `<h1>${R_.done ? winText(rows, '') : 'Wie wint de nieuwjaarsquiz?'}</h1>`, `endt-${R_.done ? 1 : 0}`)}<div class="end${rest.length ? '' : ' solo'}">` +
    (rest.length ? fitBox('t', 'rest', rest.map((x, k) => { const i = k + 3; return `<div class="rp${R_.shown(i) ? ' on' : ''}" data-k="rv-${i}-${R_.shown(i) ? 1 : 0}"><b>${R_.shown(i) ? rankOf(rows, i) : i + 1}</b><span>${R_.shown(i) ? `${icon(x, i)} ${esc(tName(x.id))}${note(i)}` : '?'}</span><b>${R_.shown(i) ? x.total : ''}</b></div>`; }).join('')) : '') +
    `<div class="podium">${rows.slice(0, 3).map((x, i) => `<div class="pod o${i} r${R_.shown(i) ? rankOf(rows, i) : 0}" data-k="pod-${i}-${R_.shown(i) ? 1 : 0}"><div class="who">${ART.glass({e: icon(x, i), b: 1, cls: R_.shown(i) ? '' : 'leeg'})}${R_.shown(i) ? `<span class="pn">${esc(tName(x.id))}</span><span class="pp">${ptsWord(x.total)}</span>${note(i)}` : '<span class="pn">?</span>'}</div><div class="box"><b>${R_.shown(i) ? rankOf(rows, i) : i + 1}</b></div></div>`).join('')}</div></div>${R_.done ? confetti() : ''}`;
}

/* ---------- events ---------- */
/* After a click the next step often appears under the same finger: the second half of a double click must not press it. */
const REPEAT = new Set(['tab', 'emoji', 'mc', 'tf', 'react', 'tpref', 'tadd', 'short', 'act', 'pans']);
let lastTap = {t: 0, x: 0, y: 0};
function doubleTap(e, a) {
  if (!e.isTrusted) return false;
  const p = lastTap, now = Date.now(), same = now - p.t < 500 && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 24;
  if (same && !REPEAT.has(a)) return true;
  lastTap = {t: now, x: e.clientX, y: e.clientY};
  return false;
}
/* What the jury can still do while the last answers come in. All other jury buttons are greyed out then. */
const WHILE_BUSY = new Set(['board', 'jk', 'act', 'pans', 'mark', 'late']);
const SCREEN_ONLY = new Set(['mode', 'tab', 'tpref', 'showall', 'snd', 'modal-no', 'photo', 'photo-save']);
const juryReady = () => !!(owner && S.quiz && S.loaded.book && S.loaded.state);
const canPress = a => SCREEN_ONLY.has(a) || (juryReady() && (!busy || WHILE_BUSY.has(a)));
const greyOut = html => busy || !juryReady() ? html.replace(/(<button[^>]*? )data-act="([\w-]+)"/g, (m, x, a) => canPress(a) ? m : `${x}disabled data-act="${a}"`) : html;

app.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const a = b.dataset.act, v = b.dataset.v;
  if (doubleTap(e, a)) return;
  switch (a) {
    case 'mode': location.hash = v; break;
    case 'tab': juryTab = v; sched(); break;
    case 'emoji': drafts.emoji = v; sched(); break;
    case 'edit': teamEdit = true; drafts.name = S.teams[me]?.name || ''; drafts.emoji = S.teams[me]?.emoji; sched(); break;
    case 'edit-no': teamEdit = false; S.joinMsg = null; sched(); break;
    case 'mc': if (st().open && !timeUp(st())) teamAnswer(st().qid, Number(v)); break;
    case 'tf': if (st().open && !timeUp(st())) teamAnswer(st().qid, v === '1'); break;
    case 'tpref': timerPref = Number(v); try { localStorage.setItem('nj-timer', v); } catch (e) {}
      if (mode === 'jury' && juryReady() && !busy && st().open && st().phase === 'question') putState(Object.assign({}, st(), {timer: newTimer(timerPref)}));
      sched(); break;
    case 'joker': setJoker(v || null); break;
    case 'showall': showAllRev = !showAllRev; sched(); break;
    case 'snd': snd.toggle(); sched(); break;
    case 'famedit': famOpen = true; sched(); break;
    case 'react': sendReact(v); break;
    case 'photo': makePhoto(); break;
    case 'photo-save': savePhoto(); break;
    case 'modal-no': modal = null; sched(); break;
    case 'modal-yes': { if (!canPress(a)) return; const m = modal; modal = null; sched(); m?.run(); break; }
    default:
      if (!canPress(a)) return;
      if (a === 'start') startRound(v);
      else if (a === 'tadd') addTime(Number(v));
      else if (a === 'tstop') stopTimer();
      else if (a === 'tstart') putState(Object.assign({}, st(), {board: false, timer: newTimer(Number(v))}));
      else if (a === 'stage') setStage(v);
      else if (a === 'pans') paperAnswer(b.dataset.t, b.dataset.q, b.dataset.v === 'true' ? true : b.dataset.v === 'false' ? false : Number(v));
      else if (a === 'rv') revealNext(v === 'all');
      else if (a === 'open') openQ(v);
      else if (a === 'next') nextQ();
      else if (a === 'prev') prevQ();
      else if (a === 'lock') lockNow();
      else if (a === 'reopen') reopen();
      else if (a === 'solve') solve();
      else if (a === 'pause') pauseQuiz();
      else if (a === 'resume') resumeQuiz();
      else if (a === 'reveal') reveal(false);
      else if (a === 'reveal1') reveal(true);
      else if (a === 'rnext') nextSolution();
      else if (a === 'alle') showAll(Number(v));
      else if (a === 'aftel') setAftel(v);
      else if (a === 'rall') putState(Object.assign({}, st(), {rq: null, board: false}));
      else if (a === 'board') setBoard(v === '1');
      else if (a === 'finish') finish();
      else if (a === 'awards') showAwards(v === '1');
      else if (a === 'lobby') toLobby();
      else if (a === 'late') countLate(b.dataset.q, b.dataset.t);
      else if (a === 'mark') mark(b.dataset.q, b.dataset.t);
      else if (a === 'act') setAct(b.dataset.r, b.dataset.i, b.dataset.t, Number(v));
      else if (a === 'jk') toggleJoker(b.dataset.r, b.dataset.t);
      else if (a === 'short') setShort(Number(v));
      else if (a === 'ask-remove') { modal = {title: `${tName(v)} verwijderen?`, text: 'Het team en al zijn antwoorden verdwijnen. Dat kan je niet ongedaan maken.', yes: 'Verwijderen', run: () => removeTeam(v)}; sched(); }
      else if (a === 'ask-reset') { const all = v === '1'; modal = {title: all ? 'Alles wissen, ook de teams?' : 'Antwoorden en punten wissen?', text: all ? 'Alle teams, antwoorden en punten verdwijnen. De teams moeten zich opnieuw aanmelden.' : 'Alle antwoorden en punten verdwijnen. De teams blijven aangemeld.', yes: 'Wissen', run: () => resetAll(all)}; sched(); }
  }
});
app.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target.dataset.form;
  if (f === 'join') joinTeam();
  if (f === 'take') { S.takeMsg = window.kqTakeover(drafts.tcode || '') ? null : 'Die code klopt niet. Vraag ze opnieuw aan de quizmaster.'; sched(); }
  if (f === 'fam') { famOpen = false; saveFam(); }
  if (f === 'paper' && owner) addPaperTeam();
  if (f === 'ans') { const inp = e.target.querySelector('input[data-qid]'); if (inp && !inp.value.trim()) { S.typeMsg = 'Typ eerst een antwoord.'; sched(); } else if (inp) { drafts[inp.dataset.qid] = inp.value; saveText(inp.dataset.qid, inp.dataset.kind); } }
});
app.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'tname') { drafts.name = el.value; return; }
  if (el.id === 'tcode') { drafts.tcode = el.value; return; }
  if (el.id === 'pname') { drafts.pname = el.value; return; }
  if (el.dataset.fam) { famDraft[el.dataset.fam] = el.value; clearTimeout(famT); famT = setTimeout(saveFam, 1500); sched(); return; }
  if (el.dataset.qid) {
    drafts[el.dataset.qid] = el.value; S.typeMsg = null;
    clearTimeout(autoT); autoT = setTimeout(() => saveText(el.dataset.qid, el.dataset.kind), 1200);
    sched();
  }
});

app.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.pref === 'auto') {
    autoPref = el.checked; try { localStorage.setItem('nj-auto', autoPref ? '1' : '0'); } catch (x) {}
    if (owner && !busy && st().open) putState(Object.assign({}, st(), {auto: autoPref}));
  }
  if (el.dataset.paper && owner) {
    const n = parseNum(el.value);
    const good = el.value.trim() !== '' && isFinite(n);
    S.numMsg = good || el.value.trim() === '' ? null : {id: el.dataset.paper, v: el.value}; sched();
    if (good) paperAnswer(el.dataset.paper, el.dataset.q, n);
  }
});
setInterval(() => {
  recoverLock(); autoClose(); keepAwake(); aftelTick();
  const s = S.state, t = s?.timer;
  for (const el of app.querySelectorAll('[data-timer]')) {
    const l = left(t); if (l == null) continue;
    const txt = l > 0 ? l + (el.dataset.timer === 'kort' ? '' : ' s') : 'Tijd!';
    if (el.textContent !== txt) { el.textContent = txt; el.classList.toggle('low', l <= 5); }
    if (mode === 'tv' && l > 0 && l <= 5 && l !== tickL) { tickL = l; snd.tick(); }
  }
  if (t) for (const el of app.querySelectorAll('[data-clock]')) {
    const f = burnt(t); el.style.setProperty('--f', f.toFixed(3)); el.classList.toggle('low', left(t) <= 5); el.classList.toggle('out', f <= 0);
  }
  if (!t || nowT() < t.end) return;
  const key = (s.qid || s.stage?.id || '') + '|' + t.end;
  if (firedKey === key) return;
  firedKey = key;
  if (s.phase === 'question' && s.open) {
    if (mode === 'team') { flushDraft(s.qid, s.pub?.kind); }
  }
  sched();
}, 250);

function start(saved) {
  drafts = (saved && saved.drafts) || {};
  window.claude?.hot?.snapshot?.(() => ({drafts}));
  sched();
  connect();
}
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
}
