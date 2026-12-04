// Diagnóstico continuo sin asignar memoria por frame: buffer circular de números planos (Float64Array).
// El texto (que sí crea strings) solo se arma al pulsar "Copiar log de hipos".

export function createDebugLog() {
  // ---------- diagnóstico continuo, sin asignar memoria por frame ----------
  // Buffer circular de números planos (Float64Array): frame, tiempo, dt, step, ticks, acc.
  // El texto (que sí implica crear strings) solo se arma UNA vez, al tocar "Copiar".
  const LOG_CAPACITY = 600; // ~30s a 60fps
  const FIELDS = 14; // frame, t, dt, step, ticks, acc, speed, rawX,Y,Z, renderX,Y,Z, flipped
  const logBuf = new Float64Array(LOG_CAPACITY * FIELDS);
  let logCount = 0;
  const startTime = performance.now();

  const copyBtn = document.getElementById('copyLogBtn');
  copyBtn.addEventListener('click', () => {
    const n = Math.min(logCount, LOG_CAPACITY);
    const startIdx = logCount > LOG_CAPACITY ? logCount % LOG_CAPACITY : 0;
    const lines = new Array(n + 1);
    lines[0] = 'frame\ttiempo(s)\tdt(ms)\tstep(ms)\tticks\tacc_restante(ms)\tspeed(uu/s)\t' +
      'rawX\trawY\trawZ\trenderX\trenderY\trenderZ\tflip';
    for (let i = 0; i < n; i++) {
      const idx = ((startIdx + i) % LOG_CAPACITY) * FIELDS;
      lines[i + 1] =
        `${logBuf[idx]}\t${logBuf[idx + 1].toFixed(2)}\t${logBuf[idx + 2].toFixed(1)}\t` +
        `${logBuf[idx + 3].toFixed(2)}\t${logBuf[idx + 4]}\t${logBuf[idx + 5].toFixed(1)}\t` +
        `${logBuf[idx + 6].toFixed(1)}\t${logBuf[idx + 7].toFixed(2)}\t${logBuf[idx + 8].toFixed(2)}\t${logBuf[idx + 9].toFixed(2)}\t` +
        `${logBuf[idx + 10].toFixed(2)}\t${logBuf[idx + 11].toFixed(2)}\t${logBuf[idx + 12].toFixed(2)}\t${logBuf[idx + 13]}`;
    }
    const text = lines.join('\n');
    const done = () => { copyBtn.textContent = `Copiado (${n} líneas) ✓`; };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  });
  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus(); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    done();
  }

  /** Una fila por frame: raw = posición cruda del último tick de física, render = la ya interpolada. */
  function push(now, dtMs, stepMs, ticks, acc, speed, rawPos, renderPos, flipped) {
    const idx = (logCount % LOG_CAPACITY) * FIELDS;
    logBuf[idx] = logCount + 1;
    logBuf[idx + 1] = (now - startTime) / 1000;
    logBuf[idx + 2] = dtMs;
    logBuf[idx + 3] = stepMs;
    logBuf[idx + 4] = ticks;
    logBuf[idx + 5] = acc * 1000;
    logBuf[idx + 6] = speed;
    logBuf[idx + 7] = rawPos.x;
    logBuf[idx + 8] = rawPos.y;
    logBuf[idx + 9] = rawPos.z;
    logBuf[idx + 10] = renderPos.x;
    logBuf[idx + 11] = renderPos.y;
    logBuf[idx + 12] = renderPos.z;
    logBuf[idx + 13] = flipped;
    logCount++;
  }

  return { push, get count() { return logCount; }, capacity: LOG_CAPACITY };
}
