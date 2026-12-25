/* The drawings of the New Year's gala, and which round gets which place at the party.
   Every round has its own theme: a colour and layout (css: [data-theme]) and a drawing (kqScene).
   A round picks its theme by the field 'theme', else by its kind, id or number. */
(function () {
'use strict';
const ORDER = ['wereld', 'belgie', 'menu', 'theater', 'tafel', 'disco', 'toren', 'masker'];
const seq = (n, f) => Array.from({length: n}, (_, i) => f(i)).join('');
const r1 = v => Math.round(v * 10) / 10;
/* The year the quiz is about: from October on that is the next one. */
const YEAR = (d => String(d.getFullYear() + (d.getMonth() > 8 ? 1 : 0)))(new Date());

/* ---------- glasses: the wine (.lq) sinks by itself when --v (coupe) or --f (flute) goes from 1 to 0 ---------- */
const COUPE = 'M8 12C10 58 40 71 60 71S110 58 112 12z', FLUTE = 'M14 8C12 92 20 150 40 156 60 150 68 92 66 8z';
const DEFS = `<clipPath id="kq-c"><path d="${COUPE}"/></clipPath><clipPath id="kq-f"><path d="${FLUTE}"/></clipPath>`;
if (typeof document !== 'undefined') document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs></svg>`);
/* t: a letter or number in the glass, e: an icon in the glass, b: with bubbles, v: how full */
const coupe = ({t = '', e = '', b = 0, v = null, s = 44} = {}) => `<path class="g0" d="${COUPE}"/><g clip-path="url(#kq-c)"><g class="lq"${v == null ? '' : ` style="--v:${v}"`}><path class="wn" d="M0 14h120v74H0z"/><path class="sch" d="M0 14h120v4H0z"/>${b ? seq(6, i => `<circle class="bb" cx="${22 + i * 15}" cy="${28 + (i * 17) % 26}" r="${1.4 + (i % 3) * .7}"/>`) : ''}</g></g><path class="ln" d="M8 12C10 58 40 71 60 71S110 58 112 12M60 71V116M32 122q28-9 56 0"/>${t ? `<text class="gt" x="60" y="${r1(41 + s * .36)}" text-anchor="middle" font-size="${s}">${t}</text>` : e ? `<text class="ge" x="60" y="57" text-anchor="middle" font-size="42">${e}</text>` : ''}`;
const flute = (v = null) => `<path class="g0" d="${FLUTE}"/><g clip-path="url(#kq-f)"><g class="lq fl"${v == null ? '' : ` style="--f:${v}"`}><path class="wn" d="M0 10h80v170H0z"/><path class="sch" d="M0 10h80v5H0z"/>${seq(9, i => `<circle class="bb" cx="${26 + (i * 13) % 30}" cy="${26 + i * 14}" r="${1.6 + i % 3}"/>`)}</g></g><path class="ln" d="M14 8C12 92 20 150 40 156 60 150 68 92 66 8M40 156V226M16 233q24-9 48 0"/>`;
const svg = (cls, box, inner) => `<svg class="${cls}" viewBox="${box}" aria-hidden="true">${inner}</svg>`;
const at = (x, y, s, inner, r = 0) => `<g transform="translate(${x} ${y})${r ? ` rotate(${r})` : ''} scale(${s})">${inner}</g>`;
const star = (x, y, r, c = '#FFF3CF') => `<path class="st" d="M${x} ${r1(y - r)}Q${r1(x + r * .09)} ${r1(y - r * .09)} ${x + r} ${y} ${r1(x + r * .09)} ${r1(y + r * .09)} ${x} ${r1(y + r)} ${r1(x - r * .09)} ${r1(y + r * .09)} ${x - r} ${y} ${r1(x - r * .09)} ${r1(y - r * .09)} ${x} ${r1(y - r)}z" fill="${c}"/>`;

/* ---------- mirror ball ---------- */
const ball = R => {
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, out = {}, N = 13;
  for (let i = 0; i < N; i++) {
    const a = -Math.PI / 2 + i * Math.PI / N, b = a + Math.PI / N, m = Math.max(6, Math.round(24 * Math.cos((a + b) / 2)));
    for (let j = 0; j < m; j++) {
      const p = -Math.PI / 2 + j * Math.PI / m, q = p + Math.PI / m, P = (la, lo) => `${r1(R * Math.cos(la) * Math.sin(lo))} ${r1(R * Math.sin(la))}`, lm = (a + b) / 2, lo = (p + q) / 2;
      const v = Math.min(1, Math.max(0, Math.cos(lm) * Math.sin(lo) * -.45 - Math.sin(lm) * .5 + Math.cos(lm) * Math.cos(lo) * .72) * .75 + rnd() * .42);
      const c = v > .86 ? '#FFFFFF' : v > .7 ? '#FFF1CB' : v > .52 ? '#EDC98A' : v > .36 ? '#C6955A' : v > .2 ? '#8B5E44' : '#5A3A35';
      out[c] = (out[c] || '') + `M${P(a, p)}L${P(a, q)}L${P(b, q)}L${P(b, p)}z`;
    }
  }
  return `<circle r="${R}" fill="#3B2523"/><g stroke="#3B2523" stroke-width="${r1(R / 120)}">${Object.entries(out).map(([c, d]) => `<path d="${d}" fill="${c}"/>`).join('')}</g>`;
};
/* ---------- masks: three shapes, ten colours ---------- */
const MASKS = [['#EDC265', '#17130F'], ['#F2B8A5', '#7A2E3A'], ['#FFF8E7', '#B9832F'], ['#7FD0C4', '#0A3B45'], ['#C9A7F0', '#3A1F63'], ['#F28C6A', '#5A1E12'], ['#A9D18E', '#234A1E'], ['#8FB8F0', '#14306B'], ['#F6DDA4', '#8A1F2E'], ['#E58FB8', '#5B1240']];
const maskG = i => {
  const [c, d] = MASKS[i % MASKS.length], k3 = i % 3;
  return `${k3 === 0 ? seq(5, k => `<path transform="rotate(${-52 + k * 26} 100 44)" d="M100 44C78 4 84-34 100-60 116-34 122 4 100 44z" fill="${k % 2 ? d : c}" stroke="${d}" stroke-width="3"/>`) : k3 === 1 ? `<path d="M176 40Q196-20 158-66 150-10 150 30z" fill="${c}" stroke="${d}" stroke-width="3"/><path d="M164 34Q170-30 124-60 126-10 138 30z" fill="${d}" stroke="${c}" stroke-width="2"/>` : seq(7, k => `<circle cx="${28 + k * 24}" cy="${r1(14 - Math.sin((k + .5) * Math.PI / 7) * 26)}" r="9" fill="${k % 2 ? c : d}" stroke="${d}" stroke-width="3"/>`)}<path d="M8 40C28 8 72 18 100 36 128 18 172 8 192 40 198 82 170 112 140 105 120 101 110 84 100 78 90 84 80 101 60 105 30 112 2 82 8 40z" fill="${c}" stroke="${d}" stroke-width="5" stroke-linejoin="round"/><path d="M34 60Q58 36 84 64 58 84 34 60zM166 60Q142 36 116 64 142 84 166 60z" fill="${d}"/><path d="M100 40l8 10-8 12-8-12z" fill="${d}"/>`;
};
/* ---------- bottle, champagne tower ---------- */
const bottleG = `<g class="schuim" fill="#FFF8E7" stroke="#17130F" stroke-width="4"><path d="M49 52C46 24 38 6 26-14H122C104 6 88 24 81 52z"/><circle cx="30" cy="-24" r="26"/><circle cx="72" cy="-52" r="34"/><circle cx="116" cy="-26" r="28"/><circle cx="50" cy="-92" r="19"/><circle cx="102" cy="-108" r="23"/><circle cx="76" cy="-154" r="13"/></g><path class="kurk" transform="rotate(24 126 -222)" d="M104-244h44l-6 26h8v26h-48v-26h8z" fill="#C98F4E" stroke="#17130F" stroke-width="4"/><path d="M46 60V120C46 160 14 170 14 214V398q0 14 14 14H102q14 0 14-14V214C116 170 84 160 84 120V60z" fill="#1E4A3C" stroke="#FFF8E7" stroke-width="4"/><path d="M44 56H86V128C86 146 92 156 98 164L32 164C38 156 44 146 44 128z" fill="#EDC265"/><path d="M40 52h50v14H40z" fill="#B9832F"/><path d="M14 232h102v112H14z" fill="#FFF8E7"/><text x="65" y="302" text-anchor="middle" font-size="42" class="jr">${YEAR}</text><path d="M28 188V226M26 356v30" stroke="#6FA58F" stroke-width="7" stroke-linecap="round"/>`;
/* a record on the player, for a question with music */
const noot = (x, y, s, r = 0) => at(x, y, s, `<path d="M0 0V-52L34-60V-8" fill="none" stroke="#F6DDA4" stroke-width="7" stroke-linejoin="round"/><ellipse cx="-9" cy="2" rx="12" ry="9" fill="#F6DDA4"/><ellipse cx="25" cy="-6" rx="12" ry="9" fill="#F6DDA4"/>`, r);
const recordG = `<g transform="translate(150 158)"><circle r="136" fill="#2B241B" stroke="#EDC265" stroke-width="5"/><g fill="none" stroke="#7C6638" stroke-width="2">${[118, 104, 90, 76, 62].map(x => `<circle r="${x}"/>`).join('')}</g><g class="draait"><path d="M0-118A118 118 0 0 1 60-101L31-53A62 62 0 0 0 0-62zM0 118A118 118 0 0 1-60 101L-31 53A62 62 0 0 0 0 62z" fill="#FFF8E7" opacity=".13"/><circle r="46" fill="#EDC265"/>${star(0, 0, 34, '#17130F')}</g><circle r="6" fill="#FFF8E7"/></g><path d="M282 20V120L214 196" fill="none" stroke="#FFF8E7" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><path d="M222 172l20 18-26 26-16-14z" fill="#FFF8E7"/><circle cx="282" cy="20" r="15" fill="#EDC265"/>`;
/* n glasses, filled up to number 'now'; pink ones are worth three points */
const towerRows = n => Math.ceil((Math.sqrt(8 * n + 1) - 1) / 2);
const towerG = (n, now, pink) => {
  let k = 0, o = ''; const R = towerRows(n);
  for (let r = 0; r < R; r++) { const c = Math.min(r + 1, n - k), wide = r + 1; for (let i = 0; i < c; i++) { k++; o += `<g class="gl${k <= now ? '' : ' leeg'}${pink(k) ? ' roze' : ''}${k === now ? ' nu' : ''}" transform="translate(${r1((R - wide) * 66 + i * 132)} ${r * 124})">${k === now ? '<ellipse class="ring" cx="60" cy="40" rx="68" ry="50"/>' : ''}${coupe({t: k, s: 38})}</g>`; } }
  return o;
};
const tower = (n, now, pink) => { const R = towerRows(n); return svg('toren', `-10 -14 ${R * 132 + 8} ${R * 124 + 26}`, towerG(n, now, pink)); };

/* ---------- one large drawing per round, 400 by 400 ---------- */
const DRAW = {__proto__: null,
  wereld: () => `<g transform="translate(200 118)"><circle r="104" fill="#17606B"/><g fill="none" stroke="#F6DDA4" stroke-width="4"><circle r="104"/><ellipse rx="38" ry="104"/><ellipse rx="76" ry="104"/><path d="M0-104V104M-104 0H104M-90-52H90M-90 52H90"/></g><g fill="#EDC265"><circle cx="-52" cy="-34" r="9"/><circle cx="64" cy="-22" r="9" fill="#F2A08A"/><circle cx="10" cy="-66" r="9"/><circle cx="-12" cy="22" r="9" fill="#F2A08A"/></g></g><g class="gl ijl">${at(12, 88, 3.13, coupe({b: 1, v: .9}).replace(/<path class="ln".*/, ''))}${at(12, 88, 3.13, `<path class="ln" d="M8 12C10 58 40 71 60 71S110 58 112 12M60 71V92M36 97q24-8 48 0" style="stroke-width:3"/>`)}</g>${star(52, 44, 30)}${star(352, 62, 40)}${star(372, 172, 18)}${star(28, 128, 16)}`,
  belgie: () => `<g class="gl">${at(76, 42, 1.42, flute(.72), 14)}</g><g class="gl donker">${at(212, 70, 1.42, flute(.72), -14)}</g><path d="M70 372h86" stroke="#17130F" stroke-width="0"/>${star(200, 36, 44, '#D9902F')}${star(120, 26, 20, '#EDC265')}${star(282, 26, 20, '#A86F1B')}${star(200, 108, 14, '#C0392B')}`,
  menu: () => `<g transform="rotate(-6 200 200)"><path d="M70 20H330V384H70z" fill="#FFF8E7"/><path d="M82 32H318V372H82z" fill="none" stroke="#B9832F" stroke-width="4"/><text x="200" y="104" text-anchor="middle" font-size="60" class="jr">Menu</text>${seq(5, i => `<path d="M${[128, 146, 118, 152, 134][i]} ${148 + i * 42}H${[272, 254, 282, 248, 266][i]}" stroke="#17130F" stroke-width="9" stroke-linecap="round"/><path d="M182 ${169 + i * 42}h36" stroke="#D9AC55" stroke-width="3"/>`)}</g><g transform="translate(300 300) rotate(-42)"><path d="M-150-15H60V15H-150z" fill="#EDC265"/><path d="M-150-5H60V5H-150z" fill="#D9902F"/><path d="M60-15 104 0 60 15z" fill="#FFF8E7"/><path d="M88-5 104 0 88 5z" fill="#17130F"/><path d="M-172-15h22v30h-22z" fill="#F2A08A"/></g>${star(48, 60, 26)}${star(364, 120, 34)}`,
  theater: () => `<path d="M150-30H250L390 400H10z" fill="#EDC265" opacity=".22"/><g transform="translate(200 214)"><g transform="rotate(-12 -130 -74)"><path d="M-130-112H130V-72H-130z" fill="#17130F" stroke="#FFF8E7" stroke-width="5"/><path d="M-104-112h42l-26 40h-42zM-26-112h42l-26 40h-42zM52-112h42l-26 40h-42z" fill="#FFF8E7"/></g><path d="M-130-66H130V112H-130z" fill="#17130F" stroke="#FFF8E7" stroke-width="5"/><path d="M-130-66H130V-28H-130z" fill="#EDC265" stroke="#FFF8E7" stroke-width="5"/>${star(0, 44, 56, '#F6DDA4')}</g>${star(52, 74, 26)}${star(352, 58, 34)}`,
  tafel: () => `<circle cx="200" cy="200" r="138" fill="#fff" stroke="#17130F" stroke-width="10"/><circle cx="200" cy="200" r="112" fill="none" stroke="#D9AC55" stroke-width="6"/><g transform="rotate(-12 200 200)"><path d="M150 150 200 262 250 150 200 178z" fill="#C98F4E" stroke="#17130F" stroke-width="6" stroke-linejoin="round"/><path d="M200 178V262" stroke="#17130F" stroke-width="5"/></g><g stroke="#17130F" stroke-width="10" stroke-linecap="round" fill="none"><path d="M28 60V122Q28 140 40 140T52 122V60M40 60V340"/><path d="M362 340V60Q336 92 340 190H362" fill="#fff"/></g>`,
  disco: () => `<path d="M200-40V60" stroke="#2B1410" stroke-width="8"/>${at(200, 210, 1, ball(154))}${star(62, 92, 44, '#fff')}${star(332, 128, 28, '#fff')}${star(300, 340, 36, '#fff')}`,
  toren: () => `<g transform="translate(22 10) scale(.545)">${towerG(15, 15, k => k % 3 === 0)}</g>${star(60, 70, 34)}${star(344, 92, 26)}`,
  masker: () => `${at(18, 74, .98, maskG(3), -8)}${at(190, 166, 1, maskG(1), 7)}${at(44, 282, 1.02, maskG(0), -5)}${star(330, 60, 34)}${star(26, 236, 20)}${star(356, 330, 24)}`,
  loper: () => `<path d="M132-20H268L390 400H10z" fill="#A61E36"/><path d="M132-20 10 400M268-20 390 400" stroke="#EDC265" stroke-width="7"/><g transform="translate(200 214) rotate(-5)"><path d="M-128-6 0-104 128-6V124H-128z" fill="#C98F2F"/><path d="M-106-128H106V60H-106z" fill="#FFF8E7"/><path d="M-94-116H94V50H-94z" fill="none" stroke="#C9A04C" stroke-width="4"/><text x="0" y="-22" text-anchor="middle" font-size="76" class="jr">${YEAR - 1}</text><path d="M-128-6-128 124H128V-6L0 74z" fill="#EDC265"/><path d="M-128 124-22 42M128 124 22 42" stroke="#B9832F" stroke-width="4"/><circle cy="74" r="27" fill="#8E1B2E" stroke="#6B1023" stroke-width="4"/>${star(0, 74, 17, '#F6DDA4')}</g>${star(52, 92, 32)}${star(350, 78, 40)}${star(366, 262, 22)}`,
  finale: () => `${at(148, 178, .52, bottleG, 0)}${star(76, 92, 44)}${star(322, 66, 32)}${star(338, 190, 46)}${star(70, 250, 22)}`,
};
window.kqTheme = r => {
  if (!r) return '';
  if (DRAW[r.theme]) return r.theme;
  if (r.kind === 'tie') return 'finale';
  if (r.kind === 'fam' || r.sub === 'fam') return 'masker';
  if (r.sub === '369') return 'toren';
  const n = Number(/^r([1-7])$/.exec(r.round || r.id || '')?.[1] || r.n || 1);
  return ORDER[(n - 1) % 7];
};
window.kqThemes = Object.keys(DRAW);
const made = {__proto__: null}, once = (k, f) => made[k] = made[k] || f();
window.kqScene = t => DRAW[t] ? once('s-' + t, () => `<svg class="scene" data-k="scene-${t}" viewBox="0 0 400 400" aria-hidden="true">${DRAW[t]()}</svg>`) : '';
window.kqArt = {
  year: YEAR,
  glass: (o = {}) => svg('gl' + (o.cls ? ' ' + o.cls : ''), '0 0 120 130', coupe(o)),
  flute: (cls = '') => svg('gl ft' + (cls ? ' ' + cls : ''), '0 0 80 240', flute()),
  mask: i => once('m-' + i, () => svg('msk', '0 -70 200 185', maskG(i))),
  ball: () => once('ball', () => svg('bol', '-322 -462 644 784', `<path d="M0-462V-300" stroke="#2B1410" stroke-width="8"/>${ball(318)}`)),
  record: () => once('record', () => svg('lpp', '0 0 300 300', recordG + noot(28, 66, .8, -8) + noot(238, 288, .62, 10))),
  bottle: () => once('bottle', () => svg('fles', '-10 -260 170 680', bottleG)),
  tower,
  stars: () => once('stars', () => svg('stars', '0 0 200 100', star(34, 40, 22) + star(168, 34, 30) + star(150, 84, 14) + star(52, 82, 12))),
  /* for the picture of the final standings: a row of glasses that needs no style sheet */
  band: () => { const css = '.g0{fill:#fff;opacity:.12}.wn{fill:#EDC265}.sch{fill:#FFF3CF}.bb{fill:#FFF8E7}.roze .wn{fill:#F2A08A}.ln{fill:none;stroke:#FFF8E7;stroke-width:4;stroke-linecap:round}'; return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="180" viewBox="0 0 1080 180"><defs>${DEFS}</defs><style>${css}</style>${seq(9, i => `<g class="${i % 3 === 2 ? 'roze' : ''}">${at(30 + i * 114, i % 2 ? 46 : 26, .96, `<g>${coupe({b: 1}).replace('class="lq"', `transform="translate(0 ${[6, 14, 2, 18, 8][i % 5]})"`)}</g>`)}</g>`)}${seq(8, i => star(144 + i * 114, i % 2 ? 24 : 40, i % 2 ? 14 : 9, '#F6DDA4'))}</svg>`; },
};
})();
