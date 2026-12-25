const {describe, it, after} = require('node:test'), assert = require('node:assert/strict'), crypto = require('crypto');
const {sleep, world, act, start, totals, text, mute, unmute, done} = require('./helpers');
after(done);
const test = (name, brokers, fn) => it(name, {timeout: 90000}, async () => {
  const w = await world(brokers);
  try { await fn(w); assert.deepEqual(w.errors, []); } finally { await w.close(); }
});
const mc = (p, v) => p.click(`[data-act=mc][data-v="${v}"]`);

describe('quiz in de browser', {concurrency: 8}, () => {
  test('volledige oefenquiz met twee teams en tv', [{}, {}], async w => {
    const h = await w.jury(), a = await w.team(h.code, 'A'), b = await w.team(h.code, 'B');
    await a.p.waitForSelector('#fam-f1'); await b.p.waitForSelector('#fam-f1');
    await a.p.fill('#fam-f1', 'sokken'); await a.p.fill('#fam-f2', 'spruitjes'); await a.p.click('[data-form=fam] button');
    await b.p.fill('#fam-f1', 'een zeef'); await b.p.click('[data-form=fam] button'); await sleep(500);
    const tv = await w.open(h.c, '?oefen#tv');
    const answers = {d1: ['1', '2', '2'], d2: ['1', '0'], d3: ['januari', 'vuurwerk', 'happy birthday']};
    for (const r of Object.keys(answers)) {
      await start(h.p, r);
      for (let i = 0; i < answers[r].length; i++) {
        await a.p.waitForFunction(n => new RegExp('Vraag ' + n + ' van').test(document.querySelector('#app').textContent) && document.querySelector('.status'), i + 1);
        if (r === 'd1') await mc(a.p, answers[r][i]); else if (r === 'd2') await act(a.p, 'tf', answers[r][i]); else await a.p.fill('[data-qid]', answers[r][i]);
        await sleep(200); await act(h.p, 'next'); await sleep(3300);
      }
      await act(h.p, 'reveal');
    }
    assert.equal(await totals(h.p), '8,0');
    await start(h.p, 'd4', false); await h.p.click('.steprow [data-act=act][data-v="2"] >> nth=1'); await sleep(900);
    assert.equal(await totals(h.p), '8,2');
    await start(h.p, 'd5', false); await sleep(700); await h.p.click('.ctrl [data-act=open]'); await sleep(400);
    assert.match(await text(tv), /Welk team schreef dit/);
    await start(h.p, 'dt', false); await sleep(3600); await h.p.click('.ctrl [data-act=open]'); await sleep(300);
    await a.p.fill('[data-qid]', '85'); await b.p.fill('[data-qid]', '100'); await act(h.p, 'next'); await sleep(3500); await act(h.p, 'reveal'); await sleep(300);
    assert.match(await text(a.p), /5 ernaast/);
    await act(h.p, 'finish'); await act(h.p, 'rv', 'all'); await sleep(300);
    assert.match(await text(tv), /A wint!/);
    await act(h.p, 'awards', '1'); await sleep(300); assert.match(await text(tv), /Nieuwjaarsawards/);
  });

  test('gsm zegt pas "Opgeslagen" als een server het bevestigt', [{}], async w => {
    const h = await w.jury(), t = await w.team(h.code, 'R'); await sleep(400); await start(h.p, 'd1'); await h.p.click('.check'); await sleep(300);
    await mc(t.p, 0); await t.p.waitForSelector('text=✓ Opgeslagen: A');
    await mute(t.p); await mc(t.p, 1); await sleep(300);
    assert.match(await t.p.textContent('.status'), /Versturen/);
    await sleep(3600); assert.match(await t.p.textContent('.status'), /Nog niet verstuurd/);
    await unmute(t.p); await t.p.waitForSelector('text=✓ Opgeslagen: B', {timeout: 25000});
    await act(h.p, 'lock'); await sleep(3500); assert.equal(await totals(h.p), '1');
  });

  test('te laat antwoord: jury ziet het en kan het meetellen', [{}], async w => {
    const h = await w.jury(), t = await w.team(h.code, 'R'); await sleep(400); await start(h.p, 'd1'); await t.p.waitForSelector('[data-act=mc]');
    await mute(t.p); await mc(t.p, 1); await act(h.p, 'lock'); await sleep(3500);
    assert.equal(await totals(h.p), '0');
    await unmute(t.p); await t.p.reload(); await h.p.waitForSelector('.late');
    assert.match(await h.p.textContent('.late'), /Te laat binnen: B · 8, gekozen vóór het sluiten/);
    await t.p.waitForSelector('text=kwam te laat binnen');
    await act(h.p, 'late'); await sleep(400);
    assert.equal(await totals(h.p), '1'); assert.equal(await h.p.$('.late'), null);
    await sleep(300); assert.doesNotMatch(await text(t.p), /te laat binnen/);
  });

  test('gelijke stand: twee winnaars, samen onthuld', [{}], async w => {
    const h = await w.jury(), a = await w.team(h.code, 'A'), b = await w.team(h.code, 'B'); await sleep(400);
    await start(h.p, 'dt'); await a.p.fill('[data-qid]', '85'); await b.p.fill('[data-qid]', '95'); await act(h.p, 'next'); await sleep(3500);
    await act(h.p, 'reveal'); await act(h.p, 'finish'); await act(h.p, 'rv', '1'); await sleep(300);
    assert.match(await text(a.p), /A en B winnen samen de nieuwjaarsquiz!/); assert.match(await text(b.p), /een gedeelde plaats 1/);
  });

  test('tv sluit de vraag als het jurytoestel slaapt', [{}], async w => {
    const h = await w.jury(); await h.p.evaluate(() => localStorage.setItem('nj-timer', '2')); await h.p.reload(); await h.p.waitForSelector('[data-act=start]');
    const t = await w.team(h.code, 'R'), c2 = await w.device(), tv = await w.open(c2, `?oefen&c=${h.code}#tv`); await tv.waitForSelector('text=R'); await sleep(3000);
    await start(h.p, 'd1'); await mc(t.p, 1); await sleep(300); await h.p.close();
    await tv.waitForSelector('text=Antwoorden gesloten', {timeout: 12000}); await sleep(3600);
    const h2 = await w.open(h.c, '?oefen#jury'); await h2.waitForSelector('[data-act=tab]'); await sleep(1000);
    assert.equal(await totals(h2), '1');
  });
  test('timer sluit ook als het jurytoestel het tv-scherm toont', [{}], async w => {
    const h = await w.jury(); await h.p.evaluate(() => localStorage.setItem('nj-timer', '2')); await h.p.reload(); await h.p.waitForSelector('[data-act=start]');
    const t = await w.team(h.code, 'R'); await start(h.p, 'd1'); await mc(t.p, 1); await h.p.evaluate(() => { location.hash = 'tv'; });
    await h.p.waitForSelector('text=Antwoorden gesloten', {timeout: 10000});
  });

  test('twee jurytoestellen vullen tegelijk punten in', [{}, {retain: false}], async w => {
    const h = await w.jury(), a = await w.team(h.code, 'A'), b = await w.team(h.code, 'B'), h2 = await w.jury(h.code); await sleep(500);
    await start(h.p, 'd4', false); await h2.p.waitForSelector('.steprow');
    const hit = (p, row, n) => p.locator('.steprow').nth(row).locator(`[data-v="${n}"]`).click();
    await Promise.all([hit(h.p, 0, 3), hit(h2.p, 1, 2)]); await sleep(2500);
    assert.equal(await totals(h.p), '3,2'); assert.equal(await totals(h2.p), '3,2');
    await act(h.p, 'board', '1'); await sleep(500); assert.match(await a.p.textContent('.tbl-board'), /A3.*B2/s);
    await hit(h.p, 0, 0); await sleep(1500); assert.equal(await totals(h2.p), '2,0', 'een punt weer wegnemen geldt overal');
    await act(h.p, 'tab', 'teams'); await act(h.p, 'ask-reset', '0'); await act(h.p, 'modal-yes'); await sleep(2500);
    assert.equal(await totals(h.p), '0,0'); assert.equal(await totals(h2.p), '0,0');
  });

  test('tweede jurytoestel wist de scores niet', [{retain: false}, {delay: 900}], async w => {
    const h = await w.jury(), t = await w.team(h.code, 'R'); await sleep(1500); await start(h.p, 'd1'); await mc(t.p, 1); await sleep(300); await act(h.p, 'lock'); await sleep(3500);
    const h2 = await w.jury(h.code); await sleep(1500);
    assert.equal(await totals(h.p), '1'); assert.equal(await totals(h2.p), '1');
  });

  test('scores vervalsen met alleen de quizcode lukt niet', [{}], async w => {
    const h = await w.jury(), t = await w.team(h.code, 'Vals'); await sleep(500);
    const sha = x => crypto.createHash('sha256').update(x).digest();
    const base = crypto.pbkdf2Sync(h.code, 'nieuwjaarsquiz-1', 250000, 32, 'sha256').toString('hex');
    const prefix = 'nj27/' + sha('onderwerp|' + base).toString('hex').slice(0, 24), key = sha('sleutel|' + base);
    assert.ok([...w.brokers[0].kept.keys()].every(k => k.startsWith(prefix)));
    const uid = await t.p.evaluate(() => localStorage.getItem('nj-uid'));
    const fake = (p, d, tail = '') => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv); const x = c.update(JSON.stringify({p, d, v: Date.now() + 1e6, w: 'zzz', s: Date.now()}) + tail); c.final(); w.brokers[0].inject(prefix + '/' + p, Buffer.concat([iv, x, c.getAuthTag()])); };
    const book = {q: {}, act: {d4: {g1: {[uid]: 999}}}, jokers: {}, jsnap: {}, board: [{id: uid, total: '<img src=x onerror=boom()>', per: {}}], famPrompts: [{id: 'f1', q: 'x'}]};
    fake('game/book', book); fake('game/book', book, '\n' + 'ab'.repeat(32)); fake('game/state', {phase: 'end', rv: 9}); await sleep(1500);
    assert.equal(await totals(h.p), '0'); assert.match(await text(h.p), /Klaar om te beginnen/);
    assert.match(await text(t.p), /Je bent erbij/, 'ook de gsm herstelt zich');
  });

  test('andere gsm neemt een team over', [{retain: false}], async w => {
    const h = await w.jury(), t = await w.team(h.code, 'Vuurpijlen'); await sleep(400); await start(h.p, 'd1'); await mc(t.p, 1); await sleep(300); await act(h.p, 'lock'); await sleep(3400); await t.c.close();
    await act(h.p, 'tab', 'teams'); const code = await h.p.textContent('.tcode'); assert.match(code, /^\d{5}$/);
    const p = await w.open(await w.device(), '?c=' + h.code); await p.waitForSelector('#tcode');
    await p.fill('#tcode', '00000'); await p.press('#tcode', 'Enter'); await p.waitForSelector('text=Die code klopt niet');
    await p.fill('#tcode', code); await p.press('#tcode', 'Enter'); await p.waitForSelector('.tband'); await sleep(1500);
    assert.match(await text(p), /Vuurpijlen.*Jullie antwoord: B · 8/s);
    await act(h.p, 'tab', 'nu'); await act(h.p, 'next'); await mc(p, 2); await sleep(300); await act(h.p, 'lock'); await sleep(3500);
    assert.equal(await totals(h.p), '2');
  });

  for (const skew of [90000, -90000]) test(`gsm-klok ${skew / 1000} s verkeerd: ook na herladen juist`, [{}], async w => {
    const h = await w.jury(), t = await w.team(h.code, 'R', `{const n=Date.now.bind(Date);Date.now=()=>n()+(${skew});}`); await sleep(400); await start(h.p, 'd1'); await sleep(500);
    for (let i = 0; i < 2; i++) {
      const s = parseInt(await t.p.textContent('[data-timer]')); assert.ok(s > 30 && s <= 46, 'nog ' + s + ' s');
      if (!i) { await t.p.evaluate(() => localStorage.removeItem('nj-clock')); await t.p.reload(); await sleep(3000); }
    }
    await mc(t.p, 1); await t.p.waitForSelector('text=✓ Opgeslagen: B');
  });

  test('jury herlaadt terwijl een vraag sluit', [{}], async w => {
    const h = await w.jury(), t = await w.team(h.code, 'R'); await sleep(400); await start(h.p, 'd1'); await mc(t.p, 1); await sleep(300); await act(h.p, 'lock'); await sleep(600);
    await h.p.reload(); await h.p.waitForSelector('[data-act=tab]'); await sleep(6500); assert.equal(await totals(h.p), '1');
  });
  test('gsm zonder bereik herlaadt: antwoord komt nog aan', [{}], async w => {
    const h = await w.jury(), t = await w.team(h.code, 'R'); await sleep(400); await start(h.p, 'd1'); await t.p.waitForSelector('[data-act=mc]');
    await mute(t.p); await mc(t.p, 1); await sleep(300); await t.p.reload(); await sleep(2500); await act(h.p, 'lock'); await sleep(3500); assert.equal(await totals(h.p), '1');
  });
  test('gewiste teams komen niet terug van een oude gsm', [{retain: false}], async w => {
    const h = await w.jury(), t = await w.team(h.code, 'R'); await sleep(400); await t.c.setOffline(true); await t.p.close();
    await act(h.p, 'tab', 'teams'); await act(h.p, 'ask-reset', '1'); await act(h.p, 'modal-yes'); await sleep(800); await t.c.setOffline(false);
    const p = await w.open(t.c, '?c=' + h.code); await p.waitForSelector('#tname'); assert.match(await h.p.textContent('.tabs'), /Teams \(0\)/);
  });
  test('jurypaneel werkt door terwijl je typt; getallen', [{}], async w => {
    const h = await w.jury(); await act(h.p, 'tab', 'teams'); await h.p.fill('#pname', 'Oma en opa'); await h.p.press('#pname', 'Enter'); await sleep(400);
    assert.match(await h.p.textContent('.alist'), /Oma en opa/); assert.equal(await h.p.inputValue('#pname'), '');
    const t = await w.team(h.code, 'R'); await h.p.fill('#pname', 'Nonkel'); await sleep(500); assert.match(await h.p.textContent('.tabs'), /Teams \(2\)/); assert.equal(await h.p.inputValue('#pname'), 'Nonkel');
    await start(h.p, 'dt');
    for (const [i, x] of [['1.250', '1250'], ['12 500', '12500'], ['3,5', '3.5']]) { await t.p.fill('#ans-dtq', i); await t.p.click('[data-form=ans] button'); await sleep(400); assert.ok((await t.p.textContent('.status')).trim().endsWith(': ' + x)); }
  });
  test('oplossingen één voor één: gsm verklapt niets te vroeg, scorebord telt op', [{}], async w => {
    const h = await w.jury(), a = await w.team(h.code, 'A'), b = await w.team(h.code, 'B'), tv = await w.open(h.c, '?oefen#tv'); await sleep(400); await start(h.p, 'd1');
    for (const [x, y] of [[1, 0], [2, 2], [2, 2]]) { await a.p.waitForSelector('.opts:not(.picked)'); await b.p.waitForSelector('.opts:not(.picked)'); await mc(a.p, x); await mc(b.p, y); await sleep(200); await act(h.p, 'next'); await sleep(3400); }
    assert.doesNotMatch(await text(a.p) + await text(b.p), /Juist|fout/);
    await act(h.p, 'reveal1'); await a.p.waitForSelector('text=Juist!'); await b.p.waitForSelector('text=Helaas, fout');
    assert.match(await tv.textContent('.rcol.yes'), /A.*B.*8/s); assert.match(await tv.textContent('.rcol.no'), /B.*A.*6/s);
    await act(h.p, 'rnext'); await tv.waitForSelector('text=Oplossing 2 van 3'); await act(h.p, 'rnext'); await act(h.p, 'rnext'); await tv.waitForSelector('text=De oplossingen');
    await act(h.p, 'board', '1'); await sleep(2000); assert.deepEqual(await tv.$$eval('.tvrow .pt', e => e.map(x => x.textContent)), ['3', '2']);
  });
  test('tv-beeld past, ook met tien teams', [{}], async w => {
    const h = await w.jury(), t = await Promise.all(Array.from({length: 10}, (_, i) => w.team(h.code, 'Een lange teamnaam ' + i)));
    const tv = await w.open(h.c, '?oefen#tv'); await tv.setViewportSize({width: 1280, height: 720}); await sleep(3000);
    const fits = async what => assert.deepEqual(await tv.$$eval('.tv .tchip, .tv .tvopt, .tv .sheet, .tv .tvrow, .tv .pod, .tv .rest .rp, .tv .aw', e => e.filter(x => { const b = x.getBoundingClientRect(); return b.top < -2 || b.left < -2 || b.right > innerWidth + 2 || b.bottom > innerHeight + 2; }).map(x => x.textContent)), [], what);
    await fits('lobby'); await start(h.p, 'd1'); await sleep(1800); await fits('vraag');
    await Promise.all(t.map(x => mc(x.p, 1))); for (let i = 0; i < 3; i++) { await sleep(200); await act(h.p, 'next'); } await sleep(3400);
    await act(h.p, 'reveal1'); await sleep(3300); await fits('oplossing'); await act(h.p, 'board', '1'); await sleep(2500); await fits('tussenstand');
    await start(h.p, 'dt'); await act(h.p, 'next'); await act(h.p, 'reveal'); await act(h.p, 'finish'); await sleep(600); await act(h.p, 'rv', 'all'); await sleep(2500);
    assert.equal(await tv.locator('.rest .rp').count(), 7); await fits('podium'); await act(h.p, 'awards', '1'); await sleep(3000); await fits('awards');
  });
  test('tv en gsm nemen de kleur van de ronde over, het jurypaneel niet', [{}], async w => {
    const h = await w.jury(), a = await w.team(h.code, 'Vuurpijlen'), tv = await w.open(h.c, '?oefen#tv');
    const theme = p => p.evaluate(() => document.documentElement.dataset.theme || ''), wait = (p, t) => p.waitForFunction(x => (document.documentElement.dataset.theme || '') === x, t);
    assert.deepEqual([await theme(tv), await theme(a.p)], ['', '']);
    for (const [r, t, f] of [['d1', 'wereld', 'coupe'], ['d2', 'belgie', 'klink'], ['d3', 'theater', 'doek'], ['dt', 'finale', 'fles']]) {
      await start(h.p, r, false); await wait(tv, t); await wait(a.p, t); assert.equal(await theme(h.p), '');
      await tv.waitForSelector(`.scene[data-k="scene-${t}"]`); assert.equal(await tv.locator('.scene').count(), 1);
      await h.p.click('.ctrl [data-act=open]'); await tv.waitForSelector('.tv.v-q.f-' + f); /* elke soort vraag heeft een eigen indeling */
    }
    await act(h.p, 'next'); await sleep(3500); await act(h.p, 'board', '1'); await wait(tv, '');
  });
  test('vraag sluit vanzelf zodra elk team gekozen heeft, en de volgende komt meteen', [{}], async w => {
    const h = await w.jury(), a = await w.team(h.code, 'A'), b = await w.team(h.code, 'B'); await sleep(400); await start(h.p, 'd1');
    await a.p.waitForSelector('.opts'); await mc(a.p, 1); await sleep(4500);
    assert.match(await text(h.p), /Teams kunnen antwoorden/, 'wacht op team B');
    await mc(b.p, 0); await sleep(1500); await mc(b.p, 1); await sleep(2000); assert.match(await text(h.p), /Teams kunnen antwoorden/, 'wie van gedacht verandert, krijgt weer tijd');
    await h.p.waitForSelector('[data-act=reopen]', {timeout: 5000}); const t0 = Date.now(); await act(h.p, 'next'); await a.p.waitForSelector('text=ontkurken'); assert.ok(Date.now() - t0 < 900, 'geen pauze');
    assert.equal(await totals(h.p), '1,1');
    await act(h.p, 'prev'); await a.p.waitForSelector('text=laatste maand'); await sleep(5000); assert.match(await text(h.p), /Teams kunnen antwoorden/, 'een vraag die opnieuw opent, blijft open');
    await start(h.p, 'd3'); await sleep(3500); await a.p.waitForSelector('[data-qid]'); await a.p.fill('[data-qid]', 'januari'); await b.p.fill('[data-qid]', 'januari'); await sleep(5500);
    assert.match(await text(h.p), /Teams kunnen antwoorden/, 'getypte antwoorden wachten op de jury');
  });
  test('zelf sluiten staat uit: vraag blijft open', [{}], async w => {
    const h = await w.jury(), a = await w.team(h.code, 'A'); await sleep(300); await start(h.p, 'd1'); await h.p.click('.check'); await mc(a.p, 1); await sleep(5000);
    assert.match(await text(h.p), /Teams kunnen antwoorden/); await h.p.reload(); await h.p.waitForSelector('.check'); assert.equal(await h.p.isChecked('.check input'), false);
  });
  test('speelduur, naar de finale, en kort spelen blijft na wissen', [{}], async w => {
    const h = await w.jury(), a = await w.team(h.code, 'A'); await sleep(300); assert.match(await text(h.p), /Speelduur ± \d+ ?(min|u)/);
    await act(h.p, 'short', '1'); await sleep(300); await act(h.p, 'tab', 'teams'); await act(h.p, 'ask-reset', '0'); await act(h.p, 'modal-yes'); await sleep(900); await act(h.p, 'tab', 'nu');
    assert.equal(await h.p.getAttribute('[data-act=short][data-v="1"]', 'aria-pressed'), 'true');
    await start(h.p, 'd1'); await a.p.waitForSelector('.opts'); await mc(a.p, 1); await h.p.waitForSelector('[data-act=reopen]'); await act(h.p, 'next'); await a.p.waitForSelector('text=ontkurken'); await mc(a.p, 2); await h.p.waitForSelector('[data-act=reopen]'); await act(h.p, 'next'); await act(h.p, 'reveal');
    assert.match(await h.p.textContent('.pace'), /Nog ± \d+ min.*4 rondes en de finale.*A heeft de joker nog/s);
    await h.p.click('.pace button'); await a.p.waitForSelector('text=Schiftingsvraag'); await h.p.click('.ctrl [data-act=open]'); await a.p.fill('[data-qid]', '90'); await sleep(200); await act(h.p, 'next'); await h.p.click('[data-act=reveal]'); await act(h.p, 'finish'); await act(h.p, 'rv', 'all');
    await a.p.waitForSelector('text=A wint de nieuwjaarsquiz!'); await act(h.p, 'awards', '1'); await a.p.waitForSelector('text=De Nieuwjaarsawards');
  });
  test('startcontrole en jury zien welke gsm wegvalt', [{}, {}], async w => {
    const h = await w.jury(), a = await w.team(h.code, 'Ada'), b = await w.team(h.code, 'Bo');
    await h.p.waitForSelector('text=Verbonden met 2 van 2 servers'); assert.match(await text(h.p), /2 teams aangemeld.*Tv-scherm nog niet geopend/s);
    const tv = await w.open(await w.device(), `?oefen&c=${h.code}#tv`); await h.p.waitForSelector('text=Geluid op tv wacht op een klik'); await tv.click('h1'); await h.p.waitForSelector('text=Geluid op tv staat aan'); await tv.mouse.move(50, 50); await act(tv, 'snd'); await h.p.waitForSelector('text=Geluid op tv staat uit');
    await a.p.evaluate(() => { Object.defineProperty(document, 'hidden', {get: () => true, configurable: true}); document.dispatchEvent(new Event('visibilitychange')); });
    await act(h.p, 'tab', 'teams'); await h.p.waitForSelector('text=scherm uit'); await a.p.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); }); await sleep(500); assert.doesNotMatch(await text(h.p), /scherm uit/);
    await b.c.close(); await h.p.waitForSelector('.tag.off', {timeout: 35000}); assert.equal(await h.p.locator('.tag.off').count(), 1); await act(h.p, 'tab', 'nu'); await h.p.waitForSelector('text=Gsm niet verbonden: Bo.');
  });
  test('nieuwe code: open gsm en tv gaan mee, kale link vraagt altijd de code', [{}], async w => {
    const h = await w.jury(), a = await w.team(h.code, 'Vuurpijlen'), tv = await w.open(await w.device(), `?oefen&c=${h.code}#tv`); await tv.waitForSelector('.kq-bigcode'); await sleep(1500);
    h.p.on('dialog', d => d.accept()); await act(h.p, 'tab', 'teams'); await h.p.click('.kq-more summary'); await h.p.click('[data-kq=newcode]');
    await a.p.waitForFunction(c => !location.search.includes(c), h.code); await a.p.waitForSelector('#tname'); assert.equal(await a.p.inputValue('#tname'), 'Vuurpijlen', 'naam staat al klaar');
    const code = new URL(a.p.url()).searchParams.get('c'); await tv.waitForFunction(c => document.querySelector('.kq-bigcode')?.textContent.replace(/\s/g, '') === c, code);
    await a.p.click('[data-form=join] button[type=submit]'); await h.p.waitForSelector('text=1 team aangemeld');
    const p = await w.open(a.c, ''); await p.waitForSelector('#kqcode2'); await p.click('#kqsame'); await p.waitForSelector('text=Je bent erbij'); assert.ok(p.url().includes(code));
    await sleep(1000); const old = await w.open(h.c, `?oefen&c=${h.code}#jury`); await old.waitForSelector('text=Alles klaar?'); await sleep(1500); assert.match(await old.textContent('.kq-code'), new RegExp(h.code.slice(0, 3)), 'de oude quiz kan nog open');
  });
  test('geen twee teams met dezelfde naam', [{}], async w => {
    const h = await w.jury(); await w.team(h.code, 'Vuurpijlen'); const p = await w.open(await w.device(), '?c=' + h.code); await p.waitForSelector('#tcode');
    await p.fill('#tname', ' vuurpijlen '); await p.press('#tname', 'Enter'); await p.waitForSelector('text=Er is al een team'); assert.equal(await p.locator('.emojis button:disabled').count(), 1);
    const c = await w.device(), q = await w.open(c, '?c=' + h.code); await q.waitForSelector('#tname'); await mute(p); await mute(q); await p.fill('#tname', 'Kurken'); await q.fill('#tname', 'Kurken'); await p.press('#tname', 'Enter'); await sleep(50); await q.press('#tname', 'Enter'); await unmute(p); await unmute(q);
    await p.reload(); await q.reload(); await act(h.p, 'tab', 'teams'); await h.p.waitForSelector('text=Kurken (2)');
  });
  test("tv haalt foto's vooraf op, ook na een mislukte poging", [{}], async w => {
    const d = w.device, img = i => 'img/r1q' + i + '.jpg', asked = {};
    w.device = async i => { const c = await d(i);
      await c.route(/js\/net\.js/, async r => r.fulfill({contentType: 'text/javascript', body: require('fs').readFileSync(__dirname + '/../js/net.js', 'utf8').replace(/id: 'd1q(\d)',/g, (m, n) => m + ` img: '${img(n)}',`)}));
      await c.route(/img\//, async r => { const u = r.request().url().split('/').pop(); asked[u] = (asked[u] || 0) + 1; if (u === 'r1q2.jpg' && asked[u] === 1) return r.abort(); await sleep(900); await r.continue(); }); return c; };
    const h = await w.jury(), tv = await w.open(h.c, '?oefen#tv'); await w.team(h.code, 'A'); await sleep(8500); assert.deepEqual(asked, {'r1q1.jpg': 1, 'r1q2.jpg': 2, 'r1q3.jpg': 1});
    await start(h.p, 'd1'); await tv.waitForSelector('.tvpic img'); await sleep(150); assert.ok(await tv.$eval('.tvpic img', e => e.complete && e.naturalWidth > 0));
  });
  for (const [bw, bh] of [[320, 568], [360, 640], [390, 664], [740, 360], [667, 375]]) test(`antwoorden passen op een gsm van ${bw} bij ${bh}`, [{}], async w => {
    const h = await w.jury(), t = await w.team(h.code, 'De Fantastische Feestneuzen XL'); await t.p.setViewportSize({width: bw, height: bh}); await sleep(300);
    const fits = async what => { await sleep(400); const [b, x] = await t.p.evaluate(() => [Math.max(...[...document.querySelectorAll('.opt')].map(e => e.getBoundingClientRect().bottom)) - innerHeight, document.documentElement.scrollWidth - innerWidth]); assert.ok(b <= 0 && x <= 0, `${what}: ${b} px onder de rand, ${x} px te breed`); };
    await start(h.p, 'd1'); await t.p.waitForSelector('.opts'); await fits('open'); await mc(t.p, 1); await fits('gekozen'); await act(h.p, 'next'); await t.p.waitForSelector('text=ontkurken'); await fits('volgende');
    await start(h.p, 'd2'); await t.p.waitForSelector('[data-act=tf]'); await fits('waar of niet waar');
  });
  test('servertest', [{}], async w => {
    const p = await w.open(await w.device(), '?diag'); await p.waitForSelector('#kqdiag[data-ok="1"]'); await p.reload(); await p.waitForSelector('#kqdiag[data-kept="1"]');
  });
  test('vragen beheren: openen, nakijken, versleutelen', [{}], async w => {
    const c = await w.device(), quiz = {v: 1, rounds: [{id: 'x1', n: 1, title: 'T', kind: 'tf', format: 'F', desc: 'D', emoji: '🎉', questions: [{id: 'x1q1', q: 'Q?', a: true, show: 'Waar'}]}]};
    let blob = null; await c.route(/js\/vragen\.js/, r => r.fulfill({contentType: 'text/javascript', body: blob ? blob : 'window.KQ_KEY={}'}));
    const p = await w.open(c, 'vragen.html'); blob = await p.evaluate(async q => kqBeheer.fileText(await kqBeheer.lock(q, 'Test 1234')), quiz); await p.reload();
    await p.fill('#pin', 'fout99'); await p.click('#open button'); await p.waitForSelector('text=Die pincode klopt niet');
    await p.fill('#pin', 'test1234'); await p.click('#open button'); await p.waitForSelector('text=Geen fouten gevonden');
    quiz.rounds[0].questions[0].a = 'ja'; await p.fill('#txt', JSON.stringify(quiz)); assert.match(await p.textContent('#check'), /true of false/);
    quiz.rounds[0].questions[0].a = false; await p.fill('#txt', JSON.stringify(quiz));
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#edit button')]); blob = require('fs').readFileSync(await d.path(), 'utf8');
    const j = await w.open(c, '#jury'); await j.fill('#kqpin', 'TEST-1234'); await j.click('#kqpinf button'); await j.waitForSelector('text=Klaar om te beginnen');
    const t = await w.device(), dup = await w.open(t, 'vragen.html'); assert.ok((await dup.evaluate(q => kqBeheer.check({rounds: [q, q]}), quiz.rounds[0])).some(x => /twee keer/.test(x)));
  });
});
