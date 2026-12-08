// DEV-ONLY (temporal). Se abre con ?audiodev=1. Asigna qué sonido(s) suena(n) en cada efecto, ajusta volumen por efecto
// y exporta el resultado (JSON/TXT) para fijarlo como valor por defecto. Una vez fijados los defaults, se borran este archivo,
// su import en main.js y el bloque "DEV-ONLY" de audio.js.
(function () {
  'use strict';
  const A = window.RLAudio && window.RLAudio._dev;
  if (!A) { console.warn('[audio_dev] RLAudio._dev no disponible (¿?audio=0 o sin WebAudio?)'); return; }

  // Etiqueta y "cuándo suena" de cada efecto, por secciones.
  const SECTIONS = [
    ['Motor', [
      ['engine_idle', 'Motor · ralentí', 'Bucle: capa grave del motor (poca velocidad)'],
      ['engine_mid', 'Motor · medio', 'Bucle: capa media del motor'],
      ['engine_high', 'Motor · alto', 'Bucle: capa aguda (alta velocidad / boost)'],
      ['engine_rev', 'Acelerón del GO', 'Suena junto a "GO!" al arrancar el saque']]],
    ['Vehículo (continuos)', [
      ['wind_loop', 'Viento', 'Bucle: crece con la velocidad'],
      ['supersonic_loop', 'Zumbido supersónico', 'Bucle: solo en supersónico'],
      ['tire_roll', 'Rodadura', 'Bucle: ruedas en el suelo'],
      ['skid_loop', 'Derrape', 'Bucle: powerslide a partir de 350 uu/s'],
      ['skid_hard', 'Derrape fuerte', 'Bucle: powerslide a más de 1400 uu/s']]],
    ['Boost', [
      ['boost_loop', 'Boost · bucle', 'Bucle mientras mantienes boost'],
      ['boost_start', 'Boost · arranque', 'Al empezar a usar boost'],
      ['boost_end', 'Boost · cierre', 'Al soltar el boost'],
      ['super_start', 'Entrada a supersónico', 'Al cruzar a supersónico (sube el tono ×1.4)']]],
    ['Pads de boost', [
      ['pad_small', 'Pad pequeño', 'Recoges un pad pequeño'],
      ['pad_big', 'Pad grande', 'Recoges un pad grande'],
      ['pad_full', 'Pad con boost lleno', 'Recoges un pad estando al 100%'],
      ['pad_respawn', 'Pad grande reaparece', 'Aviso discreto si reaparece cerca de ti']]],
    ['Movimiento', [
      ['jump', 'Salto', 'Primer salto desde el suelo'],
      ['dodge', 'Flip / dodge', 'Segundo salto en el aire'],
      ['land_hard', 'Aterrizaje fuerte', 'Caída a más de 900 uu/s'],
      ['land_soft', 'Aterrizaje suave', 'Caída entre 350 y 900 uu/s']]],
    ['Pelota', [
      ['ball_soft', 'Toque suave', 'Toque de auto a la pelota, intensidad < 0.3'],
      ['ball_med', 'Toque medio', 'Intensidad 0.3 – 0.65'],
      ['ball_hard', 'Toque fuerte', 'Intensidad > 0.65'],
      ['ball_wall', 'Pelota en pared / techo', 'Rebote de pelota en pared o techo (y auto en pared flojo)'],
      ['ball_bounce', 'Pelota en el suelo', 'Rebote de la pelota contra el piso']]],
    ['Autos', [
      ['car_wall', 'Auto contra pared (fuerte)', 'Choque de auto con pared, intensidad > 0.4'],
      ['car_bump', 'Choque entre autos', 'Roce / golpe entre autos'],
      ['demolish', 'Demolición (atacante)', 'Demoler a otro auto'],
      ['demolished', 'Demolición (víctima)', 'SIN CONECTAR: hoy nada lo dispara']]],
    ['Gol', [
      ['goal_boom', 'Gol · explosión', 'Al marcar gol'],
      ['goal_horn', 'Gol · bocina', 'Al marcar gol (+0.05 s)'],
      ['goal_vo', 'Gol · voz', 'Al marcar gol (+0.7 s)'],
      ['goal_stinger', 'Gol · jingle', 'Al marcar gol (+0.3 s), bus música'],
      ['crowd_goal', 'Público · gol', 'Ovación tras gol y al terminar el partido']]],
    ['Público', [
      ['crowd_ooh', 'Público · ooh', 'Tiro fuerte o demolición'],
      ['crowd_low', 'Público · base', 'Bucle: ambiente constante'],
      ['crowd_mid', 'Público · tensión', 'Bucle: pelota cerca del arco'],
      ['crowd_high', 'Público · clímax', 'Bucle: pelota muy cerca del arco y tras gol']]],
    ['Partido', [
      ['cd_tick', 'Cuenta atrás · tick', 'Números 3, 2, 1 (sube el tono)'],
      ['cd_go', 'Cuenta atrás · GO', 'En "GO!"'],
      ['match_end', 'Fin del partido', 'Termina el partido'],
      ['overtime', 'Overtime', 'Empieza la prórroga']]],
    ['Interfaz', [
      ['ui_hover', 'UI · hover', 'Pasar el ratón por un botón'],
      ['ui_click', 'UI · click', 'Click en botón secundario / pestaña'],
      ['ui_confirm', 'UI · confirmar', 'Click en botón principal'],
      ['ui_open', 'UI · abrir', 'Gimnasio: abrir pantalla'],
      ['ui_good', 'UI · bien', 'Gimnasio: resultado positivo'],
      ['ui_bad', 'UI · mal', 'Gimnasio: resultado negativo'],
      ['ui_rankup', 'UI · subir de rango', 'Gimnasio: subida de rango'],
      ['ui_progress', 'UI · progreso', 'Gimnasio: barra de progreso']]],
  ];
  // Eventos completos del juego (disparan la combinación real, con sus ganancias reales).
  const EVENTS = [
    ['Toque suave', () => window.RLAudio.hit(0.15, 'ball')], ['Toque medio', () => window.RLAudio.hit(0.5, 'ball')],
    ['Toque fuerte', () => window.RLAudio.hit(1, 'ball')], ['Pared (flojo)', () => window.RLAudio.hit(0.3, 'wall')],
    ['Pared (fuerte)', () => window.RLAudio.hit(0.9, 'wall')], ['Choque autos', () => window.RLAudio.bump(0.7)],
    ['Demolición', () => window.RLAudio.demolish()], ['Pad pequeño', () => window.RLAudio.pad(false, 0)],
    ['Pad grande', () => window.RLAudio.pad(true, 0)], ['Gol', () => window.RLAudio.goal()],
    ['Cuenta 3', () => window.RLAudio.countdown(3)], ['GO', () => window.RLAudio.countdown(0)],
    ['Overtime', () => window.RLAudio.overtime()], ['Fin partido', () => window.RLAudio.matchEnd()],
  ];

  const h = (tag, props, kids) => {
    const e = document.createElement(tag);
    Object.keys(props || {}).forEach((k) => { if (k === 'text') e.textContent = props[k]; else if (k === 'class') e.className = props[k]; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), props[k]); else e.setAttribute(k, props[k]); });
    (kids || []).forEach((c) => { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  };
  const css = document.createElement('style');
  css.textContent = [
    '#sfxdev-btn{position:fixed;left:10px;bottom:10px;z-index:99998;background:#e8590c;color:#fff;border:0;border-radius:6px;padding:8px 12px;font:700 13px/1 system-ui,sans-serif;cursor:pointer;opacity:.92}',
    '#sfxdev{position:fixed;top:0;right:0;bottom:0;width:min(460px,100vw);z-index:99999;background:#10141b;color:#dbe4f0;font:13px/1.35 system-ui,sans-serif;display:none;flex-direction:column;border-left:1px solid #2b3647;box-shadow:-8px 0 24px #0008}',
    '#sfxdev.on{display:flex}#sfxdev *{box-sizing:border-box}',
    '#sfxdev .hd{padding:10px 12px;border-bottom:1px solid #2b3647;background:#161c26}#sfxdev .hd b{font-size:15px}',
    '#sfxdev .row{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
    '#sfxdev button{background:#243044;color:#dbe4f0;border:1px solid #38485f;border-radius:5px;padding:5px 9px;font:600 12px system-ui,sans-serif;cursor:pointer}',
    '#sfxdev button:hover{background:#2f405a}#sfxdev button.pri{background:#e8590c;border-color:#e8590c;color:#fff}',
    '#sfxdev .bd{flex:1;overflow:auto;padding:6px 10px 40px}',
    '#sfxdev h3{margin:16px 0 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#7fa3d6}',
    '#sfxdev .fx{background:#171e29;border:1px solid #28344a;border-radius:7px;padding:8px 9px;margin-bottom:7px}',
    '#sfxdev .fx.mod{border-color:#e8590c}#sfxdev .nm{font-weight:700}#sfxdev .nm i{font-style:normal;color:#e8590c;margin-left:6px}',
    '#sfxdev .ds{color:#8696ad;font-size:11.5px;margin:1px 0 6px}',
    '#sfxdev .ch{display:inline-flex;align-items:center;gap:4px;background:#0c1017;border:1px solid #33435c;border-radius:12px;padding:2px 4px 2px 8px;margin:0 4px 4px 0;font-size:12px}',
    '#sfxdev .ch button{padding:1px 6px;border-radius:9px}',
    '#sfxdev .vl{display:flex;align-items:center;gap:8px;margin-top:4px}#sfxdev .vl input{flex:1}#sfxdev .vl span{width:44px;text-align:right;color:#9fb2cc}',
    '#sfxdev .pk{position:absolute;inset:0;background:#10141bf2;display:none;flex-direction:column;padding:10px}#sfxdev .pk.on{display:flex}',
    '#sfxdev .pk input[type=search],#sfxdev textarea{width:100%;background:#0c1017;color:#dbe4f0;border:1px solid #38485f;border-radius:5px;padding:7px;font:12px system-ui,sans-serif}',
    '#sfxdev .pl{flex:1;overflow:auto;margin-top:8px}#sfxdev .pi{display:flex;align-items:center;gap:6px;padding:4px 0;border-bottom:1px solid #1d2635}',
    '#sfxdev .pi span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#sfxdev .pi small{color:#6f8099}',
    '#sfxdev textarea{height:46vh;font-family:ui-monospace,monospace;margin-top:8px}',
  ].join('\n');
  document.head.appendChild(css);

  const root = h('div', { id: 'sfxdev' });
  const body = h('div', { class: 'bd' });
  const picker = h('div', { class: 'pk' });
  const toast = h('small', { text: '' });
  const say = (t) => { toast.textContent = t; clearTimeout(say.t); say.t = setTimeout(() => { toast.textContent = ''; }, 2500); };

  function download(name, text, type) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(() => true, () => false);
    const t = h('textarea'); t.value = text; document.body.appendChild(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* nada */ } t.remove(); return Promise.resolve(ok);
  }
  const jsonText = () => JSON.stringify(A.exportMap(), null, 2);
  function txtText() {
    const m = A.exportMap().effects;
    return '# RocketGym · mapa SFX  (efecto = sonidos | volumen)\n' + Object.keys(m).map((g) => g + ' = ' + (m[g].sounds.join(', ') || '(silencio)') + ' | vol ' + m[g].volume.toFixed(2)).join('\n') + '\n';
  }

  // ---- selector de sonidos (búsqueda + preescucha)
  let pickFor = null;
  function openPicker(effect) {
    pickFor = effect; picker.innerHTML = '';
    const q = h('input', { type: 'search', placeholder: 'Buscar sonido (ej. ball, crowd, goal, ui…)' });
    const list = h('div', { class: 'pl' });
    const draw = () => {
      list.innerHTML = '';
      const cur = new Set(A.effects().find((e) => e.name === pickFor).sounds), term = q.value.trim().toLowerCase();
      A.sounds().filter((s) => !term || s.id.toLowerCase().indexOf(term) >= 0 || (s.src || '').toLowerCase().indexOf(term) >= 0).forEach((s) => {
        list.appendChild(h('div', { class: 'pi' }, [
          h('button', { text: '▶', onclick: () => A.preview(s.id) }),
          h('span', { text: s.id }), h('small', { text: (s.src || '').split('/').pop() }),
          h('button', { class: cur.has(s.id) ? '' : 'pri', text: cur.has(s.id) ? 'quitar' : '＋', onclick: () => { const e = A.effects().find((x) => x.name === pickFor); const n = cur.has(s.id) ? e.sounds.filter((i) => i !== s.id) : e.sounds.concat(s.id); A.set(pickFor, n); render(); draw(); } }),
        ]));
      });
    };
    q.addEventListener('input', draw);
    picker.appendChild(h('div', { class: 'row', style: 'margin:0' }, [h('b', { text: 'Sonidos de: ' + effect }), h('button', { text: 'Listo', class: 'pri', onclick: () => picker.classList.remove('on') })]));
    picker.appendChild(q); picker.appendChild(list); picker.classList.add('on'); draw(); q.focus();
  }

  // ---- lista de efectos
  const info = {}; SECTIONS.forEach((sec) => sec[1].forEach((e) => { info[e[0]] = e; }));
  function card(e) {
    const label = info[e.name] || [e.name, e.name, ''];
    const mod = e.sounds.join() !== e.defaults.join() || Math.abs(e.volume - 1) > 0.001;
    const chips = e.sounds.map((id, i) => h('span', { class: 'ch' }, [
      h('span', { text: (e.loop && i > 0 ? '✕ ' : '') + id, title: e.loop && i > 0 ? 'Un bucle solo usa el primer sonido' : id }),
      h('button', { text: '▶', onclick: () => A.preview(id) }),
      h('button', { text: '×', onclick: () => { A.set(e.name, e.sounds.filter((_, j) => j !== i)); render(); } }),
    ]));
    const vol = h('input', { type: 'range', min: '0', max: '200', value: String(Math.round(e.volume * 100)) });
    const vtxt = h('span', { text: Math.round(e.volume * 100) + '%' });
    vol.addEventListener('input', () => { vtxt.textContent = vol.value + '%'; A.set(e.name, null, vol.value / 100); });
    vol.addEventListener('change', render);
    return h('div', { class: 'fx' + (mod ? ' mod' : '') }, [
      h('div', { class: 'nm' }, [label[1], mod ? h('i', { text: '● modificado' }) : null, h('small', { text: '  ' + e.name, style: 'font-weight:400;color:#6f8099' })]),
      h('div', { class: 'ds', text: label[2] + (e.loop ? ' · BUCLE (usa solo el 1.º sonido)' : '') }),
      h('div', {}, chips.length ? chips : [h('small', { text: '(sin sonido: este efecto queda en silencio)' })]),
      h('div', { class: 'row', style: 'margin-top:4px' }, [
        h('button', { text: '＋ sonido', onclick: () => openPicker(e.name) }),
        h('button', { text: '▶ probar efecto', onclick: () => A.test(e.name) }),
        h('button', { text: '↺ original', onclick: () => { A.reset(e.name); render(); } }),
      ]),
      h('div', { class: 'vl' }, ['Vol', vol, vtxt]),
    ]);
  }
  function render() {
    const keep = body.scrollTop, fx = {}; A.effects().forEach((e) => { fx[e.name] = e; });
    body.innerHTML = '';
    body.appendChild(h('h3', { text: 'Probar eventos completos' }));
    body.appendChild(h('div', { class: 'row' }, EVENTS.map((ev) => h('button', { text: ev[0], onclick: ev[1] }))));
    const seen = {};
    SECTIONS.forEach((sec) => {
      const list = sec[1].filter((r) => fx[r[0]]); if (!list.length) return;
      body.appendChild(h('h3', { text: sec[0] }));
      list.forEach((r) => { seen[r[0]] = 1; body.appendChild(card(fx[r[0]])); });
    });
    const rest = Object.keys(fx).filter((g) => !seen[g]);
    if (rest.length) { body.appendChild(h('h3', { text: 'Otros' })); rest.forEach((g) => body.appendChild(card(fx[g]))); }
    body.scrollTop = keep;
  }

  // ---- cabecera
  const io = h('div', { class: 'pk' });
  function openIO() {
    io.innerHTML = '';
    const ta = h('textarea', { placeholder: 'Pega aquí un JSON exportado y pulsa Aplicar' });
    ta.value = jsonText();
    io.appendChild(h('div', { class: 'row', style: 'margin:0' }, [h('b', { text: 'Importar / ver JSON' }),
      h('button', { class: 'pri', text: 'Aplicar', onclick: () => { try { A.importMap(JSON.parse(ta.value)); render(); io.classList.remove('on'); say('Importado'); } catch (e) { say('JSON inválido'); } } }),
      h('button', { text: 'Cerrar', onclick: () => io.classList.remove('on') })]));
    io.appendChild(ta); io.classList.add('on');
  }
  const head = h('div', { class: 'hd' }, [
    h('div', {}, [h('b', { text: '🎚 SFX · dev-only  ' }), toast]),
    h('div', { class: 'row' }, [
      h('button', { class: 'pri', text: '⬇ JSON', onclick: () => download('rocketgym-sfx-map.json', jsonText(), 'application/json') }),
      h('button', { text: '⬇ TXT', onclick: () => download('rocketgym-sfx-map.txt', txtText(), 'text/plain') }),
      h('button', { text: 'Copiar JSON', onclick: () => copy(jsonText()).then((ok) => say(ok ? 'Copiado' : 'No se pudo copiar')) }),
      h('button', { text: 'Importar / ver', onclick: openIO }),
      h('button', { text: 'Reset todo', onclick: () => { if (window.confirm('¿Volver todos los efectos a los sonidos originales?')) { A.resetAll(); render(); } } }),
      h('button', { text: 'Cerrar', onclick: () => root.classList.remove('on') }),
    ]),
  ]);
  root.appendChild(head); root.appendChild(body); root.appendChild(picker); root.appendChild(io);
  ['keydown', 'keyup', 'keypress'].forEach((t) => root.addEventListener(t, (e) => e.stopPropagation()));   // escribir aquí no conduce el auto ni silencia con M
  const toggle = h('button', { id: 'sfxdev-btn', type: 'button', text: '🎚 SFX', onclick: () => root.classList.toggle('on') });
  document.body.appendChild(root); document.body.appendChild(toggle);
  Promise.resolve(A.ready()).then(() => { render(); });
  window.__sfxdev = { render, txt: txtText, json: jsonText };
})();
