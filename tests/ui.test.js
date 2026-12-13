// Pruebas de pantallas con Playwright (navegador, sin Android): node tests/ui.test.js [carpeta_capturas]
const { chromium } = require('playwright');
const path = require('path'), assert = require('assert');
const A = 'file://' + path.join(__dirname, '..', 'app', 'src', 'main', 'assets');
const SHOTS = process.argv[2];
(async () => {
  const b = await chromium.launch(); const errs = [];
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, acceptDownloads: true });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.goto(A + '/app.html#panel'); await p.waitForTimeout(300);
    assert(await p.isVisible('text=Tu diagnóstico'));
    // practicar: 6 respuestas (3 bien, 3 mal)
    await p.click('#tabs [data-v="practicar"]');
    for (let i = 0; i < 6; i++) {
      const correct = await p.evaluate(() => [...document.querySelectorAll('#pCard .opt')].filter(b => Core.BYN.get(document.querySelector('#pCard .pill').textContent.slice(1)).a.includes(b.dataset.l)).map(b => b.dataset.l));
      const all = await p.$$eval('#pCard .opt', bs => bs.map(b => b.dataset.l));
      const pick = i % 2 ? all.filter(l => !correct.includes(l)).slice(0, correct.length) : correct;
      await p.waitForTimeout(i === 5 ? 100 : 4100 / 6); // la última muy rápida = posible adivinanza
      for (const L of pick) await p.click(`#pCard .opt[data-l="${L}"]`);
      await p.click('#pCard [data-go]');
      await p.click('#pCard [data-next]');
    }
    const n = await p.evaluate(() => Core.attempts.length); assert.strictEqual(n, 6);
    // simulacro de 10
    await p.click('#tabs [data-v="simulacro"]');
    await p.fill('#simCustom', '9'); await p.click('#simGo');
    assert(await p.isVisible('text=El mínimo es 10'));
    await p.click('#simChips [data-n="10"]'); await p.click('#simGo');
    assert.match(await p.textContent('#simLeft'), /Quedan 24:0\d|Quedan 24:00|Quedan 23:5\d/);
    for (let i = 0; i < 10; i++) { await p.click('#v-simulacro .opt >> nth=0'); if (i < 9) await p.click('#sNext'); }
    if (SHOTS && scheme === 'light') await p.screenshot({ path: SHOTS + '/sim-run.png' });
    await p.click('#sEnd');
    assert(await p.isVisible('text=Resultado'));
    const s = await p.evaluate(() => [Core.sims.length, Core.attempts.length]); assert.deepStrictEqual(s, [1, 16]);
    if (SHOTS && scheme === 'light') await p.screenshot({ path: SHOTS + '/sim-result.png' });
    // panel con datos
    await p.click('#tabs [data-v="panel"]');
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/panel-${scheme}.png`, fullPage: true });
    // admin: exportar, umbrales, importar, borrar
    await p.click('#tabs [data-v="admin"]');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#exA')]);
    assert.match(dl.suggestedFilename(), /examforge-respuestas-.*\.csv/);
    const backup = await p.evaluate(() => Core.backup());
    await p.fill('input[data-k="guessSec"]', '6'); await p.click('#saveS');
    assert.strictEqual(await p.evaluate(() => Core.settings.guessSec), 6);
    await p.click('#wipe'); await p.click('#wipe');
    assert.strictEqual(await p.evaluate(() => Core.attempts.length), 0);
    await p.evaluate(t => window.onImport(t), backup);
    assert.strictEqual(await p.evaluate(() => Core.attempts.length), 16);
    await p.fill('#bText', '113');
    assert.strictEqual(await p.$$eval('#bTable tr[data-q]', r => r.length), 1);
    if (SHOTS && scheme === 'light') await p.screenshot({ path: SHOTS + '/admin.png', fullPage: true });
    for (const v of ['panel', 'practicar', 'simulacro', 'admin']) {
      await p.click(`#tabs [data-v="${v}"]`);
      const w = await p.evaluate(() => document.documentElement.scrollWidth); assert(w <= 390, `${v} se desborda: ${w}px`);
    }
    // pantalla de bloqueo
    const g = await ctx.newPage(); g.on('pageerror', e => errs.push(e.message));
    await g.goto(A + '/quiz.html?mode=gate&app=Instagram');
    const a = await g.evaluate(() => Core.BYN.get(document.querySelector('#card .pill').textContent.slice(1)).a);
    for (const L of a) await g.click(`#card .opt[data-l="${L}"]`);
    await g.click('#card [data-go]'); await g.click('#card [data-next]');
    assert.strictEqual(await g.title(), 'UNLOCKED');
    const last = await g.evaluate(() => Core.attempts[Core.attempts.length - 1]);
    assert.strictEqual(last.m, 'gate'); assert.strictEqual(last.app, 'Instagram'); assert.strictEqual(last.ord.length, 4);
    if (SHOTS && scheme === 'dark') await g.screenshot({ path: SHOTS + '/gate-dark.png' });
    await ctx.close();
  }
  await b.close();
  assert.deepStrictEqual(errs, []);
  console.log('OK: pruebas de pantallas en modo claro y oscuro');
})().catch(e => { console.error(e); process.exit(1); });
