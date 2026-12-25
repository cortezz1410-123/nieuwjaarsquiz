/* Speelduur, muziek, foto's bij de oplossing, wie schreef wat, de aftelklok en de quiz op papier. */
const {describe, it, after} = require('node:test'), assert = require('node:assert/strict');
const {sleep, world, act, start, totals, text, done} = require('./helpers');
after(done);
const test = (name, fn) => it(name, {timeout: 90000}, async () => {
  const w = await world([{}]);
  try { await fn(w); assert.deepEqual(w.errors, []); } finally { await w.close(); }
});
const has = async (p, sel) => await p.locator(sel).count() > 0;
/* a quiz of our own instead of the practice quiz, behind a pin code */
const EIGEN = {v: 1, rounds: [
  {id: 'e1', n: 1, title: 'Een', kind: 'mc', format: 'F', desc: 'D', joker: true, questions: [
    {id: 'e1q1', q: 'Vraag met foto?', opts: ['Kat', 'Hond', 'Vis'], a: 1, show: 'B · Hond', img: 'img/r1q1.jpg', late: true},
    {id: 'e1q2', q: 'Gewone foto?', opts: ['Kat', 'Hond', 'Vis'], a: 0, show: 'A · Kat', img: 'img/r1q2.jpg'}]},
  {id: 'e2', n: 2, title: 'Twee', kind: 'act', format: 'F', desc: 'D', items: [{id: 'w', label: 'Woorden', max: 2}], stages: [{id: 'b1', type: 'words', label: 'Beurt 1', words: [['✏️', 'Kaars'], ['🎭', 'Slapen']]}]},
  {id: 'e3', n: 3, title: 'Drie', kind: 'fam', format: 'F', desc: 'D', prompts: [{id: 'p1', q: 'Beste dag?'}]},
  {id: 'e4', n: 4, title: 'Vier', kind: 'open', format: 'F', desc: 'D', joker: true, questions: [{id: 'e4q1', q: 'Wie zingt?', show: 'Zangeres X', acc: ['x'], play: {nummer: 'Geheim lied', van: 'Vanaf het begin.', zonder: 'Wie zong het?'}}]},
]};

describe('nieuwe onderdelen', {concurrency: 5}, () => {
  test('één uur spelen: alleen de gekozen rondes, met een eigen nummering', async w => {
    const h = await w.jury(), p = h.p, a = await w.team(h.code, 'A'); await sleep(300);
    const duur = async () => { const m = (await p.textContent('.shortbar')).match(/Speelduur ± (?:(\d+) u ?)?(\d+)?/); return Number(m[1] || 0) * 60 + Number(m[2] || 0); };
    const lang = await duur(); await act(p, 'short', '2'); await p.waitForSelector('[data-act=short][data-v="2"][aria-pressed=true]'); assert.ok(await duur() < lang, 'korter');
    await act(p, 'tab', 'rondes'); await p.waitForSelector('.rcard'); assert.deepEqual(await p.$$eval('.rcard [data-act=start]', e => e.map(x => x.dataset.v)), ['d1', 'd5', 'dt']); await act(p, 'tab', 'nu');
    await start(p, 'd1'); await a.p.click('[data-act=mc][data-v="1"]'); await sleep(200); await act(p, 'lock'); await p.waitForSelector('[data-act=solve]'); await act(p, 'next'); await a.p.waitForSelector('text=Vraag 2 van 2');
    await act(p, 'next'); await p.waitForSelector('[data-act=reveal]'); await act(p, 'reveal'); assert.equal(await totals(p), '1');
    await start(p, 'd5', false); await a.p.waitForSelector('text=/Ronde 2/'); /* the fifth round is now the second */
    await act(p, 'tab', 'rondes'); await act(p, 'short', '0'); await p.waitForFunction(() => document.querySelectorAll('.rcard [data-act=start]').length === 6);
    await act(p, 'tab', 'nu'); assert.equal(await totals(p), '1', 'de punten blijven');
  });

  test('foto pas bij de oplossing, en de titel van het lied alleen bij de jury', async w => {
    const c = await w.device(); let blob = 'window.KQ_KEY={}'; await c.route(/js\/vragen\.js/, r => r.fulfill({contentType: 'text/javascript', body: blob}));
    const v = await w.open(c, 'vragen.html'); blob = await v.evaluate(async q => kqBeheer.fileText(await kqBeheer.lock(q, 'Test 1234')), EIGEN); await v.close();
    const p = await w.open(c, '#jury'); await p.fill('#kqpin', 'test1234'); await p.click('#kqpinf button'); await p.waitForSelector('text=Klaar om te beginnen');
    assert.match(await text(p), /Muziek voor ronde 4.*Geheim lied/s);
    await act(p, 'tab', 'teams'); const code = (await p.textContent('.kq-code')).replace(/\s/g, ''); await act(p, 'tab', 'nu');
    const a = await w.team(code, 'A'), tv = await w.open(c, '#tv'); await sleep(300);
    await start(p, 'e1', false); await a.p.waitForSelector('text=/Later kan het ook nog in ronde 4/'); await p.click('.ctrl [data-act=open]');
    await tv.waitForSelector('.v-q'); assert.ok(!await has(tv, '.tvpic'), 'de foto verklapt niets');
    await act(p, 'lock'); await p.waitForSelector('[data-act=solve]'); await act(p, 'solve'); await tv.waitForSelector('.v-one .tvpic img');
    await act(p, 'next'); await tv.waitForSelector('.v-q .tvpic img');
    await start(p, 'e4', false); await p.waitForSelector('text=Leg deze muziek klaar'); assert.doesNotMatch(await text(tv) + await text(a.p), /Geheim/);
    await p.click('.ctrl [data-act=open]'); await p.waitForSelector('text=Speel nu af: Geheim lied'); await tv.waitForSelector('.tvpic.lp svg'); await a.p.waitForSelector('text=Luister goed');
    assert.doesNotMatch(await tv.content() + await a.p.content(), /Geheim/);
    assert.match(await p.getAttribute('a[href*="youtube"]', 'href'), /search_query=Geheim%20lied$/);
  });

  test('na de vriendenronde komt wie wat schreef, vraag per vraag', async w => {
    const h = await w.jury(), p = h.p, a = await w.team(h.code, 'Ada'), b = await w.team(h.code, 'Bo'), tv = await w.open(h.c, '?oefen#tv');
    for (const [t, x, y] of [[a, 'sokken', 'kaas'], [b, 'een zeef', '']]) { await t.p.fill('#fam-f1', x); if (y) await t.p.fill('#fam-f2', y); await t.p.click('[data-form=fam] button'); }
    await sleep(500); await start(p, 'd5'); assert.doesNotMatch(await text(tv), /Ada schreef|Bo schreef/);
    for (let i = 0; i < 2; i++) { await act(p, 'next'); await sleep(300); } await p.waitForSelector('[data-act=reveal]', {timeout: 15000}); await act(p, 'reveal'); await tv.waitForSelector('text=De oplossingen');
    await p.click('[data-act=alle][data-v="0"]'); await tv.waitForSelector('.v-alle'); assert.equal(await tv.locator('.antw').count(), 2); assert.match(await text(tv), /sokken.*Ada.*een zeef.*Bo/s);
    await a.p.waitForSelector('text=een zeef'); await p.click('[data-act=alle][data-v="1"]'); await tv.waitForSelector('text=vraag 2 van 2'); assert.equal(await tv.locator('.antw').count(), 1);
    await p.click('[data-act=alle][data-v="2"]'); await tv.waitForSelector('text=De oplossingen');
  });

  test('aftelklok: vraag in pauze, tien seconden, kurk, en verder spelen', async w => {
    const h = await w.jury(), p = h.p, a = await w.team(h.code, 'A'), tv = await w.open(h.c, '?oefen#tv');
    await start(p, 'd1'); await a.p.click('[data-act=mc][data-v="1"]'); await sleep(200);
    await act(p, 'aftel', '1'); await tv.waitForSelector('.v-aftel .wijzer'); await a.p.waitForSelector('text=Nog even tot'); assert.match(await tv.textContent('.wijzer'), /^\d+:\d\d(:\d\d)?$/);
    await act(p, 'aftel', '0'); await tv.waitForSelector('text=Even pauze');
    await act(p, 'aftel', 'proef'); await tv.waitForSelector('text=Glazen vol?'); await tv.waitForSelector('.tel', {timeout: 15000}); assert.match(await tv.textContent('.tel'), /^(10|\d)$/);
    await tv.waitForSelector('.v-aftel.nul', {timeout: 15000}); await a.p.waitForSelector('text=Gelukkig nieuwjaar!'); await p.waitForSelector('text=De kurk is geknald');
    await act(p, 'aftel', '0'); await act(p, 'resume'); await tv.waitForSelector('.v-q'); await a.p.waitForSelector('[data-act=mc][aria-pressed=true]');
  });

  test('de quiz op papier', async w => {
    const c = await w.device(); let blob = 'window.KQ_KEY={}'; await c.route(/js\/vragen\.js/, r => r.fulfill({contentType: 'text/javascript', body: blob}));
    const p = await w.open(c, 'vragen.html#afdrukken'); blob = await p.evaluate(async q => kqBeheer.fileText(await kqBeheer.lock(q, 'Test 1234')), EIGEN); await p.reload(); await p.waitForSelector('text=om de quiz af te drukken');
    await p.fill('#pin', 'test1234'); await p.click('#open button'); await p.waitForSelector('#druk button'); await p.evaluate(() => { window.print = () => { window.gedrukt = true; }; });
    await p.fill('#teams', '3'); await p.click('#druk button'); await p.waitForFunction(() => window.gedrukt);
    assert.ok(!await p.isVisible('#papier'), 'niet op het scherm'); await p.emulateMedia({media: 'print'}); assert.ok(await p.isVisible('#papier') && !await p.isVisible('#edit'));
    const t = (await p.innerText('#papier')).replace(/\s+/g, ' ');
    for (const x of ['Vraag met foto?', 'B, Hond', 'Speel af: Geheim lied', 'Kaars', 'Beste dag?', 'Scoreblad']) assert.ok(t.includes(x), x);
    assert.equal(t.split('Antwoordblad').length - 1, 3); assert.equal(t.split('vooraf invullen').length - 1, 3);
    assert.deepEqual(await p.evaluate(q => kqBeheer.check({rounds: [Object.assign({}, q, {uur: 0})]}), EIGEN.rounds[0]), ["Ronde 1: 'uur' (het aantal vragen als je één uur speelt) moet een getal vanaf 1 zijn."]);
  });
});
