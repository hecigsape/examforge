/* ExamForge · motor de estudio (compartido por quiz.html y app.html).
 *
 * Fuente de verdad: un registro de intentos (una línea JSON por respuesta) que
 * guarda la parte nativa en el teléfono. Todo lo demás (repaso espaciado,
 * cobertura, diagnóstico, confusiones) se calcula a partir de ese registro.
 *
 * Campos de un intento:
 *   t   fecha (ms)            n    pregunta          c   categoría (1.1–6.2)
 *   ord orden mostrado (letras originales, p. ej. "CADB")
 *   ch  opción(es) elegidas (letras originales)       ok  1 acierto / 0 error
 *   ms  milisegundos para responder                   f   1 = primera vez que ves la pregunta (o su duplicada)
 *   gap ms desde el intento anterior de la pregunta   g   1 = posible adivinanza (muy rápida)
 *   m   modo: gate | prac | sim                       app app que intentabas abrir   sid id del simulacro
 */
(function () {
  'use strict';
  const D = window.QDATA;
  const QS = D.qs;
  const BYN = new Map(QS.map(q => [q.n, q]));
  const SUBS = Object.keys(D.sub).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const SECS = Object.keys(D.sec).sort();
  const SECW = D.w;
  const SUBW = {};
  SUBS.forEach(c => { const s = c.split('.')[0]; SUBW[c] = SECW[s] / SUBS.filter(x => x.split('.')[0] === s).length; });
  const DAY = 86400000, MIN = 60000;
  const INTERVALS = [0, 1, 3, 7, 21, 60]; // días de repaso por caja 1..5
  const DEFAULTS = {
    master: 80,        // % de aciertos en primer intento para "dominado"
    masterMin: 8,      // preguntas distintas mínimas para "dominado"
    retMin: 3,         // repasos espaciados mínimos para confirmar retención
    retAcc: 70,        // % de aciertos en repasos espaciados
    weak: 60,          // por debajo: "débil"
    insufficient: 5,   // menos preguntas distintas: "datos insuficientes"
    guessSec: 4,       // respuestas más rápidas: posible adivinanza
    retDays: 3,        // días mínimos entre intentos para contar como retención
    newRatio: 70,      // % de preguntas nuevas mientras quede temario sin ver
    minGapMin: 45      // minutos mínimos antes de repetir una pregunta
  };
  const group = q => (q && q.dg) || (q && q.n);

  /* ---------- puente con Android (o simulado en un navegador) ---------- */
  const A = window.Android || (function () {
    const ls = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
    const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
    return {
      mock: true,
      config: () => '{"wait":5,"grace":10}',
      settings: () => ls('ef_settings') || '{}',
      setSettings: s => set('ef_settings', s),
      attempts: () => ls('ef_attempts'),
      appendAttempt: l => set('ef_attempts', ls('ef_attempts') + l + '\n'),
      sims: () => ls('ef_sims'),
      appendSim: l => set('ef_sims', ls('ef_sims') + l + '\n'),
      legacy: () => '{}',
      log: () => '(registro solo disponible en el teléfono)',
      clearProgress: () => { ['ef_attempts', 'ef_sims'].forEach(k => set(k, '')); },
      restore: (a, s, st) => { set('ef_attempts', a); set('ef_sims', s); if (st) set('ef_settings', st); },
      unlock: () => { document.title = 'UNLOCKED'; },
      leave: () => { document.title = 'LEFT'; },
      saveFile: (name, mime, content) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([content], { type: mime }));
        a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => window.onSaved && window.onSaved(true), 50);
      },
      importFile: () => {}
    };
  })();

  const parseLines = s => String(s || '').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
  let settings, attempts, sims, legacy;

  function loadSettings() {
    let s = {};
    try { s = JSON.parse(A.settings() || '{}'); } catch (e) {}
    settings = Object.assign({}, DEFAULTS, s);
    return settings;
  }
  function load() {
    loadSettings();
    attempts = parseLines(A.attempts()).filter(a => BYN.has(a.n)).sort((a, b) => a.t - b.t);
    sims = parseLines(A.sims()).sort((a, b) => a.t - b.t);
    try { legacy = JSON.parse(A.legacy() || '{}'); } catch (e) { legacy = {}; }
    invalidate();
  }

  /* ---------- estado por pregunta (repaso espaciado tipo Leitner) ---------- */
  let cache = null;
  function invalidate() { cache = null; }
  function state() {
    if (cache) return cache;
    const q = new Map();   // n -> {box, last, due, n_att, n_ok}
    const g = new Map();   // grupo -> último intento
    QS.forEach(x => q.set(x.n, { box: 0, last: 0, due: 0, att: 0, ok: 0, seen: false, legacy: false }));
    // historial anterior a la telemetría: solo marca "vista"
    Object.keys(legacy || {}).forEach(n => {
      const s = q.get(n), v = legacy[n]; if (!s || !v) return;
      s.seen = true; s.legacy = true; s.last = v[2] || 0;
      s.box = (v[0] || 0) > (v[1] || 0) ? 2 : 1;
      s.due = s.last + INTERVALS[s.box] * DAY;
      const k = group(BYN.get(n)); g.set(k, Math.max(g.get(k) || 0, s.last));
    });
    attempts.forEach(a => {
      const s = q.get(a.n); if (!s) return;
      s.seen = true; s.att++; if (a.ok) s.ok++;
      if (a.ok && !a.g) { s.box = Math.min(5, Math.max(1, s.box) + 1); s.due = a.t + INTERVALS[s.box] * DAY; }
      else if (a.ok) { s.box = Math.max(1, s.box); s.due = a.t + DAY; }
      else { s.box = 1; s.due = a.t + 60 * MIN; }
      s.last = a.t;
      const k = group(BYN.get(a.n)); g.set(k, Math.max(g.get(k) || 0, a.t));
    });
    cache = { q, g };
    return cache;
  }
  const groupSeen = (x, st) => QS.some(y => group(y) === group(x) && st.q.get(y.n).seen);

  /* ---------- selección de la siguiente pregunta ---------- */
  function weighted(items) {
    const total = items.reduce((a, x) => a + x[1], 0);
    let r = Math.random() * total;
    for (const [v, w] of items) { r -= w; if (r <= 0) return v; }
    return items.length ? items[items.length - 1][0] : null;
  }
  /** Devuelve {q, kind}: kind = "nueva" | "repaso" | "refuerzo". */
  function pick(opts) {
    opts = opts || {};
    const st = state(), now = opts.now || Date.now();
    const gap = settings.minGapMin * MIN;
    let pool = QS.filter(x => (!opts.cat || x.c === opts.cat) && (!opts.exclude || !opts.exclude.has(x.n)));
    const eligible = pool.filter(x => now - (st.g.get(group(x)) || 0) >= gap);
    const base = eligible.length ? eligible : pool;
    const fresh = base.filter(x => !groupSeen(x, st));
    const due = base.filter(x => st.q.get(x.n).seen && st.q.get(x.n).due <= now);
    const diag = opts.diag || diagnose({ now });
    const wantNew = fresh.length && (!due.length || Math.random() * 100 < settings.newRatio);
    if (wantNew) {
      // primero el subtema (por peso en el examen y lo que falta cubrir), luego una pregunta al azar
      const subs = SUBS.filter(c => fresh.some(x => x.c === c));
      const c = weighted(subs.map(c => [c, SUBW[c] * (1 - diag.subs[c].coverage) + 0.05]));
      const cands = fresh.filter(x => x.c === c);
      return { q: cands[Math.floor(Math.random() * cands.length)], kind: 'nueva' };
    }
    if (due.length) {
      const q = weighted(due.map(x => {
        const s = st.q.get(x.n);
        const overdue = Math.max(0, now - s.due) / DAY;
        return [x, (1 + overdue) * (1.5 - diag.subs[x.c].mastery) * (s.box <= 1 ? 2 : 1)];
      }));
      return { q, kind: 'repaso' };
    }
    // ni nuevas ni repasos vencidos: refuerzo de temas débiles con preguntas no vistas hoy
    const rest = base.filter(x => now - st.q.get(x.n).last >= DAY);
    const from = rest.length ? rest : base;
    const q = weighted(from.map(x => [x, (1.1 - diag.subs[x.c].mastery) * (6 - Math.max(1, st.q.get(x.n).box))]));
    return { q: q || base[0], kind: 'refuerzo' };
  }

  /* ---------- registro de un intento ---------- */
  function record(o) {
    const st = state();
    const q = BYN.get(o.n);
    const s = st.q.get(o.n);
    const lastG = st.g.get(group(q)) || 0;
    const ms = Math.max(0, Math.round(o.ms || 0));
    const a = {
      t: o.t || Date.now(), n: o.n, c: q.c, ord: o.ord || '', ch: String(o.ch || '').split('').sort().join(''),
      ok: o.ok ? 1 : 0, ms, f: groupSeen(q, st) ? 0 : 1, gap: lastG ? (o.t || Date.now()) - lastG : null,
      g: ms > 0 && ms < settings.guessSec * 1000 ? 1 : 0, m: o.m || 'prac'
    };
    if (o.app) a.app = o.app;
    if (o.sid) a.sid = o.sid;
    if (s.legacy && a.f) a.f = 0;
    A.appendAttempt(JSON.stringify(a));
    attempts.push(a); invalidate();
    return a;
  }

  /* ---------- diagnóstico ---------- */
  const pct = (a, b) => b ? a / b : null;
  function diagnose(opts) {
    const now = (opts && opts.now) || Date.now();
    const st = state();
    const S = settings;
    const subs = {};
    SUBS.forEach(c => {
      const qs = QS.filter(x => x.c === c);
      const seen = qs.filter(x => st.q.get(x.n).seen).length;
      subs[c] = { c, name: D.sub[c], sec: c.split('.')[0], weight: SUBW[c], total: qs.length, seen,
        coverage: qs.length ? seen / qs.length : 0,
        first: [0, 0], ret: [0, 0], rep: [0, 0], all: [0, 0], guesses: 0, ms: [], due: 0 };
      subs[c].due = qs.filter(x => st.q.get(x.n).seen && st.q.get(x.n).due <= now).length;
    });
    attempts.forEach(a => {
      const d = subs[a.c]; if (!d) return;
      if (a.g) { d.guesses++; return; }
      d.all[1]++; if (a.ok) d.all[0]++;
      d.ms.push(a.ms);
      const bucket = a.f ? d.first : (a.gap != null && a.gap >= S.retDays * DAY ? d.ret : d.rep);
      bucket[1]++; if (a.ok) bucket[0]++;
    });
    SUBS.forEach(c => {
      const d = subs[c];
      d.firstAcc = pct(d.first[0], d.first[1]);
      d.retAcc = pct(d.ret[0], d.ret[1]);
      d.repAcc = pct(d.rep[0], d.rep[1]);
      d.errRate = d.all[1] ? 1 - d.all[0] / d.all[1] : null;
      const conf = Math.min(1, d.first[1] / S.masterMin);
      const base = d.firstAcc == null ? 0 : (d.retAcc == null ? d.firstAcc : 0.6 * d.firstAcc + 0.4 * d.retAcc);
      d.mastery = base * conf;
      d.medianSec = d.ms.length ? d.ms.slice().sort((a, b) => a - b)[Math.floor(d.ms.length / 2)] / 1000 : null;
      delete d.ms;
      const missing = [];
      if (d.seen === 0) d.status = 'nunca';
      else if (d.first[1] < S.insufficient) d.status = 'insuficiente';
      else if (d.firstAcc * 100 < S.weak) d.status = 'debil';
      else {
        if (d.firstAcc * 100 < S.master) missing.push(`subir el primer intento a ${S.master}%`);
        if (d.first[1] < S.masterMin) missing.push(`ver al menos ${S.masterMin} preguntas distintas`);
        if (d.ret[1] < S.retMin) missing.push(`${S.retMin - d.ret[1]} repaso(s) espaciado(s) más`);
        else if (d.retAcc * 100 < S.retAcc) missing.push(`retención ≥${S.retAcc}%`);
        d.status = missing.length ? 'progreso' : 'dominado';
      }
      d.missing = missing;
      d.priority = d.weight * (1 - d.mastery);
    });
    const secs = {};
    SECS.forEach(s => {
      const ss = SUBS.filter(c => c.startsWith(s + '.')).map(c => subs[c]);
      const total = ss.reduce((a, d) => a + d.total, 0), seen = ss.reduce((a, d) => a + d.seen, 0);
      const f = ss.reduce((a, d) => [a[0] + d.first[0], a[1] + d.first[1]], [0, 0]);
      secs[s] = { s, name: D.sec[s], weight: SECW[s], total, seen, coverage: total ? seen / total : 0,
        firstAcc: pct(f[0], f[1]), mastery: ss.reduce((a, d) => a + d.mastery * d.weight, 0) / ss.reduce((a, d) => a + d.weight, 0) };
    });
    const totals = (function () {
      const ok = attempts.filter(a => !a.g);
      const f = ok.filter(a => a.f), r = ok.filter(a => !a.f && a.gap != null && a.gap >= S.retDays * DAY), p = ok.filter(a => !a.f && !(a.gap != null && a.gap >= S.retDays * DAY));
      const acc = xs => xs.length ? xs.filter(a => a.ok).length / xs.length : null;
      const seen = QS.filter(x => st.q.get(x.n).seen).length;
      const due = QS.filter(x => st.q.get(x.n).seen && st.q.get(x.n).due <= now).length;
      const days = new Set(attempts.map(a => new Date(a.t).toDateString()));
      let streak = 0; for (let d = new Date(now); days.has(d.toDateString()); d = new Date(d.getTime() - DAY)) streak++;
      return { attempts: attempts.length, guesses: attempts.filter(a => a.g).length, seen, total: QS.length,
        coverage: seen / QS.length, firstAcc: acc(f), firstN: f.length, retAcc: acc(r), retN: r.length, repAcc: acc(p), repN: p.length,
        due, streak, last7: attempts.filter(a => now - a.t < 7 * DAY).length };
    })();
    return { subs, secs, totals, confusions: confusions(), concepts: conceptStats(), trend: trend(now), sims: sims.slice(),
      reinforce: reinforce(subs), priorities: priorities(subs) };
  }

  /* Refuerzo: temas ya estudiados que fallan o no se retienen (débil primero, luego por peso). */
  function reinforce(subs) {
    const S = settings;
    const rank = { debil: 0, progreso: 1, insuficiente: 2 };
    return Object.values(subs)
      .filter(d => d.status === 'debil' || (d.status === 'progreso') || (d.status === 'insuficiente' && d.errRate != null && d.errRate >= 0.4))
      .sort((a, b) => (rank[a.status] - rank[b.status]) || (b.priority - a.priority))
      .slice(0, 5).map(d => ({ c: d.c, name: d.name, status: d.status, weight: d.weight, why: whyOf(d, S) }));
  }
  /* Prioridades: todo lo no dominado, ordenado por peso en el examen × lo que falta dominar. */
  function priorities(subs) {
    const S = settings;
    return Object.values(subs).filter(d => d.status !== 'dominado')
      .sort((a, b) => b.priority - a.priority)
      .map(d => ({ c: d.c, name: d.name, status: d.status, weight: d.weight, priority: d.priority, why: whyOf(d, S) }));
  }
  function whyOf(d, S) {
    if (d.status === 'debil') return `${Math.round(d.firstAcc * 100)}% en primer intento (menos de ${S.weak}%)`;
    if (d.status === 'nunca') return 'Nunca lo has estudiado';
    if (d.status === 'insuficiente') return `Solo ${d.first[1]} pregunta(s) distinta(s) respondida(s)` + (d.errRate != null && d.errRate >= 0.4 ? `, con ${Math.round(d.errRate * 100)}% de errores` : '');
    return 'Falta: ' + d.missing.join(', ');
  }

  /* Pares de conceptos confundidos: elegiste X cuando la respuesta era Y. */
  function confusions() {
    const pairs = new Map();
    attempts.forEach(a => {
      if (a.ok || a.g) return;
      const q = BYN.get(a.n); if (!q || !q.t) return;
      const correct = new Set(q.a.split('').flatMap(L => q.t[L] || []));
      a.ch.split('').filter(L => !q.a.includes(L)).forEach(L => {
        const chosen = (q.t[L] || []).filter(x => !correct.has(x));
        const right = [...correct].filter(x => !(q.t[L] || []).includes(x));
        if (!chosen.length && !right.length) return;
        const key = (chosen.join(' + ') || 'otra opción') + ' ⟶ ' + (right.join(' + ') || 'otra opción');
        const p = pairs.get(key) || { chose: chosen.join(' + ') || 'otra opción', was: right.join(' + ') || 'otra opción', count: 0, qs: new Set() };
        p.count++; p.qs.add(q.n); pairs.set(key, p);
      });
    });
    return [...pairs.values()].map(p => ({ chose: p.chose, was: p.was, count: p.count, qs: [...p.qs] }))
      .sort((a, b) => b.count - a.count);
  }

  /* Tasa de error cuando la respuesta correcta implica un concepto. */
  function conceptStats() {
    const m = new Map();
    attempts.forEach(a => {
      if (a.g) return;
      const q = BYN.get(a.n); if (!q || !q.t) return;
      new Set(q.a.split('').flatMap(L => q.t[L] || [])).forEach(k => {
        const v = m.get(k) || [0, 0]; v[1]++; if (!a.ok) v[0]++; m.set(k, v);
      });
    });
    return [...m.entries()].map(([k, v]) => ({ concept: k, errors: v[0], n: v[1], errRate: v[0] / v[1] }))
      .sort((a, b) => (b.errRate - a.errRate) || (b.n - a.n));
  }

  function trend(now) {
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d0 = new Date(now - i * DAY); d0.setHours(0, 0, 0, 0);
      const xs = attempts.filter(a => a.t >= d0.getTime() && a.t < d0.getTime() + DAY);
      days.push({ day: d0.getTime(), n: xs.length, ok: xs.filter(a => a.ok).length });
    }
    const weeks = [];
    for (let i = 7; i >= 0; i--) {
      const end = now - i * 7 * DAY, start = end - 7 * DAY;
      const xs = attempts.filter(a => a.f && !a.g && a.t >= start && a.t < end);
      weeks.push({ end, n: xs.length, acc: xs.length ? xs.filter(a => a.ok).length / xs.length : null });
    }
    return { days, weeks };
  }

  /* ---------- simulacros ---------- */
  /** Muestra estratificada por el peso de cada sección; evita lo visto en las últimas 24 h y duplicadas. */
  function simPick(n, now) {
    now = now || Date.now();
    const st = state();
    const sumW = SECS.reduce((a, s) => a + SECW[s], 0);
    const quota = {}; let assigned = 0;
    SECS.forEach(s => { quota[s] = Math.floor(n * SECW[s] / sumW); assigned += quota[s]; });
    SECS.slice().sort((a, b) => (n * SECW[b] / sumW % 1) - (n * SECW[a] / sumW % 1)).forEach(s => { if (assigned < n) { quota[s]++; assigned++; } });
    const chosen = [], groups = new Set();
    const shuffle = xs => xs.map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    SECS.forEach(s => {
      const inSec = QS.filter(x => x.c.startsWith(s + '.'));
      const fresh = shuffle(inSec.filter(x => now - (st.g.get(group(x)) || 0) >= DAY));
      const rest = shuffle(inSec.filter(x => !fresh.includes(x)));
      for (const x of fresh.concat(rest)) {
        if (chosen.filter(y => y.c.startsWith(s + '.')).length >= quota[s]) break;
        if (groups.has(group(x))) continue;
        groups.add(group(x)); chosen.push(x);
      }
    });
    return shuffle(chosen);
  }
  function saveSim(r) { A.appendSim(JSON.stringify(r)); sims.push(r); }

  /* ---------- opciones mezcladas ---------- */
  function shuffleOptions(q) {
    const letters = q.o.map(o => o[0]);
    for (let i = letters.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [letters[i], letters[j]] = [letters[j], letters[i]]; }
    return letters; // letters[i] = letra original que se muestra en la posición i
  }
  const DISPLAY = 'ABCDEF';

  /* ---------- exportar / importar ---------- */
  function csvEscape(v) { v = v == null ? '' : String(v); return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function attemptsCSV() {
    const head = ['fecha', 'pregunta', 'categoria', 'tema', 'modo', 'app', 'simulacro', 'orden_mostrado', 'elegida', 'correcta', 'acierto', 'segundos', 'primer_intento', 'dias_desde_anterior', 'posible_adivinanza'];
    const rows = attempts.map(a => {
      const q = BYN.get(a.n);
      return [new Date(a.t).toISOString(), a.n, a.c, D.sub[a.c], a.m, a.app || '', a.sid || '', a.ord, a.ch, q.a, a.ok, (a.ms / 1000).toFixed(1), a.f,
        a.gap == null ? '' : (a.gap / DAY).toFixed(2), a.g];
    });
    return '\ufeff' + [head].concat(rows).map(r => r.map(csvEscape).join(',')).join('\n');
  }
  function diagnosisCSV() {
    const d = diagnose();
    const f = x => x == null ? '' : (x * 100).toFixed(0);
    const head = ['categoria', 'tema', 'peso_examen', 'estado', 'preguntas', 'vistas', 'cobertura_%', 'primer_intento_%', 'n_primer', 'retencion_%', 'n_retencion', 'repeticion_%', 'n_repeticion', 'tasa_error_%', 'adivinanzas', 'dominio_%', 'prioridad', 'repasos_pendientes'];
    const rows = SUBS.map(c => { const s = d.subs[c]; return [c, s.name, s.weight.toFixed(2), s.status, s.total, s.seen, f(s.coverage), f(s.firstAcc), s.first[1], f(s.retAcc), s.ret[1], f(s.repAcc), s.rep[1], f(s.errRate), s.guesses, f(s.mastery), s.priority.toFixed(2), s.due]; });
    return '\ufeff' + [head].concat(rows).map(r => r.map(csvEscape).join(',')).join('\n');
  }
  function backup() {
    return JSON.stringify({ app: 'ExamForge', version: 1, exported: new Date().toISOString(), settings: JSON.parse(A.settings() || '{}'), attempts, sims });
  }
  function restore(text) {
    const b = JSON.parse(text);
    if (!b || b.app !== 'ExamForge' || !Array.isArray(b.attempts)) throw new Error('El archivo no es un respaldo de ExamForge');
    A.restore(b.attempts.map(a => JSON.stringify(a)).join('\n') + (b.attempts.length ? '\n' : ''),
      (b.sims || []).map(s => JSON.stringify(s)).join('\n') + ((b.sims || []).length ? '\n' : ''),
      JSON.stringify(b.settings || {}));
    load();
    return { attempts: attempts.length, sims: sims.length };
  }

  /* ---------- glosario y marcado ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const GL = D.gl.slice().sort((a, b) => b[0].length - a[0].length);
  const glMap = new Map(GL.map(([t, e]) => [t.toLowerCase(), e]));
  const glRe = new RegExp('\\b(' + GL.map(g => g[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ -]')).join('|') + ')(s|es|d|ed|ing)?\\b', 'gi');
  function gloss(t) {
    return esc(t).replace(glRe, (m, b) => {
      const k = b.toLowerCase().replace(/-/g, ' '); const key = glMap.has(k) ? k : b.toLowerCase();
      return glMap.has(key) ? `<span class="w" data-k="${esc(key)}">${m}</span>` : m;
    });
  }
  function markup(text) {
    return String(text).split(/(\u27e6[^\u27e7]*\u27e7)/).map(p => p.startsWith('\u27e6') ? `<span class="now">(${esc(p.slice(1, -1))})</span>` : gloss(p)).join('');
  }
  function installGlossaryPopup() {
    let pop = document.getElementById('pop');
    if (!pop) { pop = document.createElement('div'); pop.id = 'pop'; pop.hidden = true; document.body.appendChild(pop); }
    document.addEventListener('click', e => {
      const w = e.target.closest('.w');
      if (w && !e.target.closest('.opt')) {
        pop.innerHTML = `<div class="t">${esc(w.dataset.k)}</div>${esc(glMap.get(w.dataset.k))}`;
        pop.hidden = false;
        const r = w.getBoundingClientRect();
        const top = r.bottom + 8 + pop.offsetHeight > innerHeight ? r.top - pop.offsetHeight - 8 : r.bottom + 8;
        pop.style.top = top + 'px';
        pop.style.left = Math.max(16, Math.min(r.left, innerWidth - pop.offsetWidth - 16)) + 'px';
        return;
      }
      pop.hidden = true;
    });
    addEventListener('scroll', () => { pop.hidden = true; }, { passive: true });
  }

  /* ---------- componente de pregunta (bloqueo y práctica) ---------- */
  /**
   * Muestra una pregunta con opciones mezcladas, registra el intento y explica.
   * opts: {mode, app, kind, onNext(ok), nextLabel(ok), waitSec}
   */
  function questionCard(box, q, opts) {
    const order = shuffleOptions(q);
    const need = q.a.length;
    const disp = L => DISPLAY[order.indexOf(L)];
    let picked = new Set(), done = false;
    const t0 = Date.now();
    const kindPill = opts.kind ? `<span class="pill k-${opts.kind}">${{ nueva: 'Nueva', repaso: 'Repaso', refuerzo: 'Refuerzo' }[opts.kind]}</span>` : '';
    box.innerHTML = `
      <div class="meta"><span class="pill">#${esc(q.n)}</span><span class="pill">${esc(q.c + ' ' + (D.sub[q.c] || ''))}</span>${kindPill}
        ${need > 1 ? `<span class="pill">Elige ${need}</span>` : ''}${q.ia ? '<span class="pill ia">Generada con IA</span>' : ''}</div>
      <p class="q">${markup(q.q)}</p>
      <div class="opts">${order.map((L, i) => `<button class="opt" data-l="${L}" aria-pressed="false"><span class="L">${DISPLAY[i]}</span><span>${markup(q.o[q.o.findIndex(o => o[0] === L)].replace(/^[A-F]\.\s*/, ''))}</span></button>`).join('')}</div>
      <button class="btn" data-go disabled>Responder</button>
      <div data-res></div>`;
    const go = box.querySelector('[data-go]');
    box.querySelectorAll('.opt').forEach(b => b.onclick = () => {
      if (done) return;
      const L = b.dataset.l;
      if (need > 1) { picked.has(L) ? picked.delete(L) : (picked.size < need && picked.add(L)); } else picked = new Set([L]);
      box.querySelectorAll('.opt').forEach(x => x.setAttribute('aria-pressed', picked.has(x.dataset.l)));
      go.disabled = picked.size !== need;
    });
    go.onclick = () => {
      done = true;
      const ok = [...picked].sort().join('') === q.a.split('').sort().join('');
      const a = record({ n: q.n, ord: order.join(''), ch: [...picked].join(''), ok, ms: Date.now() - t0, m: opts.mode, app: opts.app });
      box.querySelectorAll('.opt').forEach(b => {
        const L = b.dataset.l;
        if (q.a.includes(L)) b.classList.add('right'); else if (picked.has(L)) b.classList.add('wrong');
      });
      go.hidden = true;
      const res = box.querySelector('[data-res]');
      const answer = q.a.split('').map(disp).sort().join(' y ');
      const guess = a.g ? `<p class="hint">Respondiste en ${(a.ms / 1000).toFixed(1)} s: se marca como posible adivinanza y no suma al dominio.</p>` : '';
      if (ok) {
        res.innerHTML = `<div class="verdict ok">✓ Correcto</div>${guess}<button class="btn" data-next>${esc(opts.nextLabel(true))}</button>${opts.afterOk || ''}${explain(q, order, false)}`;
        res.querySelector('[data-next]').onclick = () => opts.onNext(true);
      } else {
        res.innerHTML = `<div class="verdict bad">✗ Incorrecto. La respuesta es ${esc(answer)}.</div>${guess}<button class="btn" data-next disabled></button>${explain(q, order, true)}`;
        const btn = res.querySelector('[data-next]');
        let s = opts.waitSec || 0;
        const tick = () => {
          if (s > 0) { btn.textContent = `${opts.nextLabel(false)} en ${s}…`; s--; setTimeout(tick, 1000); }
          else { btn.textContent = opts.nextLabel(false); btn.disabled = false; }
        };
        tick(); btn.onclick = () => opts.onNext(false);
      }
    };
  }

  /** Explicación con letras mostradas y, entre paréntesis, la letra original del examen. */
  function explain(q, order, full) {
    order = order || q.o.map(o => o[0]);
    const disp = L => DISPLAY[order.indexOf(L)];
    const items = order.map(L => {
      const v = (q.ox || {})[L] || ['', ''], c = q.a.includes(L);
      return `<li class="${c ? 'c' : 'x'}"><b>${disp(L)} ${c ? '✓' : '✗'}</b><span>${v[0] && !c ? `<i class="et">${esc(v[0])}</i> ` : ''}${esc(v[1] || '')}</span></li>`;
    }).join('');
    const map = order.some((L, i) => L !== DISPLAY[i]) ? `<p class="hint">Las opciones se mezclan en cada intento. Letras originales del examen: ${order.map((L, i) => `${DISPLAY[i]}=${L}`).join(' · ')} (la explicación puede citar las originales).</p>` : '';
    let h = `<h4>Por qué</h4><div class="ex">${esc(q.p)}</div>`;
    (q.nt || []).forEach(t => { h += `<div class="note">${esc(t)}</div>`; });
    h += full ? `<h4>Opción por opción</h4><ul class="ox">${items}</ul>` : `<details><summary>Opción por opción</summary><ul class="ox">${items}</ul></details>`;
    if (q.d) h += `<details><summary>Detalle técnico</summary><div class="ex" style="margin-top:6px">${esc(q.d)}</div></details>`;
    if (q.g) h += `<div class="gold"><b>Regla de oro:</b> ${esc(q.g)}</div>`;
    return h + map;
  }

  window.Core = {
    D, QS, BYN, SUBS, SECS, SECW, SUBW, DEFAULTS, A, DAY, DISPLAY,
    get settings() { return settings; }, get attempts() { return attempts; }, get sims() { return sims; },
    load, loadSettings, state, pick, record, diagnose, simPick, saveSim, shuffleOptions,
    attemptsCSV, diagnosisCSV, backup, restore, esc, markup, installGlossaryPopup, questionCard, explain, group
  };
  load();
})();
