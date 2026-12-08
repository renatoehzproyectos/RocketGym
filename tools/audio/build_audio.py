#!/usr/bin/env python3
"""Genera public/audio/ a partir del pack RocketLeague-Audio (todos los sonidos del juego).
Uso:  python tools/audio/build_audio.py /ruta/RocketLeague-Audio-main
Requiere ffmpeg y numpy.  Para cambiar un sonido edita CATALOG (nombre -> archivo(s) del pack) y vuelve a ejecutar.

Cada entrada de CATALOG es un GRUPO de variantes (audio.js elige una al azar sin repetir la anterior):
    'grupo': (tipo, [archivos...], opciones)
tipo  'shot' = un disparo (MP3) · 'loop' = bucle sin costura (WAV, o MP3 con mp3=True)
Rutas abreviadas:  I=Impacts · CM=Car_Movements · CT=Car_Tires · OC=Motor OctaneMK2 · BS=Boost Standard ...
Los sonidos se eligieron por la familia del banco + análisis acústico (ataque, cola, espectro); si alguno no te suena
bien, cambia el número aquí y recompila (tools/audio/audition.html permite escucharlos uno por uno).
"""
import sys, os, json, subprocess, wave, numpy as np

SRC = sys.argv[1] if len(sys.argv) > 1 else 'RocketLeague-Audio-main'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'audio')
def P(folder, n): return '%s/%s_%04d.ogg' % (folder, folder.split('/')[-1], n)
def many(folder, ns): return [P(folder, n) for n in ns]
I   = 'Uncategorized/SFX_Impacts'
CM  = 'Uncategorized/SFX_Car_Movements'
CT  = 'Uncategorized/SFX_Car_Tires'
VE  = 'Uncategorized/SFX_VehicleElements'
KO  = 'Uncategorized/SFX_Knockout'
GE  = 'Uncategorized/SFX_GoalEvent'
OC  = 'Motors/SFX_Motor_OctaneMK2'
ROC = 'Revolutions/SFX_REV_OctaneMK2'
BS  = 'Boosts/SFX_Boost_Standard'
CR  = 'Crowds/SFX_BG_Crowd'
UIB = 'UserInterface/SFX_UI_Boost'
UIM = 'UserInterface/SFX_UI_MainMenu'
UIG = 'UserInterface/SFX_UI_InGame'
UIS = 'UserInterface/SFX_UI_StatEvents'
UIT = 'UserInterface/SFX_UI_Training'
UIC = 'UserInterface/SFX_UI_Countdown'
UIP = 'UserInterface/SFX_UI_PlayerProgression'
UIU = 'UserInterface/SFX_UI_Unlocks'
ARN = 'Stingers/MX_Arena_Stingers'

CATALOG = {
  # ---------------- motor (3 capas de RPM; el tono sube con la velocidad) + viento / rodadura / derrape
  'engine_idle':  ('loop', many(OC, [11]),  dict(sr=32000, xf=0.12, rms=0.10)),
  'engine_mid':   ('loop', many(OC, [9]),   dict(sr=32000, xf=0.12, rms=0.10)),
  'engine_high':  ('loop', many(OC, [3]),   dict(sr=32000, xf=0.12, rms=0.10)),
  'engine_rev':   ('shot', many(ROC, [2]),  dict(trim=2.2)),
  'wind_loop':    ('loop', many(VE, [5]),   dict(sr=32000, xf=0.3, rms=0.08)),
  'supersonic_loop': ('loop', many(VE, [2]), dict(sr=32000, xf=0.3, rms=0.08)),
  'tire_roll':    ('loop', many(CT, [62]),  dict(sr=32000, xf=0.2, rms=0.06)),
  'skid_loop':    ('loop', many(CT, [1]),   dict(sr=32000, xf=0.2, rms=0.12)),
  'skid_hard':    ('loop', many(CT, [44]),  dict(sr=32000, xf=0.3, rms=0.14)),
  # ---------------- boost y pads
  'boost_loop':   ('loop', many(BS, [3]),   dict(sr=32000, xf=0.2, rms=0.16)),
  'boost_start':  ('shot', many(BS, [2]),   dict(trim=1.0)),
  'boost_end':    ('shot', many(BS, [1]),   dict()),
  'pad_small':    ('shot', many(UIB, [3]),  dict()),
  'pad_big':      ('shot', many(UIB, [4]),  dict()),
  'pad_full':     ('shot', many(UIB, [2]),  dict()),
  'pad_respawn':  ('shot', many(UIB, [7]),  dict(trim=1.0)),
  # ---------------- saltos / flips / aterrizajes
  'jump':         ('shot', many(CM, [1, 15, 17, 24]),        dict(trim=0.9)),
  'dodge':        ('shot', many(CM, [4, 11, 16, 21]),        dict(trim=1.2)),
  'land_hard':    ('shot', many(CM, [3, 7, 22, 25]),         dict(trim=1.2)),
  'land_soft':    ('shot', many(CM, [2, 6, 12, 13, 19]),     dict(trim=0.9)),
  # ---------------- golpes (por intensidad)
  'ball_soft':    ('shot', many(I, [1, 401, 23, 104]),       dict()),
  'ball_med':     ('shot', many(I, [414, 335, 486, 468]),    dict()),
  'ball_hard':    ('shot', many(I, [684, 277, 91, 111]),     dict()),
  'ball_wall':    ('shot', many(I, [76, 656, 312, 193]),     dict()),
  'ball_bounce':  ('shot', many(I, [121, 488, 272, 669]),    dict()),
  'car_wall':     ('shot', many(I, [426, 38, 36, 283]),      dict()),
  'car_bump':     ('shot', many(I, [67, 270, 329, 634]),     dict()),
  'demolish':     ('shot', many(KO, [10, 13]),               dict(ch=2, trim=2.0)),
  'demolished':   ('shot', many(KO, [1, 14]),                dict()),
  # ---------------- gol / partido
  'goal_boom':    ('shot', [P('GoalExplosions/SFX_GoalExplosion_NewDefault', 1)], dict(ch=2)),
  'goal_horn':    ('shot', many(GE, [4, 1, 3]),              dict(ch=2, trim=4.5)),
  'goal_vo':      ('shot', many('VoiceOvers/VO_ScoreGoal', [1, 2, 3]), dict(ch=2)),
  'goal_stinger': ('shot', many(ARN, [9, 17, 19]),           dict(ch=2, trim=8.0)),
  'crowd_goal':   ('shot', many(CR, [107, 88, 16]),          dict(ch=2)),
  'crowd_ooh':    ('shot', many(CR, [93, 116, 17, 112]),     dict(ch=2)),
  'crowd_low':    ('loop', many(CR, [11]),  dict(sr=24000, xf=1.0, rms=0.07, mp3=True)),
  'crowd_mid':    ('loop', many(CR, [31]),  dict(sr=24000, xf=1.0, rms=0.09, mp3=True)),
  'crowd_high':   ('loop', many(CR, [43]),  dict(sr=24000, xf=1.0, rms=0.12, mp3=True)),
  'cd_tick':      ('shot', many(UIC, [2]),   dict()),
  'cd_go':        ('shot', many(UIC, [3]),   dict(ch=2)),
  'match_end':    ('shot', many(UIG, [13]),  dict(ch=2, trim=4.0)),
  'overtime':     ('shot', many(UIG, [3]),   dict(ch=2)),
  # ---------------- interfaz
  'ui_hover':     ('shot', many(UIM, [3]),   dict()),
  'ui_click':     ('shot', many(UIM, [13]),  dict()),
  'ui_confirm':   ('shot', many(UIM, [22]),  dict()),
  'ui_open':      ('shot', many(UIG, [6]),   dict()),
  'ui_good':      ('shot', many(UIS, [4]),   dict(ch=2)),
  'ui_bad':       ('shot', many(UIT, [6]),   dict()),
  'ui_rankup':    ('shot', many(UIU, [1]),   dict(ch=2, trim=4.0)),
  'ui_progress':  ('shot', many(UIP, [1]),   dict(ch=2, trim=3.0)),
}

def decode(path, sr, ch=1):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', str(ch), '-ar', str(sr), '-f', 'f32le', '-'], capture_output=True, check=True)
    x = np.frombuffer(p.stdout, dtype=np.float32).copy()
    return x.reshape(-1, ch) if ch > 1 else x

def write_wav(path, x, sr):
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(pcm.tobytes())

def to_mp3(x, sr, ch, path, br):
    pcm = np.clip(x, -1, 1).astype('<f4')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'f32le', '-ar', str(sr), '-ac', str(ch), '-i', '-', '-c:a', 'libmp3lame', '-b:a', br, path], input=pcm.tobytes(), check=True)

def make_loop(x, sr, xf_s, rms):
    n = len(x); xf = min(int(xf_s * sr), n // 3)
    t = np.linspace(0, np.pi / 2, xf); y = x[:n - xf].copy()
    y[:xf] = x[:xf] * np.sin(t) + x[n - xf:] * np.cos(t)      # costura equal-power: el final se funde con el inicio
    y -= y.mean(); cur = np.sqrt((y ** 2).mean()) + 1e-9
    return y * min(rms / cur, 6.0)

def trim_silence(x, sr, thr_db=-48):
    m = np.abs(x) if x.ndim == 1 else np.abs(x).max(1)
    lim = 10 ** (thr_db / 20) * max(m.max(), 1e-6); idx = np.where(m > lim)[0]
    if not len(idx): return x
    a = max(0, idx[0] - int(0.004 * sr)); b = min(len(x), idx[-1] + int(0.05 * sr)); return x[a:b]

os.makedirs(OUT, exist_ok=True)
for f in os.listdir(OUT):
    if f.endswith(('.mp3', '.wav')): os.remove(os.path.join(OUT, f))
manifest = {}
for name, (kind, files, o) in CATALOG.items():
    out_files = []
    for i, rel in enumerate(files):
        fid = name if len(files) == 1 else '%s_%d' % (name, i + 1)
        src = os.path.join(SRC, rel)
        if not os.path.exists(src): sys.exit('Falta en el pack: ' + rel)
        if kind == 'loop':
            sr = o['sr']; y = np.clip(make_loop(decode(src, sr), sr, o['xf'], o['rms']), -0.98, 0.98)
            if o.get('mp3'): to_mp3(y, sr, 1, os.path.join(OUT, fid + '.mp3'), '64k'); ext = 'mp3'
            else: write_wav(os.path.join(OUT, fid + '.wav'), y, sr); ext = 'wav'
        else:
            ch = o.get('ch', 1); sr = 44100; x = trim_silence(decode(src, sr, ch), sr)
            if 'trim' in o: x = x[:int(o['trim'] * sr)]
            fade = min(int(0.04 * sr), len(x) // 4)
            if fade: x[-fade:] *= np.linspace(1, 0, fade).reshape((-1, 1) if ch > 1 else (-1,))   # fade-out corto: sin clic al cortar
            x = x * (0.92 / (float(np.abs(x).max()) + 1e-9))             # cada variante al mismo nivel; el juego aplica la intensidad
            to_mp3(x, sr, ch, os.path.join(OUT, fid + '.mp3'), '96k' if ch == 2 else '80k'); ext = 'mp3'
        out_files.append(dict(id=fid, file=fid + '.' + ext, src=rel))
    manifest[name] = dict(loop=(kind == 'loop'), variants=out_files)
json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w'), indent=1)
tot = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
print(len(manifest), 'grupos,', sum(len(m['variants']) for m in manifest.values()), 'archivos,', round(tot / 1e6, 2), 'MB')

# ---- tools/audio/audition.html: lista todos los sonidos para escucharlos (se abre con doble clic) y ver de qué archivo del pack salen
rows = []
for g, m in manifest.items():
    cells = ''.join('<div class="v"><b>%s</b><audio controls preload="none" src="../../public/audio/%s"></audio><small>%s</small></div>' % (
        v['id'], v['file'], v['src'].replace('.ogg', '')) for v in m['variants'])
    rows.append('<section><h2>%s <i>%s</i></h2>%s</section>' % (g, 'bucle' if m['loop'] else '', cells))
html = ('<!doctype html><meta charset="utf-8"><title>RocketGym · audición de sonidos</title>'
        '<style>body{font:14px system-ui;background:#0e1420;color:#dfe7f5;margin:20px}section{border-bottom:1px solid #26334a;padding:8px 0}h2{margin:.2em 0;font-size:16px}'
        'h2 i{color:#7f93b5;font-weight:400;font-size:12px}.v{display:inline-block;margin:4px 12px 4px 0;vertical-align:top}.v b{display:block;font-size:12px}small{display:block;color:#7f93b5;font-size:10px;max-width:260px}'
        'audio{height:32px;width:260px}</style><h1>Sonidos del juego</h1>'
        '<p>Para cambiar uno: edita su número en <code>CATALOG</code> de <code>tools/audio/build_audio.py</code> y vuelve a ejecutarlo.</p>' + ''.join(rows))
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'audition.html'), 'w', encoding='utf-8').write(html)
