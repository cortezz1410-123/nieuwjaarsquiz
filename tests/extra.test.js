/* The solution right after a question, the pause and the souvenir. */
const {describe, it, after} = require('node:test'), assert = require('node:assert/strict');
const {sleep, world, act, start, totals, text, done} = require('./helpers');
after(done);
const test = (name, fn) => it(name, {timeout: 90000}, async () => {
  const w = await world([{}]);
  try { await fn(w); assert.deepEqual(w.errors, []); } finally { await w.close(); }
});
const mc = (t, v) => t.p.click(`[data-act=mc][data-v="${v}"]`);
const secs = p => p.evaluate(() => parseInt(document.querySelector('[data-timer]').textContent));
const has = async (p, sel) => await p.locator(sel).count() > 0;

describe('oplossing, pauze, aandenken', {concurrency: 5}, () => {
  test('oplossing meteen na de vraag, daarna alleen de overige', async w => {
    const h = await w.jury(), p = h.p, a = await w.team(h.code, 'A'), b = await w.team(h.code, 'B'), tv = await w.open(h.c, '?oefen#tv');
    await start(p, 'd1'); await mc(a, 1); await mc(b, 0); await sleep(300);
    assert.ok(!await has(p, '[data-act=solve]'), 'niet zolang de vraag open is');
    await act(p, 'lock'); await p.waitForSelector('[data-act=solve]');
    assert.ok(!/Juiste antwoord/.test(await text(a.p) + await text(b.p)));
    await act(p, 'solve'); await tv.waitForSelector('text=Oplossing 1 van 3'); await tv.waitForSelector('.rcol.yes .tag, .rcol.yes [data-k]');
    await a.p.waitForSelector('text=Juist!'); await b.p.waitForSelector('text=Helaas, fout');
    assert.ok(!await has(p, '[data-act=reopen]'));
    await act(p, 'next'); await a.p.waitForSelector('text=Vraag 2 van 3'); await tv.waitForSelector('.v-q');
    await act(p, 'next'); await a.p.waitForSelector('text=Vraag 3 van 3'); await act(p, 'next');
    await p.waitForSelector('text=Overige oplossingen'); await act(p, 'reveal1'); await tv.waitForSelector('text=Oplossing 2 van 3');
    await p.waitForSelector('text=Oplossing 3 tonen'); await act(p, 'rnext'); await tv.waitForSelector('text=Oplossing 3 van 3');
    await p.waitForSelector('text=Punten van de ronde tonen'); await act(p, 'rnext'); await tv.waitForSelector('text=De oplossingen');
    assert.equal(await totals(p), '1,0');
    await start(p, 'd2'); for (const n of [1, 2]) { await a.p.waitForSelector(`text=Vraag ${n} van 2`); await act(p, 'lock'); await act(p, 'solve'); await sleep(200); await act(p, 'next'); }
    await p.waitForSelector('[data-act=reveal]:has-text("Punten van de ronde")'); /* everything was shown already */
  });

  test('pauze bevriest de klok en bewaart antwoorden', async w => {
    const h = await w.jury(), p = h.p, a = await w.team(h.code, 'A'), b = await w.team(h.code, 'B'), tv = await w.open(h.c, '?oefen#tv');
    await start(p, 'd1'); await mc(a, 1); await sleep(1500); await act(p, 'pause');
    for (const x of [a.p, b.p, tv]) await x.waitForSelector('text=Even pauze');
    assert.ok(!/Hoeveel letters/.test(await text(tv) + await text(b.p)), 'de vraag is verborgen');
    const still = Number((await p.innerText('.jwrap')).match(/stil op (\d+) s/)[1]);
    await p.reload(); await p.waitForSelector('[data-act=resume]'); await sleep(2500);
    await act(p, 'board', '1'); await tv.waitForSelector('.v-board'); await act(p, 'resume');
    await tv.waitForSelector('.v-q'); await b.p.waitForSelector('[data-act=mc]');
    const go = await secs(b.p); assert.ok(Math.abs(go - still) <= 1, `${still} -> ${go}`);
    assert.equal(await a.p.getAttribute('[data-act=mc][data-v="1"]', 'aria-pressed'), 'true');
    await mc(b, 1); await p.waitForSelector('[data-act=solve]', {timeout: 9000}); /* closes by itself */
    assert.equal(await totals(p), '1,1');
  });

  test('pauze: getypt antwoord blijft, en een andere ronde starten verliest niets', async w => {
    const h = await w.jury(), p = h.p, a = await w.team(h.code, 'A');
    await start(p, 'd3'); await a.p.waitForSelector('[data-qid]'); await a.p.fill('[data-qid]', 'januari'); await act(p, 'pause');
    await a.p.waitForSelector('text=Even pauze'); await act(p, 'resume'); await a.p.waitForSelector('[data-qid]');
    assert.equal(await a.p.inputValue('[data-qid]'), 'januari');
    await act(p, 'pause'); await a.p.waitForSelector('text=Even pauze');
    await act(p, 'tab', 'rondes'); await act(p, 'start', 'd4'); await act(p, 'tab', 'nu'); await p.waitForSelector('[data-act=stage]', {timeout: 9000});
    assert.equal(await totals(p), '1');
    await p.click('[data-act=stage] >> nth=0'); await act(p, 'tstart'); await sleep(300); await act(p, 'pause'); await a.p.waitForSelector('text=Even pauze');
    await act(p, 'resume'); await p.waitForSelector('[data-act=tstop]'); assert.ok(await secs(p) > 55);
  });

  test('aandenken na de finale', async w => {
    const h = await w.jury(), p = h.p, a = await w.team(h.code, 'De Vuurpijlen met een heel lang'), b = await w.team(h.code, 'B');
    await start(p, 'd1'); await mc(a, 1); await sleep(300); await act(p, 'lock'); await p.waitForSelector('[data-act=solve]');
    await start(p, 'dt', false); await p.click('.ctrl [data-act=open]'); await act(p, 'next'); await act(p, 'reveal'); await act(p, 'finish');
    await a.p.waitForSelector('text=te onthullen'); assert.ok(!await has(a.p, '[data-act=photo]'));
    await act(p, 'rv', 'all'); await act(a.p, 'photo'); await a.p.waitForSelector('img.keep');
    assert.deepEqual(await a.p.evaluate(async () => { const i = document.querySelector('img.keep'); await i.decode(); return [i.naturalWidth, i.naturalHeight]; }), [1080, 1350]);
    await a.p.evaluate(() => { navigator.share = undefined; });
    const [file] = await Promise.all([a.p.waitForEvent('download'), act(a.p, 'photo-save')]); assert.match(file.suggestedFilename(), /^nieuwjaarsquiz-\d{4}\.png$/);
    await act(p, 'awards', '1'); await a.p.waitForSelector('[data-act=photo]'); await act(p, 'photo'); await p.waitForSelector('img.keep');
  });
});
