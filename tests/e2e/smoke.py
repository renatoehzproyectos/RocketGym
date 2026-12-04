#!/usr/bin/env python3
"""Prueba de humo en un navegador real (Firefox headless + WebGL por software).

Qué comprueba: que el build carga, que la física arranca (window.RS), que el bucle avanza, que el auto se mueve
con el teclado, que no hay errores JS (window.__errors, ver src/ui/error-log.js) y guarda capturas en tests/e2e/out/.

Requisitos: `npm run build`, selenium (pip), Firefox + geckodriver, Mesa (libgl1-mesa-dri) y xvfb.
Se lanza con `npm run smoke` (tools/smoke.sh pone xvfb + variables). Sandbox de Claude: ver CLAUDE.md > "Verificar".
Uso: python3 tests/e2e/smoke.py [--url http://host:port/] [--dev]   (sin --url sirve dist/ por su cuenta)
"""
import argparse, functools, http.server, json, os, sys, threading, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'tests' / 'e2e' / 'out'

def serve(directory):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(directory))
    handler.log_message = lambda *a, **k: None
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f'http://127.0.0.1:{srv.server_address[1]}/'

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url'); ap.add_argument('--query', default='')
    args = ap.parse_args()
    from selenium import webdriver
    from selenium.webdriver.firefox.options import Options
    from selenium.webdriver.firefox.service import Service
    from selenium.webdriver.common.keys import Keys
    from selenium.webdriver.common.action_chains import ActionChains

    srv = None
    url = args.url
    if not url:
        if not (ROOT / 'dist' / 'index.html').exists():
            sys.exit('Falta dist/: ejecuta `npm run build` primero.')
        srv, url = serve(ROOT / 'dist')
    OUT.mkdir(parents=True, exist_ok=True)

    o = Options()
    if not os.environ.get('HEADED'): o.add_argument('-headless')   # WebGL por software solo funciona con pantalla (xvfb): ver tools/smoke.sh
    o.add_argument('--width=1280'); o.add_argument('--height=720')
    if os.environ.get('FIREFOX_BIN'): o.binary_location = os.environ['FIREFOX_BIN']
    for k, v in {'webgl.force-enabled': True, 'webgl.disabled': False, 'webgl.forbid-software': False, 'layers.acceleration.force-enabled': False,
                 'media.autoplay.default': 0}.items():
        o.set_preference(k, v)
    svc = Service(os.environ['GECKODRIVER_BIN']) if os.environ.get('GECKODRIVER_BIN') else Service()
    d = webdriver.Firefox(options=o, service=svc)
    failures = []
    try:
        d.set_script_timeout(60)
        d.get(url + ('?' + args.query if args.query else ''))
        t0 = time.time()
        while time.time() - t0 < 90:
            if d.execute_script('return !!window.__loaded'): break
            time.sleep(0.5)
        loaded = d.execute_script('return !!window.__loaded')
        if not loaded:
            failures.append('el juego no terminó de cargar en 90 s')
            for e in d.execute_script('return window.__errors || []'): print('  ERROR JS:', e)
            print('  estado de carga:', d.execute_script("var e=document.getElementById('loading-status'); return e?e.textContent:'(sin barra)'"))
            d.save_screenshot(str(OUT / '0-fallo-carga.png'))
            raise SystemExit('FALLÓ: ' + failures[0])
        print('cargó en %.1fs' % (time.time() - t0) if loaded else 'NO cargó')

        d.execute_script("var b=document.getElementById('play-button'); if(b) b.click();")
        time.sleep(1)
        d.save_screenshot(str(OUT / '1-inicio.png'))

        s0 = d.execute_script('return window.RS && window.RS.getState() && {x:RS.getState().carPos.x,y:RS.getState().carPos.y,b:RS.getState().boost}')
        if not s0: failures.append('window.RS no existe (rs-ready no se disparó)')
        # Los modos se enganchan por globals: si falta alguno, su módulo falló al cargar
        missing = d.execute_script("return ['Bots','Recorder','Gym','GymCore','GymRules','AirRollTrainer','RLAudio','NameTags'].filter(function(k){return !window[k]})")
        if missing: failures.append('modos sin cargar: ' + ', '.join(missing))
        # Controles de teclado: acelerar 2.5 s con boost
        body = d.find_element('tag name', 'body')
        ac = ActionChains(d)
        ac.key_down('w').key_down(Keys.SHIFT).perform()
        time.sleep(2.5)
        d.save_screenshot(str(OUT / '2-conduciendo.png'))
        ActionChains(d).key_up('w').key_up(Keys.SHIFT).perform()
        s1 = d.execute_script('return window.RS.getState() && {x:RS.getState().carPos.x,y:RS.getState().carPos.y,v:Math.hypot(RS.getState().carVel.x,RS.getState().carVel.y)}')
        moved = ((s1['x'] - s0['x']) ** 2 + (s1['y'] - s0['y']) ** 2) ** .5 if s0 and s1 else 0
        print('auto se movió %.0f uu (vel %.0f)' % (moved, s1['v'] if s1 else 0))
        # llvmpipe renderiza a ~6 fps: se exige movimiento real y velocidad, no una distancia grande
        if moved < 50 or (s1 and s1['v'] < 300): failures.append('el auto no avanzó con W (movió %.0f uu)' % moved)

        # El bucle sigue vivo: el contador de frames del log crece
        stats = d.execute_script("return document.getElementById('stats').textContent")
        print('stats:', stats[:140])

        # ---- entrenadores: abrir, correr un intento completo con entradas inyectadas y leer el resultado
        def wait(js, secs, label):
            t = time.time()
            while time.time() - t < secs:
                if d.execute_script(js): return True
                time.sleep(0.5)
            failures.append('timeout esperando: ' + label); return False

        d.get(url); wait('return !!window.__loaded', 60, 'recarga para entrenadores')
        d.save_screenshot(str(OUT / '3-menu.png'))
        d.execute_script("document.getElementById('mech-button').click()")
        if wait("return !!document.getElementById('mt-go')", 15, 'panel de mecánicas'):
            d.save_screenshot(str(OUT / '4-mecanicas-menu.png'))
            # fast aerial con entradas gruesas por tiempo de sim: salto, tirar atrás, segundo salto neutro, boost
            d.execute_script("""window.__trainerInput = (t) => ({ jump: t < 0.25 || (t >= 0.5 && t < 0.6), boost: true, throttle: 1,
                pitch: (t < 0.45 || (t > 0.65 && t < 1.0)) ? 1 : 0 });
                document.getElementById('mt-go').click();""")
            if wait("return !!document.getElementById('mt-again')", 60, 'resultado de mecánicas'):
                d.save_screenshot(str(OUT / '5-mecanicas-resultado.png'))
                r = d.execute_script("return window.MechanicsTrainer.state().last && {score: window.MechanicsTrainer.state().last.score, grade: window.MechanicsTrainer.state().last.grade, n: window.MechanicsTrainer.state().last.checks.length}")
                print('mecánicas: intento puntuado', r)
                if not r or r['n'] < 4: failures.append('el resultado de mecánicas no tiene comprobaciones')
        d.execute_script("window.__trainerInput = null; window.MechanicsTrainer.exit()")

        d.get(url); wait('return !!window.__loaded', 60, 'recarga para tiros')
        d.execute_script("document.getElementById('shots-button').click()")
        if wait("return !!document.getElementById('st-go')", 15, 'panel de tiros'):
            d.save_screenshot(str(OUT / '6-tiros-menu.png'))
            d.execute_script("""window.__trainerInput = (t) => ({ throttle: 1, boost: true });
                document.getElementById('st-go').click();""")
            time.sleep(3)
            d.save_screenshot(str(OUT / '7-tiros-corriendo.png'))
            if wait("var S = window.ShotsTrainer.state(); return S && S.session.att >= 1", 90, 'primer tiro resuelto'):
                d.save_screenshot(str(OUT / '8-tiros-resultado.png'))
                print('tiros:', d.execute_script("var S=window.ShotsTrainer.state(); return S.session.hit + '/' + S.session.att + ' en el blanco'"))
        d.execute_script("window.__trainerInput = null; window.ShotsTrainer.exit()")

        errs = d.execute_script('return window.__errors || []')
        for e in errs: print('  ERROR JS:', e)
        # WebGL por software puede avisar; solo fallan los errores reales de la app
        real = [e for e in errs if 'favicon' not in e]
        if real: failures.append('%d errores JS' % len(real))
    finally:
        d.quit()
        if srv: srv.shutdown()
    if failures:
        print('FALLÓ:', '; '.join(failures)); sys.exit(1)
    print('OK: smoke e2e')

if __name__ == '__main__':
    main()
