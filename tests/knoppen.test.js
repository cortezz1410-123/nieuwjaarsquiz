/* Every visible button must do what it says, or be greyed out. */
const {describe, it, after} = require('node:test'), assert = require('node:assert/strict');
const {sleep, world, act, start, totals, done} = require('./helpers');
after(done);
const test = (name, fn) => it(name, {timeout: 90000}, async () => {
  const w = await world([{}]);
  try { await fn(w); assert.deepEqual(w.errors, []); } finally { await w.close(); }
});
const panel = p => p.innerText('.jwrap');
const has = (p, sel) => p.locator(sel).count().then(n => n > 0);
const closed = p => p.waitForSelector('.ctrl [data-act=reopen]');
const answer = (t, v) => t.p.click(`[data-act=mc][data-v="${v}"]`);
const pressed = (p, sel) => p.getAttribute(sel, 'aria-pressed');

describe('knoppen', {concurrency: 6}, () => {
  test('dubbelklikken doet maar één stap', async w => {
    const h = await w.jury(), p = h.p; await w.team(h.code, 'A'); await w.team(h.code, 'B');
    await start(p, 'd1'); await act(p, 'lock'); await closed(p);
    await p.dblclick('.ctrl [data-act=next]', {delay: 40}); await sleep(400);
    assert.match(await panel(p), /vraag 2 van 3[\s\S]*Teams kunnen antwoorden/i);
    await act(p, 'next'); await p.waitForSelector('text=/vraag 3 van 3/i'); await sleep(600);
    await act(p, 'next'); await p.waitForSelector('[data-act=reveal1]');
    await p.dblclick('[data-act=reveal1]', {delay: 40}); await sleep(300);
    assert.match(await panel(p), /oplossing 1 van 3/);
    await start(p, 'dt', false); await p.click('.ctrl [data-act=open]'); await act(p, 'next'); await p.waitForSelector('.ctrl [data-act=reveal]');
    await act(p, 'reveal'); await p.waitForSelector('.ctrl [data-act=finish]'); await sleep(600); await act(p, 'finish'); await p.waitForSelector('[data-act=rv][data-v="1"]'); await sleep(600);
    await p.evaluate(() => { window.taps = 0; document.addEventListener('click', () => window.taps++, true); });
    await p.dblclick('.ctrl [data-act=board], .ctrl [data-act=lobby]', {delay: 40}); await sleep(300);
    assert.equal(await p.evaluate(() => window.taps), 2);
    assert.match(await panel(p), /Klaar om te beginnen/i);
    await act(p, 'finish'); await p.waitForSelector('[data-act=rv][data-v="1"]'); /* back to the final standings */
  });

  test('kort spelen tijdens een reservevraag laat de vraag staan', async w => {
    const h = await w.jury(), p = h.p, a = await w.team(h.code, 'A');
    await start(p, 'd1'); await act(p, 'tab', 'rondes'); await p.click('.qitem >> nth=2');
    await p.waitForSelector('text=/vraag 3 van 3/i'); await a.p.waitForSelector('[data-act=mc]');
    await act(p, 'tab', 'rondes'); await act(p, 'short', '1'); await act(p, 'tab', 'nu'); await sleep(400);
    assert.match(await panel(p), /Antwoord:/);
    assert.ok(await has(a.p, '[data-act=mc]'), 'de gsm houdt de antwoorden');
    await answer(a, 2); await sleep(400); await act(p, 'next'); await p.waitForSelector('[data-act=reveal1]');
    assert.equal(await totals(p), '1');
  });

  test('het scorebord maakt plaats voor wat de jury toont', async w => {
    const h = await w.jury(), p = h.p; await w.team(h.code, 'A');
    const tv = await w.open(h.c, '?oefen#tv'), board = () => has(tv, '.v-board');
    await start(p, 'd4', false); await act(p, 'board', '1'); await tv.waitForSelector('.v-board');
    await p.click('[data-act=stage] >> nth=0'); await tv.waitForSelector('.v-stage');
    await act(p, 'board', '1'); await tv.waitForSelector('.v-board'); await act(p, 'tstart'); await sleep(400); assert.equal(await board(), false, 'timer');
    await start(p, 'd1'); await act(p, 'tab', 'scores'); await act(p, 'board', '1'); await act(p, 'tab', 'nu');
    await tv.waitForSelector('.v-board'); await sleep(600); await act(p, 'board', '0'); await tv.waitForSelector('.v-q');
    await act(p, 'lock'); await closed(p); await act(p, 'tab', 'scores'); await act(p, 'board', '1'); await act(p, 'tab', 'nu'); await tv.waitForSelector('.v-board');
    await act(p, 'reopen'); await sleep(400); assert.equal(await board(), false, 'heropenen');
  });

  test('joker: opnieuw starten en aanpassen door de jury', async w => {
    const h = await w.jury(), p = h.p, a = await w.team(h.code, 'A');
    const chip = '[data-act=jk] >> nth=0', set = '[data-act=joker]:not([data-v=""])', undo = '[data-act=joker][data-v=""]';
    await start(p, 'd1', false); await a.p.click(set); await a.p.waitForSelector(undo); await sleep(400);
    await act(p, 'tab', 'scores'); assert.equal(await pressed(p, chip), 'true', 'de keuze van het team staat aan');
    await p.click(chip); await a.p.waitForSelector(set); assert.equal(await pressed(p, chip), 'false');
    await sleep(600); await p.click(chip); await a.p.waitForSelector(undo);
    await act(p, 'tab', 'nu'); await p.click('.ctrl [data-act=open]'); await answer(a, 1); await sleep(300); await act(p, 'lock'); await closed(p);
    assert.equal(await totals(p), '2');
    await start(p, 'd1', false); await a.p.click(undo); await a.p.waitForSelector(set); await sleep(400);
    assert.equal(await totals(p), '1', 'joker teruggenomen');
    await a.p.click(set); await a.p.waitForSelector(undo); await sleep(400);
    assert.equal(await totals(p), '2');
    await p.click('.ctrl [data-act=open]'); await sleep(300); await act(p, 'lock'); await closed(p);
    assert.equal(await totals(p), '2');
    await act(p, 'tab', 'scores'); await p.click(chip); await sleep(300);
    assert.equal(await p.textContent('td.tot'), '1', 'jury zet de joker na de start uit');
  });

  test('terwijl een vraag sluit zijn knoppen grijs, niet stil', async w => {
    const h = await w.jury(), p = h.p; await w.team(h.code, 'A');
    await start(p, 'd1'); await act(p, 'lock'); await act(p, 'tab', 'rondes'); await p.waitForSelector('.wait');
    assert.ok(await p.isDisabled('[data-act=start][data-v=d2]'));
    await act(p, 'tab', 'scores'); assert.ok(await p.isEnabled('[data-act=board]'));
    await p.click('[data-act=jk] >> nth=0'); await sleep(200);
    assert.equal(await pressed(p, '[data-act=jk] >> nth=0'), 'true');
    await act(p, 'tab', 'rondes'); await act(p, 'start', 'd2'); /* waits until the button works again */
    await p.waitForSelector('.ctrl [data-act=open]'); assert.ok(!await has(p, '.wait'));
  });

  test('een getypt proefantwoord komt niet terug na wissen', async w => {
    const h = await w.jury(), p = h.p, a = await w.team(h.code, 'A');
    const round = async () => { await start(p, 'd3'); await a.p.waitForSelector('[data-qid]'); };
    await round(); await a.p.click('[data-form=ans] button'); await a.p.waitForSelector('text=Typ eerst een antwoord');
    await a.p.fill('[data-qid]', 'januari'); await a.p.waitForSelector('text=Opgeslagen'); await act(p, 'lock'); await closed(p);
    assert.equal(await totals(p), '1');
    await act(p, 'tab', 'teams'); await act(p, 'ask-reset', '0'); await act(p, 'modal-yes'); await a.p.waitForSelector('text=Je bent erbij');
    await act(p, 'tab', 'nu'); await p.waitForSelector('.ctrl [data-act=start]'); await round();
    assert.equal(await a.p.inputValue('[data-qid]'), '');
    await act(p, 'lock'); await closed(p); assert.equal(await totals(p), '0');
  });

  test('naam wijzigen: annuleren, en de quiz gaat voor', async w => {
    const h = await w.jury(), a = await w.team(h.code, 'A');
    await act(a.p, 'edit'); await act(a.p, 'edit-no'); await a.p.waitForSelector('text=Je bent erbij');
    await act(a.p, 'edit'); await a.p.waitForSelector('#tname'); await start(h.p, 'd1');
    await a.p.waitForSelector('[data-act=mc]');
  });

  test('timer, vinkje, emoji en venster reageren zichtbaar', async w => {
    const h = await w.jury(), p = h.p, a = await w.team(h.code, 'A');
    await start(p, 'd3'); await a.p.click('[data-qid]'); await a.p.keyboard.type('ru');
    await act(p, 'tpref', '0'); await p.waitForSelector('[data-act=tstop]', {state: 'detached'});
    await a.p.waitForSelector('[data-candle]', {state: 'detached'}); /* also while someone is typing */
    assert.ok(!await has(p, '[data-act=tadd]')); assert.equal(await a.p.inputValue('[data-qid]'), 'ru');
    await act(p, 'tpref', '30'); await a.p.waitForSelector('[data-candle]'); await act(p, 'tadd');
    await a.p.waitForFunction(() => parseInt(document.querySelector('[data-timer]')?.textContent) > 35);
    await start(p, 'd1'); await act(p, 'lock'); await closed(p); await act(p, 'reopen'); await p.waitForSelector('text=nu uit');
    assert.equal(await p.isChecked('[data-pref=auto]'), false); await p.check('[data-pref=auto]');
    await answer(a, 1); await p.waitForSelector('[data-act=reopen]', {timeout: 9000}); /* closes by itself again */
    await a.p.click('[data-act=react] >> nth=0'); await sleep(150); assert.ok(await a.p.isDisabled('[data-act=react] >> nth=1')); await a.p.click('[data-act=react] >> nth=1');
    await act(p, 'tab', 'teams'); await p.waitForSelector('.wait', {state: 'detached'}); await p.locator('[data-act=ask-reset]').first().click(); await p.waitForSelector('.modal'); await sleep(100);
    assert.equal(await p.evaluate(() => document.activeElement.dataset.act), 'modal-no');
    await p.keyboard.press('Escape'); await p.waitForSelector('.modal', {state: 'detached'});
  });

  test('een verwijderd team begint opnieuw zonder oude punten', async w => {
    const h = await w.jury(), p = h.p, a = await w.team(h.code, 'A');
    await start(p, 'd1'); await answer(a, 1); await sleep(300); await act(p, 'lock'); await closed(p); assert.equal(await totals(p), '1');
    await act(p, 'tab', 'teams'); await act(p, 'ask-remove'); await act(p, 'modal-yes'); await a.p.waitForSelector('#tname');
    await a.p.fill('#tname', 'A'); await a.p.click('[data-form=join] button[type=submit]'); await p.waitForSelector('[data-act=ask-remove]'); await sleep(300);
    assert.equal(await totals(p), '0');
  });
});
