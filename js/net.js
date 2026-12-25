/* Nieuwjaarsquiz, losstaande versie.
   Vervangt de Claude-database door een eigen opslag over openbare MQTT-servers:
   - elke quiz heeft een code; onderwerp en sleutel worden uit die code afgeleid,
     alles wat over de servers gaat is versleuteld (AES-GCM);
   - elk toestel verbindt met alle servers tegelijk, de nieuwste versie van elk
     document wint; de jury vult servers aan die iets missen;
   - de antwoordsleutel zit versleuteld in de pagina en opent met de pincode;
   - berichten van de jury dragen een kenmerk dat enkel wie de pincode kent kan maken;
   - het scoreboek ('game/book') wordt per punt samengevoegd, zodat twee juryschermen
     elkaars werk niet overschrijven. */
(function () {
'use strict';

const DEFAULT_BROKERS = [
  {id: 'emqx', name: 'EMQX', url: 'wss://broker.emqx.io:8084/mqtt'},
  {id: 'hivemq', name: 'HiveMQ', url: 'wss://broker.hivemq.com:8884/mqtt'},
  {id: 'eclipse', name: 'Eclipse', url: 'wss://mqtt.eclipseprojects.io:443/mqtt'},
];
let BROKERS = DEFAULT_BROKERS;
try { const t = JSON.parse(localStorage.getItem('nj-test-brokers') || 'null'); if (Array.isArray(t) && t.length) BROKERS = t; } catch (e) {}

window.kqNow = window.kqNow || (() => Date.now());
const te = new TextEncoder(), td = new TextDecoder();
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const rand = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; };
const hex = a => Array.from(a, x => x.toString(16).padStart(2, '0')).join('');
const unhex = s => Uint8Array.from(s.match(/../g) || [], x => parseInt(x, 16));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};
function newCode() {
  let s = '';
  while (s.length < 6) { const x = rand(1)[0]; if (x < 248) s += ALPHA[x % 31]; }
  return s;
}
const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const validCode = c => c.length === 6 && [...c].every(ch => ALPHA.includes(ch));
const fmtCode = c => c.slice(0, 3) + ' ' + c.slice(3);
function concat(...arrs) {
  let n = 0; for (const a of arrs) n += a.length;
  const o = new Uint8Array(n); let i = 0;
  for (const a of arrs) { o.set(a, i); i += a.length; }
  return o;
}
async function sha256(s) { return new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(s))); }

/* ---------------- MQTT 3.1.1 over WebSocket (minimal client) ---------------- */
const u16 = n => new Uint8Array([n >> 8, n & 255]);
const mstr = s => { const b = te.encode(s); return concat(u16(b.length), b); };
function pkt(h, parts) {
  const body = concat(...parts), len = [];
  let x = body.length;
  do { let d = x % 128; x = Math.floor(x / 128); if (x > 0) d |= 128; len.push(d); } while (x > 0);
  return concat(new Uint8Array([h, ...len]), body);
}

class Mqtt {
  constructor(broker, h) {
    Object.assign(this, {b: broker, h, ws: null, state: 'idle', pid: 0, buf: new Uint8Array(0), wait: 800,
      acks: new Map(), lastIn: 0, sess: 0, synced: false, seen: new Map(), pending: 0, cid: '', fails: 0});
  }
  start() { this.open(); setInterval(() => this.tick(), 5000); }
  open() {
    clearTimeout(this.rt);
    this.state = 'connecting'; this.h.status();
    let ws;
    try { ws = new WebSocket(this.b.url, ['mqtt']); } catch (e) { this.state = 'down'; this.fails++; this.h.status(); return this.retry(); }
    this.ws = ws; ws.binaryType = 'arraybuffer'; this.buf = new Uint8Array(0);
    const to = setTimeout(() => { if (this.ws === ws && this.state !== 'up') this.kill(); }, 12000);
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.cid = 'kq' + hex(rand(8));
      this.send(pkt(0x10, [mstr('MQTT'), new Uint8Array([4, 2, 0, 30]), mstr(this.cid)]));
    };
    ws.onmessage = e => { if (this.ws === ws) { this.lastIn = Date.now(); this.feed(new Uint8Array(e.data)); } };
    ws.onclose = ws.onerror = () => { clearTimeout(to); if (this.ws === ws) this.kill(); };
  }
  kill() {
    const ws = this.ws; this.ws = null;
    if (ws) { ws.onclose = ws.onerror = ws.onmessage = ws.onopen = null; try { ws.close(); } catch (e) {} }
    const was = this.state;
    this.state = 'down'; this.acks.clear();
    if (was !== 'up') this.fails++;
    this.h.down(this);
    this.retry();
  }
  retry() { clearTimeout(this.rt); this.rt = setTimeout(() => this.open(), this.wait); this.wait = Math.min(this.wait * 2, 15000); }
  nudge() {
    if (this.state === 'down') { this.wait = 800; this.open(); }
    else if (this.state === 'up' && Date.now() - this.lastIn > 20000) this.kill();
  }
  tick() {
    if (this.state !== 'up') return;
    if (Date.now() - this.lastIn > 40000) return this.kill();
    /* Something sent was never confirmed: the line is dead. Reconnecting sends it again. */
    for (const a of this.acks.values()) if (Date.now() - a.t > 10000) return this.kill();
    this.send(new Uint8Array([0xC0, 0]));
  }
  send(bytes) { try { if (this.ws && this.ws.readyState === 1) { this.ws.send(bytes); return true; } } catch (e) {} return false; }
  feed(chunk) {
    const b = this.buf.length ? concat(this.buf, chunk) : chunk;
    let off = 0;
    while (b.length - off >= 2) {
      let mul = 1, len = 0, i = off + 1, byte, ok = true;
      do {
        if (i >= b.length) { ok = false; break; }
        byte = b[i++]; len += (byte & 127) * mul; mul *= 128;
      } while ((byte & 128) && mul <= 2097152);
      if (!ok || b.length - i < len) break;
      const h = b[off], p = b.slice(i, i + len);
      off = i + len;
      try { this.packet(h, p); } catch (e) { console.warn('mqtt', e); }
      if (!this.ws) return;
    }
    this.buf = b.slice(off);
  }
  packet(h, p) {
    const t = h >> 4;
    if (t === 2) {
      if (p[1] !== 0) return this.kill();
      this.state = 'up'; this.wait = 800; this.fails = 0; this.h.up(this);
    } else if (t === 3) {
      const qos = (h >> 1) & 3, retain = !!(h & 1);
      const tl = (p[0] << 8) | p[1], topic = td.decode(p.subarray(2, 2 + tl));
      let o = 2 + tl;
      if (qos > 0) { const id = (p[o] << 8) | p[o + 1]; o += 2; this.send(new Uint8Array([qos === 1 ? 0x40 : 0x50, 2, id >> 8, id & 255])); }
      this.h.msg(this, topic, p.slice(o), retain);
    } else if (t === 4 || t === 9) {
      const id = (p[0] << 8) | p[1], f = this.acks.get(id);
      this.acks.delete(id); if (f) f.f();
    } else if (t === 6) {
      this.send(new Uint8Array([0x70, 2, p[0], p[1]]));
    }
  }
  nextId() { this.pid = this.pid % 65535 + 1; return this.pid; }
  subscribe(topics) {
    const id = this.nextId(), parts = [u16(id)];
    for (const t of topics) parts.push(mstr(t), new Uint8Array([1]));
    return new Promise(res => { this.acks.set(id, {f: res, t: Date.now()}); this.send(pkt(0x82, parts)); });
  }
  publish(topic, payload, retain, onAck) {
    const id = this.nextId();
    if (onAck) this.acks.set(id, {f: onAck, t: Date.now()});
    return this.send(pkt(0x32 | (retain ? 1 : 0), [mstr(topic), u16(id), payload]));
  }
}

/* ---------------- scorebook: merged per entry ----------------
   The book is cut into leaves ('q/r1q1/<team>', 'act/r3/g1/<team>', ...). Every leaf has its own stamp and the
   newest stamp wins, so two jury devices can work at the same time. A stamp without a value means: removed.
   'ep' (epoch) changes when the jury wipes everything; a newer epoch replaces the whole book. */
const BOOK = 'game/book';
const DEPTH = {q: 2, act: 3, jokers: 2, jsnap: 1, qat: 1, shuts: 1, fam: 1, shown: 1};
const stampOf = (v, w) => v.toString(36).padStart(9, '0') + String(w).slice(-4);
function splitBook(d) {
  const m = new Map();
  const walk = (v, depth, key) => {
    if (depth === 0) { m.set(key, v); return; }
    if (!v || typeof v !== 'object') return;
    if (depth === 1 && key.startsWith('q/')) m.set(key + '/', 1);
    if (Array.isArray(v)) { for (const id of v) m.set(key + '/' + id, 1); return; }
    for (const k in v) walk(v[k], depth - 1, key + '/' + k);
  };
  for (const k in d || {}) if (d[k] !== undefined) walk(d[k], DEPTH[k] || 0, k);
  return m;
}
function joinBook(m) {
  const d = {q: {}, act: {}, jokers: {}, jsnap: {}};
  for (const [key, val] of m) {
    const parts = key.split('/'), last = parts.pop();
    if (key.includes('__proto__')) continue;
    if (parts[0] === 'jokers') { (d.jokers[parts[1]] ??= []).push(last); continue; }
    let o = d; for (const x of parts) o = o[x] ??= {};
    if (last) o[last] = val;
  }
  return d;
}
function stampsOf(e) {
  if (e.f) return e.f;
  const f = {}, t = stampOf(e.v, e.w); for (const k of splitBook(e.d).keys()) f[k] = t; return f;
}
function mergeBook(a, b) {
  const ea = a.d?.ep || 0, eb = b.d?.ep || 0;
  if (!a.d || eb > ea) return {d: b.d, f: b.f, isA: false, isB: true};
  if (!b.d || eb < ea) return {d: a.d, f: a.f, isA: true, isB: false};
  const fa = stampsOf(a), fb = stampsOf(b), la = splitBook(a.d), lb = splitBook(b.d), out = new Map(), f = {};
  let isA = true, isB = true;
  for (const k of new Set([...Object.keys(fa), ...Object.keys(fb)])) {
    const useB = !(k in fa) || (k in fb && fb[k] > fa[k]);
    f[k] = useB ? fb[k] : fa[k];
    if (f[k] !== fa[k]) isA = false;
    if (f[k] !== fb[k]) isB = false;
    const src = useB ? lb : la;
    if (src.has(k)) out.set(k, src.get(k));
  }
  return {d: joinBook(out), f, isA, isB};
}
/* Puts the changes between 'base' and 'd' on top of the current book. */
function editBook(cur, d, base, stamp) {
  const next = splitBook(d);
  if (!cur || !cur.d || (d.ep || 0) > (cur.d.ep || 0)) { const f = {}; for (const k of next.keys()) f[k] = stamp; return {d: joinBook(next), f}; }
  if ((d.ep || 0) < (cur.d.ep || 0)) return null; /* made on a book that was wiped meanwhile */
  const from = splitBook(base), out = splitBook(cur.d), f = Object.assign({}, stampsOf(cur));
  for (const [k, v] of next) if (!from.has(k) || JSON.stringify(from.get(k)) !== JSON.stringify(v)) { out.set(k, v); f[k] = stamp; }
  for (const k of from.keys()) if (!next.has(k)) { out.delete(k); f[k] = stamp; }
  return {d: joinBook(out), f};
}

/* ---------------- replicated document store ---------------- */
function createStore(o) {
  const cache = new Map(), listeners = new Set(), conns = [];
  let ready = false, saveT = null, offset = 0, netT = null, firstSync = 0, readyT = null;
  const samples = [], acked = new Map(), clockKey = 'nj-clock';
  { const c = Number(ls.get(clockKey)); if (!o.host && isFinite(c)) offset = c; }
  const kOf = e => e.v + '|' + e.w;
  const owns = p => o.host || p === 'teams/' + o.uid || p === 'answers/' + o.uid;
  /* The jury keeps everything on the device, a phone only its own team and answers (so a reload loses nothing). */
  const dataKey = o.host ? 'nj-data-' + o.code : 'nj-mine-' + o.code + '-' + o.uid;
  try {
    const j = JSON.parse(ls.get(dataKey) || '{}');
    for (const [p, e] of Object.entries(j)) if (owns(p) && e && typeof e.v === 'number' && typeof e.w === 'string') cache.set(p, e);
  } catch (e) {}

  /* A jury device adds a line with a mark (HMAC) that needs the pincode; other jury and tv devices check it. */
  async function encrypt(obj) {
    const iv = rand(12); let txt = JSON.stringify(obj);
    if (o.markKey) txt += '\n' + hex(new Uint8Array(await crypto.subtle.sign('HMAC', o.markKey, te.encode(txt))));
    const ct = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, o.key, te.encode(txt)));
    return concat(iv, ct);
  }
  async function decrypt(b) {
    if (b.length < 29) return null;
    const txt = td.decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: b.subarray(0, 12)}, o.key, b.subarray(12)));
    const cut = txt.indexOf('\n'), body = cut < 0 ? txt : txt.slice(0, cut), m = JSON.parse(body);
    if (o.markKey && m) m.jury = cut > 0 && await crypto.subtle.verify('HMAC', o.markKey, unhex(txt.slice(cut + 1)), te.encode(body));
    return m;
  }

  function net() {
    clearTimeout(netT);
    netT = setTimeout(() => { window.dispatchEvent(new Event('kq-net')); }, 30);
  }
  function persist(path) {
    if (!owns(path)) return;
    const save = () => { const j = {}; for (const [p, e] of cache) if (owns(p)) j[p] = e; ls.set(dataKey, JSON.stringify(j)); };
    clearTimeout(saveT);
    if (o.host) saveT = setTimeout(save, 300); else save();
  }
  function changed(path) {
    persist(path);
    if (!ready) return;
    for (const l of listeners) if (l.match(path)) l.fire();
    if (path === 'game/room') roomCheck();
  }
  async function pub(c, path, e) {
    c.seen.set(path, kOf(e));
    const sess = c.sess;
    let bytes;
    try { bytes = await encrypt({p: path, d: e.d, v: e.v, w: e.w, f: e.f, s: kqNow(), a: o.uid}); } catch (err) { return; }
    if (c.sess !== sess || c.state !== 'up') return;
    c.publish(o.prefix + '/' + path, bytes, true, () => confirm(path, e));
  }
  /* What is certainly on a server: only then a phone may say 'saved'. */
  function confirm(path, e) {
    const a = acked.get(path);
    if (a && a.v >= e.v) return;
    acked.set(path, e); net();
  }
  const send = (path, e) => { for (const c of conns) if (c.state === 'up' && c.synced) pub(c, path, e); };
  function heal(c) {
    for (const [p, e] of cache) if (owns(p) && !p.startsWith('quiz/') && c.seen.get(p) !== kOf(e)) pub(c, p, e);
  }
  const relayT = new Map();
  function relaySoon(path) {
    if (relayT.has(path)) return;
    relayT.set(path, setTimeout(() => {
      relayT.delete(path);
      const e = cache.get(path); if (!e) return;
      for (const c of conns) if (c.state === 'up' && c.synced && c.seen.get(path) !== kOf(e)) pub(c, path, e);
    }, 300));
  }
  function helloSoon(c) {
    clearTimeout(c.helloT);
    const sess = c.sess;
    c.helloT = setTimeout(() => { if (c.sess === sess && c.state === 'up' && c.synced) { c.seen = new Map(); heal(c); } }, 700);
  }
  /* The clock of the device that runs the quiz is the reference for all timers. */
  let clockBy = null;
  function clock(at, by) {
    if (by !== clockBy) { clockBy = by; samples.length = 0; }
    samples.push(at - Date.now()); if (samples.length > 8) samples.shift();
    const est = Math.max(...samples), was = offset;
    offset = Math.abs(est) > 1500 ? est : 0;
    if (!o.host) ls.set(clockKey, String(offset));
    if (Math.abs(offset - was) > 500) net();
  }
  window.kqNow = () => Date.now() + offset;

  /* Every device tells now and then that it is there, so the jury sees which phone or tv dropped out.
     '1' = phone on, '0' = phone locked or in another app, 'tv0'..'tv2' = tv without sound, sound blocked, sound on. */
  const alive = new Map(), aliveId = o.host ? 'h-' + hex(rand(4)) : o.uid;
  let aliveSig = '';
  function ping() {
    const say = window.kqTell ? window.kqTell() : '1';
    for (const c of conns) if (c.state === 'up' && c.synced) c.publish(o.prefix + '/sys/alive/' + aliveId, te.encode(say), false);
  }
  const fresh = a => Date.now() - a.t < 25000;
  function aliveCheck() {
    const sig = JSON.stringify([...alive].map(([id, a]) => [id, a.s, fresh(a)])) + (firstSync && Date.now() - firstSync > 25000);
    if (sig !== aliveSig) { aliveSig = sig; net(); }
  }
  function heard(id, say) { if (id !== aliveId) { alive.set(id, {s: say, t: Date.now()}); aliveCheck(); } }
  setInterval(ping, 8000);
  if (o.host) setInterval(aliveCheck, 3000);
  function phone(uid) {
    if (uid === o.uid) return 'ok';
    const a = alive.get(uid);
    if (!a) return firstSync && Date.now() - firstSync > 25000 ? 'weg' : '?';
    return !fresh(a) ? 'weg' : a.s === '0' ? 'slaapt' : 'ok';
  }

  async function onMsg(c, topic, payload, retained) {
    if (!topic.startsWith(o.prefix + '/')) return;
    const path = topic.slice(o.prefix.length + 1);
    if (path.startsWith('sys/')) {
      if (path === 'sys/sync/' + c.cid && c.onMarker) c.onMarker();
      else if (o.host && path.startsWith('sys/alive/')) heard(path.slice(10), td.decode(payload.subarray(0, 4)));
      else if (o.host && path.startsWith('sys/hello/') && path !== 'sys/hello/' + c.cid && c.synced) helloSoon(c);
      return;
    }
    if (path.startsWith('quiz/') || !payload.length) return;
    const sess = c.sess;
    c.pending++;
    let m = null;
    try { m = await decrypt(payload); } catch (e) { m = null; } finally { c.pending--; }
    if (!m || m.p !== path || typeof m.v !== 'number' || typeof m.w !== 'string') return;
    if (m.v > Date.now() + 366 * 864e5) return;
    const cur = cache.get(path), [kind, id] = path.split('/');
    /* Jury and tv only accept from a phone what belongs to that phone; everything else needs the jury mark. */
    if (o.host && !m.jury && !((kind === 'teams' || kind === 'answers') && id === m.w && !id.startsWith('papier'))) {
      if (cur) {
        const e = m.v < cur.v ? cur : Object.assign({}, cur, {v: Math.max(Date.now(), m.v + 1), w: o.uid});
        cache.set(path, e); persist(path); send(path, e);
      } else if (ready && ['game/state', 'game/book', 'game/room'].includes(path)) {
        const e = {d: null, v: Math.max(Date.now(), m.v + 1), w: o.uid};
        cache.set(path, e); persist(path); send(path, e); /* phones that believed it go back too */
      }
      return;
    }
    if (c.sess === sess) c.seen.set(path, kOf(m));
    const cmp = cur ? (m.v - cur.v) || (m.w > cur.w ? 1 : m.w < cur.w ? -1 : 0) : 1;
    if (m.w === o.uid) { if (retained) c.kept = true; else if (cmp === 0) c.echo = true; }
    const lead = path === 'game/state' ? m : cache.get('game/state');
    if (!retained && kind === 'game' && typeof m.s === 'number' && m.a && m.a !== o.uid && lead && m.a === lead.w) clock(m.s, m.a);
    if (path === BOOK && cur) {
      const x = mergeBook(cur, m);
      if (!(cmp > 0 ? x.isB : x.isA)) {
        const top = cmp > 0 ? m : cur;
        const e = {d: x.d, f: x.f, v: o.host ? Math.max(Date.now(), top.v + 1) : top.v, w: o.host ? o.uid : top.w};
        cache.set(path, e); changed(path);
        if (o.host) send(path, e);
        return;
      }
    }
    if (cmp > 0) {
      cache.set(path, {d: m.d === undefined ? null : m.d, v: m.v, w: m.w, f: m.f});
      confirm(path, cache.get(path));
      changed(path);
      if (o.host) relaySoon(path);
    } else if (cmp === 0) confirm(path, cur);
    else if (owns(path) && c.synced && c.sess === sess) pub(c, path, cur);
  }
  function topics(c) {
    return o.host ? [o.prefix + '/#']
      : [o.prefix + '/game/+', o.prefix + '/teams/+', o.prefix + '/answers/' + o.uid, o.prefix + '/sys/sync/' + c.cid];
  }
  function synced(c) {
    heal(c);
    c.publish(o.prefix + '/sys/hello/' + c.cid, te.encode('1'), false);
    if (!firstSync) firstSync = Date.now();
    ping();
    tryReady();
    net();
  }
  /* A jury or tv device without the scores may not conclude from one server that the quiz is new: that server
     may simply not keep anything. Give the other servers and devices time to answer first, otherwise an
     empty scorebook would overwrite the real one. */
  function tryReady() {
    clearTimeout(readyT);
    if (ready) return;
    if (o.host && !(cache.get('game/book') || {}).d) {
      const waited = Date.now() - firstSync, settled = conns.every(c => c.synced || c.fails > 0);
      if (waited < 2500 || (!settled && waited < 8000)) { readyT = setTimeout(tryReady, 250); return; }
    }
    ready = true;
    const rm = (cache.get('game/room') || {}).d;
    if (o.host && !rm) localWrite('game/room', {created: Date.now()});
    else if (o.host && rm.next && hashNow() === 'jury') localWrite('game/room', {created: rm.created}); /* old quiz opened again on purpose */
    else if (rm?.next) return roomCheck();
    for (const l of listeners) l.fire();
    setTimeout(roomCheck, 4000);
  }
  const H = {
    status: net,
    up(c) {
      const sess = ++c.sess;
      c.synced = false; c.seen = new Map(); net();
      c.subscribe(topics(c)).then(() => {
        if (c.sess !== sess) return;
        const t0 = Date.now();
        const done = () => {
          if (c.sess !== sess || c.synced || c.state !== 'up') return;
          if (c.pending > 0) return setTimeout(done, 100);
          c.synced = true; synced(c);
        };
        c.onMarker = () => setTimeout(done, Math.max(0, 700 - (Date.now() - t0)));
        c.publish(o.prefix + '/sys/sync/' + c.cid, te.encode('1'), false);
        setTimeout(done, 5000);
      });
    },
    down(c) { c.sess++; c.synced = false; c.onMarker = null; net(); },
    msg: onMsg,
  };

  function localWrite(path, d, base) {
    const cur = cache.get(path);
    const e = {d: d == null ? null : clone(d), v: Math.max(Date.now(), cur ? cur.v + 1 : 0), w: o.uid};
    if (path === BOOK && d) {
      const x = editBook(cur, e.d, base === undefined ? cur?.d : base, stampOf(e.v, e.w));
      if (!x) { changed(path); return; }
      Object.assign(e, x);
    }
    cache.set(path, e);
    changed(path);
    send(path, e);
  }

  /* team side: does this quiz exist? */
  let missing = false, moving = false;
  function roomCheck() {
    /* The quizmaster made a new code: every open device moves along. */
    const next = (cache.get('game/room') || {}).d?.next;
    if (ready && !moving && next && validCode(String(next)) && next !== o.code) { moving = true; o.onNext?.(next); return; }
    if (o.host || !ready) return;
    const has = !!(cache.get('game/room') || {}).d;
    if (has === !missing) return;
    missing = !has;
    window.dispatchEvent(new Event('kq-room'));
  }

  const meta = () => ({fromCache: !ready, hasPendingWrites: false});
  function snap(path) {
    if (path === 'quiz/all') {
      const q = o.host ? o.quiz : null;
      return {id: 'all', exists: !!q, data: () => clone(q || undefined), metadata: meta()};
    }
    const e = cache.get(path), exists = !!(e && e.d != null);
    return {id: path.split('/').pop(), exists, data: () => exists ? clone(e.d) : undefined, metadata: meta()};
  }
  const deny = () => Promise.reject({code: 'permission_denied', message: 'Geen toegang'});
  const merge = (a, b) => {
    for (const k in b) {
      if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) merge(a[k], b[k]);
      else a[k] = b[k];
    }
    return a;
  };
  function addL(l) { listeners.add(l); if (ready) setTimeout(l.fire, 0); return () => listeners.delete(l); }
  function doc(path) {
    return {
      id: path.split('/').pop(), path,
      async get() { return snap(path); },
      async set(v) { if (path.startsWith('quiz/') || !owns(path)) return deny(); localWrite(path, v); },
      async edit(v, base) { if (!owns(path)) return deny(); localWrite(path, v, base || null); },
      async update(v) {
        if (path.startsWith('quiz/') || !owns(path)) return deny();
        const cur = cache.get(path);
        if (!cur || cur.d == null || typeof cur.d !== 'object') throw {code: 'invalid_argument', message: 'Document bestaat niet'};
        localWrite(path, merge(clone(cur.d), clone(v)));
      },
      async delete() { if (path.startsWith('quiz/') || !owns(path)) return deny(); localWrite(path, null); },
      onSnapshot(next) { return addL({match: p => p === path, fire: () => next(snap(path))}); },
    };
  }
  function collection(name) {
    const docs = () => [...cache.keys()].filter(p => p.startsWith(name + '/') && p.split('/').length === 2 && cache.get(p).d != null).sort().map(snap);
    return {
      path: name, doc: id => doc(name + '/' + id),
      onSnapshot(next) {
        return addL({match: p => p.startsWith(name + '/') && p.split('/').length === 2,
          fire: () => { const d = docs(); next({docs: d, size: d.length, empty: !d.length, metadata: meta(), docChanges: () => [], forEach: f => d.forEach(f)}); }});
      },
    };
  }

  for (const b of BROKERS) { const c = new Mqtt(b, H); conns.push(c); c.start(); }
  for (const ev of ['online', 'focus', 'pageshow', 'resume']) addEventListener(ev, () => conns.forEach(c => c.nudge()));
  document.addEventListener('resume', () => conns.forEach(c => c.nudge()));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) conns.forEach(c => c.nudge()); });

  return {
    db: {doc, collection},
    write: localWrite,
    conns,
    entry: path => cache.get(path),
    teamIds: () => [...cache.keys()].filter(p => p.startsWith('teams/') && cache.get(p).d).map(p => p.slice(6)),
    sent: path => acked.get(path)?.d,
    isReady: () => ready,
    isMissing: () => missing,
    ping, phone,
    tvs: () => [...alive.values()].filter(a => fresh(a) && a.s.startsWith('tv')).map(a => a.s),
    async moveTo(next) {
      moving = true;
      localWrite('game/room', Object.assign({created: Date.now()}, (cache.get('game/room') || {}).d, {next}));
      const t0 = Date.now(), done = () => acked.get('game/room')?.d?.next === next;
      while (Date.now() - t0 < (done() ? 600 : 2500)) await new Promise(f => setTimeout(f, 50));
    },
    online: () => conns.filter(c => c.state === 'up' && c.synced).length,
  };
}

/* ---------------- gate: pincode, quizcode ---------------- */
/* The code is short, so guessing is made slow: every attempt takes a quarter of a million rounds. */
async function roomKeys(code) {
  const raw = await crypto.subtle.importKey('raw', te.encode(code), 'PBKDF2', false, ['deriveBits']);
  const base = hex(new Uint8Array(await crypto.subtle.deriveBits({name: 'PBKDF2', salt: te.encode('nieuwjaarsquiz-1'), iterations: 250000, hash: 'SHA-256'}, raw, 256)));
  return {
    prefix: 'nj27/' + hex(await sha256('onderwerp|' + base)).slice(0, 24),
    key: await crypto.subtle.importKey('raw', await sha256('sleutel|' + base), 'AES-GCM', false, ['encrypt', 'decrypt']),
  };
}
const juryKey = async (code, quiz) => crypto.subtle.importKey('raw', await sha256('nieuwjaarsquiz-jury|' + code + '|' + JSON.stringify(quiz)), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify']);

const params = new URLSearchParams(location.search);
const hashNow = () => location.hash.slice(1);
const DEMO_MODE = params.has('oefen');
const SLOT = /^[1-9]$/.test(params.get('slot') || '') ? params.get('slot') : '';
let roleHost = null;
const DEMO = {v: 1, title: 'Oefenquiz', rounds: [
  {id: 'd1', n: 1, title: 'Oefenronde', emoji: '🥂', kind: 'mc', format: 'Meerkeuze', desc: 'Kies telkens A, B, C of D.', points: 1, joker: true, uur: 2, questions: [
    {id: 'd1q1', q: 'Hoeveel letters telt de naam van de laatste maand van het jaar?', opts: ['6', '8', '10', '12'], a: 1, show: 'B · 8'},
    {id: 'd1q2', q: 'Welke drank ontkurken veel mensen met een knal om middernacht?', opts: ['Melk', 'Thee', 'Champagne', 'Appelsap'], a: 2, show: 'C · Champagne'},
    {id: 'd1q3', q: 'Op welke datum valt Driekoningen?', opts: ['25 december', '1 januari', '6 januari', '2 februari'], a: 2, show: 'C · 6 januari', res: true}]},
  {id: 'd2', n: 2, title: 'Waar of niet waar', emoji: '🎆', kind: 'tf', format: 'Waar of niet waar?', desc: 'Tik op Waar of Niet waar.', points: 1, joker: true, questions: [
    {id: 'd2q1', q: '1 januari is in België een wettelijke feestdag.', a: true, show: 'Waar'},
    {id: 'd2q2', q: 'Nieuwjaar valt elk jaar op dezelfde weekdag.', a: false, show: 'Niet waar'}]},
  {id: 'd3', n: 3, title: 'Open vragen', emoji: '🎩', theme: 'theater', kind: 'open', format: 'Open vraag', desc: 'Typ je antwoord.', points: 1, joker: true, questions: [
    {id: 'd3q1', q: 'Hoe heet de eerste maand van het jaar?', show: 'Januari', acc: ['januari', 'jan']},
    {id: 'd3q2', e: '🌃💥✨', hint: 'Wat zie je om middernacht?', show: 'Vuurwerk', acc: ['vuurwerk', 'het vuurwerk', 'fireworks']},
    {id: 'd3q3', q: 'Welk lied hoor je?', show: 'Happy birthday', acc: ['happy birthday', 'happy birthday to you', 'gelukkige verjaardag', 'lang zal hij leven'], play: {nummer: 'Happy birthday to you', van: 'Speel het begin, zonder te zingen.', zonder: 'Welk Engels lied zing je bij een verjaardagstaart?'}, res: true}]},
  {id: 'd4', n: 4, title: 'Doe-ronde', emoji: '⏱️', theme: 'disco', kind: 'act', format: 'Doe-ronde', desc: 'Eén speler per team, 60 seconden.', joker: false,
    items: [{id: 'g1', label: 'Koekje op je hoofd', max: 3}],
    stages: [{id: 'g1', type: 'game', label: 'Spel 1', e: '🍪', title: 'Koekje op je hoofd', desc: 'Leg een koekje op je voorhoofd en krijg het in je mond, zonder handen.', need: 'Koekjes'}]},
  {id: 'd5', n: 5, title: 'Vriendenronde', emoji: '🙌', kind: 'fam', format: 'Wie schreef dit?', desc: 'Welk team schreef dit antwoord? Juist geraden: 1 punt. Raadt niemand jullie antwoord, dan krijgen jullie 2 bonuspunten.', points: 1, joker: false, uur: 2, questions: [],
    prompts: [{id: 'f1', q: 'Wat was ons beste weekend tot nu toe?'}, {id: 'f2', q: 'Welk liedje past het best bij onze weekends?'}]},
  {id: 'dt', n: 6, title: 'Schiftingsvraag', emoji: '🏆', kind: 'tie', format: 'Finale', desc: 'Eén getal. Wie het dichtst zit, wint bij gelijke stand.', joker: false, questions: [
    {id: 'dtq', q: 'Hoeveel dagen tellen december, januari en februari samen (geen schrikkeljaar)?', num: 90, show: '90 dagen'}]}]};
const KEYBLOB = window.KQ_KEY || null;
const quizKey = KEYBLOB ? 'nj-quiz-' + KEYBLOB.id : 'nj-quiz';
const normPin = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const pageBase = () => location.href.split('#')[0].split('?')[0];
const uidKey = 'nj-uid' + (SLOT ? '-' + SLOT : '');
let room = null, store = null;

function cachedQuiz() { try { return JSON.parse(ls.get(quizKey) || 'null'); } catch (e) { return null; } }
async function unlock(pin) {
  const B = KEYBLOB;
  const base = await crypto.subtle.importKey('raw', te.encode(normPin(pin)), 'PBKDF2', false, ['deriveKey']);
  const k = await crypto.subtle.deriveKey({name: 'PBKDF2', salt: unb64(B.s), iterations: B.n, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
  const pt = await crypto.subtle.decrypt({name: 'AES-GCM', iv: unb64(B.i)}, k, unb64(B.c));
  return JSON.parse(td.decode(pt));
}

function gateEl() {
  let g = document.getElementById('kqgate');
  if (!g) { g = document.createElement('div'); g.id = 'kqgate'; g.className = 'kq-gate'; document.body.appendChild(g); }
  return g;
}
function hideGate() { const g = document.getElementById('kqgate'); if (g) g.remove(); }
const card = (title, sub, form) => `<div class="wrap strooi"><h1 class="title"><span>De Grote Vrienden</span> <span>Nieuwjaarsquiz</span></h1><div class="card"><h2>${title}</h2><p class="muted" style="margin-top:8px">${sub}</p>${form}</div></div>`;

function askPin(isTv, needCode, codeHint) {
  return new Promise(resolve => {
    const draw = msg => {
      const g = gateEl();
      g.innerHTML = card(isTv ? 'Tv-scherm openen' : 'Jurypaneel openen',
        'Typ de pincode van de quizmaster. Die opent de vragen en de antwoordsleutel op dit toestel.',
        `<form class="stack" id="kqpinf" style="margin-top:16px">
          <label for="kqpin" style="font-weight:800">Pincode</label>
          <input id="kqpin" autocomplete="off" autocapitalize="off" spellcheck="false" required>
          ${needCode ? `<label for="kqcode" style="font-weight:800;margin-top:6px">Quizcode</label>
          <input id="kqcode" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(codeHint || '')}" placeholder="${isTv ? 'Staat in het jurypaneel' : 'Leeg laten voor een nieuwe quiz'}">` : ''}
          <button class="btn wide" type="submit" style="margin-top:10px">Openen</button>
          ${msg ? `<p class="bad" style="font-weight:700" role="alert">${esc(msg)}</p>` : ''}
        </form>
        <p class="note" style="margin-top:16px">Speel je mee als team? <a href="${esc(pageBase())}" class="lnk">Ga naar de teampagina</a>.</p>`);
      const f = g.querySelector('#kqpinf');
      g.querySelector('#kqpin').focus();
      f.onsubmit = async e => {
        e.preventDefault();
        const pin = g.querySelector('#kqpin').value;
        const code = needCode ? cleanCode(g.querySelector('#kqcode').value) : '';
        if (needCode && code && !validCode(code)) return draw('Die quizcode klopt niet: het zijn 6 tekens.');
        if (needCode && isTv && !code) return draw('Typ de quizcode die in het jurypaneel staat.');
        f.querySelector('button').disabled = true; f.querySelector('button').textContent = 'Even geduld…';
        try { const quiz = await unlock(pin); resolve({quiz, code}); }
        catch (err) { draw('Die pincode klopt niet. Typ ze opnieuw, zonder spaties (hoofdletters maken niet uit).'); }
      };
    };
    draw('');
  });
}
function askCode(msg, saved) {
  return new Promise(resolve => {
    const g = gateEl();
    g.innerHTML = card('Doe mee!', 'Typ de quizcode die op het tv-scherm staat. Je hebt geen account nodig.',
      `<form class="stack" id="kqcodef" style="margin-top:16px">
        <label for="kqcode2" style="font-weight:800">Quizcode</label>
        <input id="kqcode2" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="7KQ M4P" required style="font-size:24px;letter-spacing:.12em;text-transform:uppercase">
        <button class="btn wide" type="submit" style="margin-top:10px">Verder</button>
        ${saved ? `<button class="btn ghost wide" type="button" id="kqsame">Terug naar quiz ${esc(fmtCode(saved))}</button>` : ''}
        ${msg ? `<p class="bad" style="font-weight:700" role="alert">${esc(msg)}</p>` : ''}
      </form>
      <p class="note" style="margin-top:16px">Ben je de quizmaster? <a href="${esc(pageBase())}?jury" class="lnk">Open het jurypaneel</a>.</p>`);
    g.querySelector('#kqcode2').focus();
    if (saved) g.querySelector('#kqsame').onclick = () => resolve(saved);
    g.querySelector('#kqcodef').onsubmit = e => {
      e.preventDefault();
      const c = cleanCode(g.querySelector('#kqcode2').value);
      if (!validCode(c)) { resolve(askCode('Die code klopt niet: het zijn 6 letters en cijfers.', saved)); return; }
      resolve(c);
    };
  });
}
function goTeamCode(c) { location.href = pageBase() + '?c=' + c; }
function showMissing() {
  const g = gateEl();
  g.innerHTML = card('Deze quiz vinden we niet', `Er is geen quiz met code <b>${esc(fmtCode(room.code))}</b>. Kijk de code op het tv-scherm na. Misschien moet de quizmaster het jurypaneel nog openen: dan verschijnt de quiz hier vanzelf.`,
    `<form class="stack" id="kqmf" style="margin-top:16px"><label for="kqcode3" style="font-weight:800">Andere code</label>
      <input id="kqcode3" autocomplete="off" autocapitalize="characters" spellcheck="false" style="font-size:24px;letter-spacing:.12em;text-transform:uppercase">
      <button class="btn wide" type="submit">Deze code gebruiken</button><p class="bad" id="kqmsg" style="font-weight:700" role="alert"></p></form>
      <p class="note" style="margin-top:16px">Ben je de quizmaster? <a href="${esc(pageBase())}?jury" class="lnk">Open het jurypaneel</a>.</p>`);
  g.querySelector('#kqmf').onsubmit = e => {
    e.preventDefault();
    const c = cleanCode(g.querySelector('#kqcode3').value);
    if (validCode(c)) goTeamCode(c);
    else g.querySelector('#kqmsg').textContent = 'Die code klopt niet: het zijn 6 letters en cijfers.';
  };
}
addEventListener('kq-room', () => { if (store && store.isMissing()) showMissing(); else hideGate(); });

async function diag() {
  let code = cleanCode(ls.get('nj-diag-code')), uid = ls.get('nj-diag-uid');
  if (!validCode(code) || !uid) { code = newCode(); uid = 'u' + hex(rand(8)); ls.set('nj-diag-code', code); ls.set('nj-diag-uid', uid); }
  const prefix = 'nj27/' + hex(await sha256('nieuwjaarsquiz-onderwerp|diag-' + code)).slice(0, 24);
  const key = await crypto.subtle.importKey('raw', await sha256('nieuwjaarsquiz-sleutel|diag-' + code), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const st = createStore({code: 'diag', prefix, key, uid, host: false, quiz: null});
  let wrote = false;
  const mark = (ok, txt) => `<span class="${ok ? 'ok' : 'muted'}">${txt} ${ok ? '✓' : '…'}</span>`;
  const draw = () => {
    if (!wrote && st.isReady()) { wrote = true; st.write('teams/' + uid, {test: Date.now()}); }
    gateEl().innerHTML = card('Servertest', 'Deze pagina test of je toestel de quizservers bereikt. Laad ze daarna opnieuw: dan zie je ook of de servers gegevens bewaren.',
      `<div class="stack" style="margin-top:14px">${st.conns.map(c => `<div><b>${esc(c.b.name)}</b><br>${mark(c.state === 'up', 'verbonden')} · ${mark(c.synced, 'klaar')} · ${mark(c.echo, 'bericht terug')} · ${mark(c.kept, 'bewaard van vorige keer')}</div>`).join('')}</div>
      <p class="note" id="kqdiag" data-ok="${st.conns.filter(c => c.echo).length}" data-kept="${st.conns.filter(c => c.kept).length}">Eén server met ‘bericht terug’ volstaat om te spelen.</p>`);
  };
  draw(); setInterval(draw, 1000);
  return new Promise(() => {});
}

async function setup() {
  if (params.has('diag')) return diag();
  if (!window.crypto || !crypto.subtle) {
    gateEl().innerHTML = card('Deze pagina werkt hier niet', 'Open de quiz via de https-link die je kreeg.', '');
    return new Promise(() => {});
  }
  let uid = ls.get(uidKey);
  if (!uid || !/^u[0-9a-f]{16}$/.test(uid)) { uid = 'u' + hex(rand(8)); ls.set(uidKey, uid); }
  let h = hashNow();
  if (!h && (params.has('jury') || params.has('tv'))) {
    h = params.has('tv') ? 'tv' : 'jury';
    const u = new URL(location.href); u.searchParams.delete('jury'); u.searchParams.delete('tv'); u.hash = h;
    history.replaceState(null, '', u.toString());
  }
  const urlCode = cleanCode(params.get('c'));
  let quiz = DEMO_MODE ? DEMO : cachedQuiz();
  const host = (h === 'jury' || h === 'tv') || (h === 'team' && !!quiz);
  roleHost = host;
  let code;
  if (host && DEMO_MODE) {
    code = validCode(urlCode) ? urlCode : cleanCode(ls.get('nj-host-code-oefen'));
    if (!validCode(code)) code = newCode();
    ls.set('nj-host-code-oefen', code);
    document.documentElement.classList.add('kq-demo');
  } else if (host) {
    if (validCode(urlCode)) ls.set('nj-host-code', urlCode);
    code = cleanCode(ls.get('nj-host-code'));
    if (!quiz || !validCode(code)) {
      const r = await askPin(h === 'tv', !validCode(code), validCode(code) ? fmtCode(code) : '');
      quiz = r.quiz; ls.set(quizKey, JSON.stringify(quiz));
      if (r.code) code = r.code;
      if (!validCode(code)) code = newCode();
      ls.set('nj-host-code', code);
    }
  } else {
    const saved = cleanCode(ls.get('nj-team-code'));
    if (validCode(urlCode)) code = urlCode;
    else {
      /* Without a code in the link: always ask, a phone may still remember yesterday's or the practice quiz. */
      code = await askCode(urlCode ? 'Die code in de link klopt niet. Typ hem hieronder.' : '', validCode(saved) ? saved : '');
      history.replaceState(null, '', pageBase() + '?c=' + code);
    }
    ls.set('nj-team-code', code);
  }
  hideGate();
  const {prefix, key} = await roomKeys(code);
  const markKey = host ? await juryKey(code, quiz) : null;
  room = {code, host, uid};
  store = createStore({code, prefix, key, markKey, uid, host, quiz: host ? quiz : null, onNext});
  return {
    db: store.db,
    user: {isOwner: async () => host, id: async () => uid, can: async () => true},
  };
}
function onNext(next) {
  if (!room.host) { ls.set('nj-team-code', next); location.replace(pageBase() + '?c=' + next); return; }
  ls.set(DEMO_MODE ? 'nj-host-code-oefen' : 'nj-host-code', next);
  history.replaceState(null, '', pageBase() + (DEMO_MODE ? '?oefen' : '') + '#' + hashNow());
  location.reload();
}
addEventListener('hashchange', () => {
  const h = hashNow();
  if (roleHost === false && (h === 'jury' || h === 'tv')) location.reload();
});
let setupP = null;
window.claude = {use: async name => { setupP = setupP || setup(); const r = await setupP; return r[name] || null; }};

/* ---------------- helpers for the app's screens ---------------- */
const teamLink = () => pageBase() + '?c=' + room.code;
const shortLink = () => teamLink().replace(/^https?:\/\//, '');
const qrCache = {};
const qr = t => (qrCache[t] = qrCache[t] || (window.kqQR ? window.kqQR(t) : ''));
let moving = false, copiedAt = 0, offlineSince = Date.now();

function netLabel(c) {
  if (c.state === 'up' && c.synced) return `<span class="ok">${esc(c.b.name)} ✓</span>`;
  if (c.state === 'up' || c.state === 'connecting') return `<span class="muted">${esc(c.b.name)} …</span>`;
  return `<span class="bad">${esc(c.b.name)} ✗</span>`;
}
/* The last version of a document that a server confirmed. */
window.kqSent = path => store ? store.sent(path) : undefined;
window.kqPhone = uid => store ? store.phone(uid) : '?';
window.kqTvs = () => store ? store.tvs() : [];
window.kqPing = () => { if (store) store.ping(); };
window.kqServers = () => store ? [store.online(), store.conns.length] : [0, 0];
window.kqOnline = () => !!store && store.online() > 0;
/* Takeover: a new phone continues as an existing team with the code from the jury panel. */
window.kqTeamCode = uid => { let h = 2166136261; for (const ch of room.code + '|' + uid) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return String(10000 + ((h ^ (h >>> 15)) >>> 0) % 90000); };
window.kqTakeover = function (code) {
  const uid = store.teamIds().find(id => /^u[0-9a-f]{16}$/.test(id) && window.kqTeamCode(id) === String(code).replace(/\D/g, ''));
  if (!uid) return false;
  ls.set('nj-mine-' + room.code + '-' + uid, JSON.stringify({['teams/' + uid]: store.entry('teams/' + uid)}));
  ls.set(uidKey, uid);
  location.reload();
  return true;
};
window.kqNetLine = function () {
  if (!store) return '';
  const on = store.online();
  if (on) { offlineSince = 0; return ''; }
  if (!offlineSince) offlineSince = Date.now();
  if (Date.now() - offlineSince < 4000) return '';
  return `<div class="err">Geen verbinding met de quizservers. We proberen het opnieuw… Controleer je wifi of mobiele data.</div>`;
};
window.kqInvite = function () {
  if (!room || !store) return '';
  const link = teamLink();
  const tv = pageBase() + '?c=' + room.code + (DEMO_MODE ? '&oefen' : '') + '#tv';
  return `<div class="card kq-inv"><h2>${DEMO_MODE ? 'Oefenquiz: teams uitnodigen' : 'Teams uitnodigen'}</h2>
    <p class="muted" style="margin-top:8px">Elk team surft op zijn gsm naar deze link of scant de QR-code op het tv-scherm. Geen account of app nodig.</p>
    <div class="kq-invrow">
      <div class="kq-qr">${qr(link)}</div>
      <div class="stack">
        <div>Quizcode <span class="kq-code">${esc(fmtCode(room.code))}</span></div>
        <div class="kq-link">${esc(link)}</div>
        <div class="row"><button class="btn small" data-kq="copy">${Date.now() - copiedAt < 2500 ? 'Gekopieerd!' : 'Link kopiëren'}</button>${navigator.share ? '<button class="btn ghost small" data-kq="share">Delen…</button>' : ''}</div>
      </div>
    </div>
    <p class="note">Servers: ${store.conns.map(netLabel).join(' · ')}. Eén werkende server volstaat.</p>
    <details class="kq-more"><summary>Tv of jury op een ander toestel</summary>
      <p class="note">Open daar <b>${esc(tv.replace(/^https?:\/\//, ''))}</b> (of <b>…#jury</b>) en typ de pincode.
      Nieuwe quiz met een nieuwe code? <button class="btn ghost small" data-kq="newcode" style="margin-left:6px"${moving ? ' disabled' : ''}>${moving ? 'Even geduld…' : 'Nieuwe code maken'}</button></p>
    </details></div>`;
};
window.kqTvJoin = function () {
  if (!room) return '';
  return `<div class="kq-tvjoin"><p>Scan en speel mee</p><div class="kq-qr">${qr(teamLink())}</div><p>of surf naar <b class="kq-url" data-box="u"><span>${esc(pageBase().replace(/^https?:\/\//, ''))}</span></b> en typ</p><p class="kq-bigcode">${esc(fmtCode(room.code))}</p></div>`;
};

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-kq]'); if (!b) return;
  const a = b.dataset.kq;
  if (a === 'copy') {
    try { await navigator.clipboard.writeText(teamLink()); copiedAt = Date.now(); }
    catch (err) { prompt('Kopieer deze link:', teamLink()); }
    window.dispatchEvent(new Event('kq-net'));
    setTimeout(() => window.dispatchEvent(new Event('kq-net')), 2600);
  } else if (a === 'share') {
    try { await navigator.share({title: 'De Grote Vrienden Nieuwjaarsquiz', text: 'Doe mee met de nieuwjaarsquiz! Quizcode ' + fmtCode(room.code), url: teamLink()}); } catch (err) {}
  } else if (a === 'newcode') {
    if (confirm('Een nieuwe quiz starten met een nieuwe code? Toestellen die nu open staan, gaan vanzelf mee; teams melden zich dan opnieuw aan. De huidige quiz blijft bewaard op dit toestel.')) {
      const next = newCode();
      moving = true; b.disabled = true; b.textContent = 'Even geduld…';
      await store.moveTo(next);
      ls.set(DEMO_MODE ? 'nj-host-code-oefen' : 'nj-host-code', next);
      history.replaceState(null, '', pageBase() + (DEMO_MODE ? '?oefen' : '') + '#jury');
      location.reload();
    }
  }
});
setInterval(() => { if (store && !store.online()) window.dispatchEvent(new Event('kq-net')); }, 2000);

})();
