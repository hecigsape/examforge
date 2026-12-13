// Pruebas del motor de estudio: node tests/core.test.js
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const ASSETS = path.join(__dirname, '..', 'app', 'src', 'main', 'assets');
function boot(store = {}) {
  const mem = Object.assign({ attempts: '', sims: '', settings: '{}' }, store);
  const Android = {
    config: () => '{"wait":5,"grace":10}', settings: () => mem.settings, setSettings: s => { mem.settings = s; },
    attempts: () => mem.attempts, appendAttempt: l => { mem.attempts += l + '\n'; },
    sims: () => mem.sims, appendSim: l => { mem.sims += l + '\n'; }, legacy: () => mem.legacy || '{}',
    log: () => '', clearProgress: () => { mem.attempts = ''; mem.sims = ''; },
    restore: (a, s, st) => { mem.attempts = a; mem.sims = s; mem.settings = st; }
  };
  const ctx = { window: { Android }, console, Date, Math, JSON, Set, Map, URL: {}, Blob: function () {} };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ASSETS, 'questions.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ASSETS, 'core.js'), 'utf8'), ctx);
  return { Core: ctx.window.Core, mem };
}
const DAY = 86400000;
let { Core, mem } = boot();
assert.strictEqual(Core.QS.length, 387);

// 1. Sin historial: todas las preguntas son nuevas y se reparten por peso del examen
const counts = {};
for (let i = 0; i < 3000; i++) { const p = Core.pick(); assert.strictEqual(p.kind, 'nueva'); const s = p.q.c[0]; counts[s] = (counts[s] || 0) + 1; }
console.log('reparto de nuevas por sección (peso 13/16/21/20/18/13):', counts);
assert(counts['3'] > counts['1'], 'la sección 3 (21%) debe salir más que la 1 (13%)');

// 2. Una pregunta respondida no se repite antes de 45 minutos
const t0 = Date.now() - 10 * DAY;
const q = Core.QS[0];
Core.record({ n: q.n, ch: q.a, ok: true, ms: 9000, t: t0, m: 'prac' });
for (let i = 0; i < 500; i++) assert.notStrictEqual(Core.pick({ now: t0 + 10 * 60000 }).q.n, q.n);

// 3. Duplicadas: no sale la otra versión enseguida
const dup = Core.QS.find(x => x.dg);
const orig = Core.BYN.get(dup.dg);
Core.record({ n: orig.n, ch: orig.a, ok: true, ms: 9000, t: t0, m: 'prac' });
for (let i = 0; i < 500; i++) assert.notStrictEqual(Core.pick({ now: t0 + 10 * 60000 }).q.n, dup.n);
// y el primer intento de la duplicada no cuenta como "primera vez"
const a = Core.record({ n: dup.n, ch: dup.a, ok: true, ms: 9000, t: t0 + 2 * DAY, m: 'prac' });
assert.strictEqual(a.f, 0);

// 4. Repetir y acertar enseguida no da dominio; el primer intento sí cuenta
({ Core, mem } = boot());
const cat = '3.2', qs = Core.QS.filter(x => x.c === cat);
let t = Date.now() - 30 * DAY;
for (let r = 0; r < 20; r++) for (const x of qs.slice(0, 3)) Core.record({ n: x.n, ch: x.a, ok: true, ms: 8000, t: (t += 3600000), m: 'prac' });
let d = Core.diagnose();
console.log('3 preguntas repetidas 20 veces:', d.subs[cat].status, 'primer intento', d.subs[cat].first, 'repetición', d.subs[cat].rep);
assert.strictEqual(d.subs[cat].status, 'insuficiente');
assert(d.subs[cat].mastery < 0.5);

// 5. Dominio real: muchas preguntas distintas bien a la primera + retención espaciada
for (const x of qs.slice(3, 13)) Core.record({ n: x.n, ch: x.a, ok: true, ms: 8000, t: (t += 3600000), m: 'prac' });
d = Core.diagnose();
assert.strictEqual(d.subs[cat].status, 'progreso', 'sin retención no está dominado');
for (const x of qs.slice(3, 7)) Core.record({ n: x.n, ch: x.a, ok: true, ms: 8000, t: (t += 5 * DAY), m: 'prac' });
d = Core.diagnose();
console.log('con retención:', d.subs[cat].status, d.subs[cat].ret);
assert.strictEqual(d.subs[cat].status, 'dominado');

// 6. Adivinanzas (< 4 s) no suman al dominio
({ Core, mem } = boot());
const qs2 = Core.QS.filter(x => x.c === '4.1');
for (const x of qs2.slice(0, 10)) Core.record({ n: x.n, ch: x.a, ok: true, ms: 1500, m: 'gate', app: 'Instagram' });
d = Core.diagnose();
assert.strictEqual(d.subs['4.1'].guesses, 10);
assert.strictEqual(d.subs['4.1'].first[1], 0);

// 7. Fallos: débil, confusiones y repaso pronto
({ Core, mem } = boot());
const qs3 = Core.QS.filter(x => x.c === '2.1');
t = Date.now() - 2 * DAY;
for (const x of qs3.slice(0, 8)) { const wrong = x.o.map(o => o[0]).find(L => !x.a.includes(L)); Core.record({ n: x.n, ch: wrong, ok: false, ms: 12000, t: (t += 60000), m: 'prac' }); }
d = Core.diagnose();
assert.strictEqual(d.subs['2.1'].status, 'debil');
assert(d.confusions.length > 0);
console.log('confusiones:', d.confusions.slice(0, 3).map(c => `${c.chose} → ${c.was} (${c.count})`));
console.log('refuerza:', d.reinforce.slice(0, 3).map(r => r.c + ' ' + r.status));
assert.strictEqual(d.reinforce[0].c, '2.1');
const p = Core.pick({ now: Date.now() });
console.log('siguiente tras fallar:', p.kind, p.q.c);

// 8. Simulacro: tamaño, sin duplicadas y reparto por sección
({ Core, mem } = boot());
for (const n of [10, 25, 50, 60]) {
  const s = Core.simPick(n);
  assert.strictEqual(s.length, n);
  assert.strictEqual(new Set(s.map(Core.group)).size, n);
}
const s50 = Core.simPick(50), bySec = {};
s50.forEach(x => { bySec[x.c[0]] = (bySec[x.c[0]] || 0) + 1; });
console.log('simulacro de 50 por sección:', bySec);

// 9. Respaldo e importación
Core.record({ n: Core.QS[5].n, ch: 'A', ok: Core.QS[5].a === 'A', ms: 7000, m: 'sim', sid: 's1' });
Core.saveSim({ id: 's1', t: Date.now(), n: 10, ok: 1, answered: 1, durMs: 1000, limitMs: 1440000, bySec: {} });
const b = Core.backup();
({ Core, mem } = boot());
const r = Core.restore(b);
assert.deepStrictEqual([r.attempts, r.sims], [1, 1]);
assert(Core.attemptsCSV().split('\n').length === 2);
assert(Core.diagnosisCSV().split('\n').length === 15);

// 10. Historial previo (solo contadores): marca vistas sin sumar al dominio
({ Core, mem } = boot({ legacy: JSON.stringify({ [Core.QS[0].n]: [3, 0, Date.now() - 5 * DAY] }) }));
d = Core.diagnose();
assert.strictEqual(d.totals.seen, 1);
assert.strictEqual(d.totals.firstN, 0);
const a2 = Core.record({ n: Core.QS[0].n, ch: Core.QS[0].a, ok: true, ms: 8000 });
assert.strictEqual(a2.f, 0);
console.log('OK: todas las pruebas del motor pasaron');
