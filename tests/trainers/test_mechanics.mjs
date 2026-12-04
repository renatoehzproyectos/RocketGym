// Calibración de MechanicsCore contra el .wasm real: guiones ideales deben puntuar alto y los errores típicos, bajo.
import assert from 'node:assert/strict';
import { makeWorld, runScript, Core } from './harness.mjs';
const w = await makeWorld();
let n = 0;
const ok = (c, msg) => { assert.ok(c, msg); n++; };
const line = (name, r) => console.log(`  ${name.padEnd(34)} ${String(r.score).padStart(3)} ${r.grade.padEnd(7)} ${r.checks.map((c) => c.id + ':' + c.pts).join(' ')}`);

// ---------------- Fast aerial
const FA = (o = {}) => (t) => {
  const g = o.gap ?? 0.26, pit = o.pitchAfter ?? 0.25;
  const second = o.noSecond ? false : (t >= g && t < g + 0.06);
  const pitchSecond = o.flip ? 1 : 0;
  let p = t < g - 0.04 ? 1 : (t < g + 0.02 ? 0 : (t < g + 0.02 + pit ? 1 : 0));
  if (o.flip && t >= g && t < g + 0.06) p = pitchSecond;
  if (o.noSecond) p = t < 0.22 ? 1 : (t < 0.22 + pit ? 1 : 0);
  if (o.littlePitch) p = t < 0.1 ? 1 : 0;
  return { j: t < 0.2 || second, b: o.noBoost ? false : (o.lateBoost ? t > 0.5 : true), p, th: 1 };
};
console.log('Fast aerial');
const fa = {
  ideal: runScript(w, 'fastaerial', 'left', FA()),
  ideal2: runScript(w, 'fastaerial', 'left', FA({ gap: 0.21 })),
  noSecond: runScript(w, 'fastaerial', 'left', FA({ noSecond: true, pitchAfter: 0.6 })),
  flip: runScript(w, 'fastaerial', 'left', FA({ flip: true })),
  late: runScript(w, 'fastaerial', 'left', FA({ gap: 0.5 })),
  noBoost: runScript(w, 'fastaerial', 'left', FA({ noBoost: true })),
  lateBoost: runScript(w, 'fastaerial', 'left', FA({ lateBoost: true })),
  littlePitch: runScript(w, 'fastaerial', 'left', FA({ littlePitch: true })),
  never: runScript(w, 'fastaerial', 'left', () => ({ th: 1 }), 9),
};
for (const [k, r] of Object.entries(fa)) line(k, r);
ok(fa.ideal.score >= 88 && fa.ideal2.score >= 88, 'fast aerial ideal debe ser PERFECT');
for (const k of ['noSecond', 'flip', 'late', 'noBoost', 'littlePitch']) ok(fa[k].score < fa.ideal.score - 15, 'fast aerial ' + k + ' debe puntuar claramente menos');
ok(fa.noBoost.grade === 'miss' || fa.noBoost.grade === 'good', 'sin boost no puede ser great');
ok(fa.never.grade === 'miss' && fa.never.reason === 'nojump', 'sin saltar = miss');

// ---------------- Half flip
const HF = (o = {}) => (t) => {
  const j2 = o.j2 ?? 0.15, cancel = o.cancel ?? 0.1, rollT = o.rollT ?? 0.4, dir = o.dir ?? 1;
  const af = t >= j2, ce = j2 + cancel;
  if (o.noSecond) return { th: 1, st: 1, j: t < 0.1 };
  return { th: 1, b: false, j: t < 0.1 || (af && t < j2 + 0.08), p: !af ? 0 : (o.noCancel ? 1 : (t < ce ? 1 : -1)), r: (!o.noRoll && af && t >= ce && t < ce + rollT) ? dir : 0 };
};
console.log('Half flip');
const hf = {
  ideal: runScript(w, 'halfflip', 'left', HF()),
  idealR: runScript(w, 'halfflip', 'left', HF({ dir: -1 })),
  noCancel: runScript(w, 'halfflip', 'left', HF({ noCancel: true })),
  noRoll: runScript(w, 'halfflip', 'left', HF({ noRoll: true })),
  shortRoll: runScript(w, 'halfflip', 'left', HF({ rollT: 0.1 })),
  noSecond: runScript(w, 'halfflip', 'left', HF({ noSecond: true })),
};
for (const [k, r] of Object.entries(hf)) line(k, r);
ok(hf.ideal.score >= 88 && hf.idealR.score >= 88, 'half flip ideal PERFECT (ambos lados de roll)');
ok(hf.noCancel.score < 70 && hf.noRoll.score < 70 && hf.shortRoll.score < 85 && hf.noSecond.score < 40, 'errores de half flip puntúan menos');

// ---------------- Speed flip (cada lado)
const SF = (o = {}) => (t) => {
  const pre = o.pre ?? 0.2, j2 = o.j2 ?? 0.12, cancelAt = o.cancelAt ?? 0.08, cancelT = o.cancelT ?? 0.35;
  const ts = pre + j2, tc = ts + cancelAt;
  if (o.noFlip) return { th: 1, b: true, j: t >= pre && t < pre + 0.1 };
  const jumpOn = (t >= pre && t < pre + 0.1) || (t >= ts && t < ts + 0.05);
  let st = t < pre ? -1 : 0, p = 0, y = 0, r = 0;
  if (t >= ts && t < tc) { p = -1; y = 1; st = 1; } else if (!o.noCancel && t >= tc && t < tc + cancelT) { p = 1; r = 1; }
  return { th: 1, b: true, j: jumpOn, p, y, r, st };
};
console.log('Speed flip');
const sf = {
  idealL: runScript(w, 'speedflip', 'left', SF()),
  idealR: runScript(w, 'speedflip', 'right', SF()),
  noCancel: runScript(w, 'speedflip', 'left', SF({ noCancel: true })),
  noFlip: runScript(w, 'speedflip', 'left', SF({ noFlip: true })),
};
for (const [k, r] of Object.entries(sf)) line(k, r);
ok(sf.idealL.score >= 88 && sf.idealR.score >= 88, 'speed flip ideal PERFECT en ambos lados');
ok(sf.noCancel.score < 70, 'sin cancelar el flip puntúa menos');
ok(sf.noFlip.grade === 'miss', 'sin flip no es speed flip (miss)');
ok(hf.noSecond.grade === 'miss', 'sin flip no es half flip (miss)');

// ---------------- API
ok(Core.analyze('fastaerial', [], Core.buildScenario('fastaerial', 'left')).grade === 'miss', 'analyze vacío = miss');
ok(Core.buildScenario('speedflip', 'right').car.x > 0 && Core.buildScenario('speedflip', 'left').car.x < 0, 'espejo del saque');
console.log(`mechanics ok: ${n} comprobaciones`);
