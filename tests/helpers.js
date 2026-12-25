/* Lokale webserver, kleine MQTT-testserver en browserhulpjes. */
const http = require('http'), fs = require('fs'), path = require('path');
const {WebSocketServer} = require('ws');
const {chromium} = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg'};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function packet(h, body) {
  const len = []; let x = body.length;
  do { let d = x % 128; x = x >> 7; if (x) d |= 128; len.push(d); } while (x);
  return Buffer.concat([Buffer.from([h, ...len]), body]);
}
function fits(filter, topic) {
  const a = filter.split('/'), b = topic.split('/');
  for (let i = 0; i < a.length; i++) { if (a[i] === '#') return true; if (a[i] !== '+' && a[i] !== b[i]) return false; }
  return a.length === b.length;
}
/* retain: bewaart de server berichten? delay: ms voor hij antwoordt. */
async function broker({retain = true, delay = 0} = {}) {
  const kept = new Map(), clients = new Set();
  const wss = new WebSocketServer({port: 0, handleProtocols: () => 'mqtt'});
  await new Promise(r => wss.on('listening', r));
  const msg = (t, p, r) => { const tb = Buffer.from(t), l = Buffer.alloc(2); l.writeUInt16BE(tb.length); return packet(0x30 | (r ? 1 : 0), Buffer.concat([l, tb, p])); };
  wss.on('connection', s => {
    const c = {s, f: []}; clients.add(c); s.on('close', () => clients.delete(c));
    s.on('message', m => {
      m = Buffer.from(m);
      let i = 1, len = 0, mul = 1, b; do { b = m[i++]; len += (b & 127) * mul; mul *= 128; } while (b & 128);
      const h = m[0], p = m.subarray(i, i + len), t = h >> 4;
      if (t === 1) setTimeout(() => s.send(Buffer.from([0x20, 2, 0, 0])), delay);
      if (t === 12) s.send(Buffer.from([0xd0, 0]));
      if (t === 8) {
        let o = 2; const fs_ = [];
        while (o < p.length) { const n = p.readUInt16BE(o); fs_.push(p.subarray(o + 2, o + 2 + n).toString()); o += 3 + n; }
        c.f.push(...fs_); s.send(packet(0x90, Buffer.concat([p.subarray(0, 2), Buffer.from(fs_.map(() => 1))])));
        for (const [tp, v] of kept) if (fs_.some(f => fits(f, tp))) s.send(msg(tp, v, true));
      }
      if (t === 3) {
        const n = p.readUInt16BE(0), tp = p.subarray(2, 2 + n).toString(), pl = Buffer.from(p.subarray(4 + n));
        s.send(Buffer.concat([Buffer.from([0x40, 2]), p.subarray(2 + n, 4 + n)]));
        if ((h & 1) && retain) kept.set(tp, pl);
        for (const d of clients) if (d.f.some(f => fits(f, tp))) d.s.send(msg(tp, pl, false));
      }
    });
  });
  return {port: wss.address().port, kept, inject(t, p) { if (retain) kept.set(t, p); for (const d of clients) if (d.f.some(f => fits(f, t))) d.s.send(msg(t, p, false)); },
    close() { for (const c of clients) c.s.terminate(); wss.close(); }};
}

let browserP = null;
const browser = () => browserP = browserP || chromium.launch();
async function world(brokers = [{}]) {
  const bs = []; for (const o of brokers) bs.push(await broker(o));
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split('?')[0]), f = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', TYPES[path.extname(f)] || 'text/plain'); r.end(fs.readFileSync(f));
  });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.address().port}/`, errors = [], ctxs = [];
  const list = JSON.stringify(bs.map((b, i) => ({id: 'b' + i, name: 'B' + i, url: 'ws://localhost:' + b.port})));
  const w = {
    brokers: bs, errors, url,
    async device(init) {
      const c = await (await browser()).newContext(); ctxs.push(c);
      await c.route(/googleapis/, r => r.abort());
      await c.addInitScript(l => localStorage.setItem('nj-test-brokers', l), list);
      if (init) await c.addInitScript(init);
      return c;
    },
    async open(c, u) { const p = await c.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', e => errors.push(e.message)); human(p); await p.goto(url + u); return p; },
    async jury(code) {
      const c = await w.device(), p = await w.open(c, '?oefen' + (code ? '&c=' + code : '') + '#jury');
      await p.waitForSelector('[data-act=tab]'); await p.click('[data-act=tab][data-v=teams]'); await p.waitForSelector('.kq-code');
      const cd = (await p.textContent('.kq-code')).replace(/\s/g, '');
      await p.click('[data-act=tab][data-v=nu]');
      return {c, p, code: cd};
    },
    async team(code, name, init) {
      const c = await w.device(init), p = await w.open(c, '?c=' + code);
      await p.fill('#tname', name); await p.click('[data-form=join] button[type=submit]'); await p.waitForSelector('text=Je bent erbij');
      return {c, p};
    },
    async close() { for (const c of ctxs) await c.close().catch(() => {}); bs.forEach(b => b.close()); srv.closeAllConnections(); srv.close(); },
  };
  return w;
}
/* The app ignores a second click on the same spot within half a second (a double click). A person who presses the
   next step takes longer than that, so the test does too. */
function human(p) {
  const click = p.click.bind(p); let last = 0;
  p.click = async (sel, o) => {
    if (/data-act="?(next|lock|reopen|solve|pause|resume|reveal1?|rnext|rall|rv|finish|awards|lobby)\b/.test(sel)) await sleep(Math.max(0, last + 520 - Date.now()));
    await click(sel, o); last = Date.now();
  };
}
const act = (p, a, v) => p.click(`[data-act="${a}"]${v != null ? `[data-v="${v}"]` : ''}`);
async function start(p, round, open = true) {
  await act(p, 'tab', 'rondes'); await act(p, 'start', round); await act(p, 'tab', 'nu');
  if (open) await p.click('.ctrl [data-act=open]');
}
async function totals(p) { await act(p, 'tab', 'scores'); await sleep(250); const t = (await p.$$eval('td.tot', e => e.map(x => x.textContent))).join(); await act(p, 'tab', 'nu'); await sleep(100); return t; }
const text = p => p.textContent('#app');
const mute = p => p.evaluate(() => { WebSocket.prototype._s ??= WebSocket.prototype.send; WebSocket.prototype.send = function () {}; });
const unmute = p => p.evaluate(() => { WebSocket.prototype.send = WebSocket.prototype._s; });
module.exports = {ROOT, sleep, world, act, start, totals, text, mute, unmute, done: async () => { if (browserP) await (await browserP).close(); }};
