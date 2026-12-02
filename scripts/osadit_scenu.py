"""Put a split scene from scripts/vzory-budov.ts into the sample (public/assets/test/<name>-k1.*).

  python scripts/osadit_scenu.py <scene> [--stavba run/cNN] [--veci run/cNN]

Without --stavba / --veci the template's own renders stand in (to lay the village out before the generator
has painted it). With them, the chosen candidates (mapa/kandidati/<run>/cNN_*_hotovo.png) are copied to
mapa/zdroje/<scene>-klein1.png / <scene>-veci-klein1.png and into the game. Hand-marked windows, objects and
mask already in the game's JSON are kept.
"""
import argparse, glob, json, os, shutil

ap = argparse.ArgumentParser()
ap.add_argument('scene')
ap.add_argument('--stavba')
ap.add_argument('--veci')
o = ap.parse_args()
S = f'mapa/zdroje/vzory/sceny/{o.scene}'
P = f'public/assets/test/{o.scene}-k1'


def cand(spec):
    run, c = spec.split('/')
    return glob.glob(f'mapa/kandidati/{run}/{c}_*_hotovo.png')[0]


if o.stavba:
    src = cand(o.stavba)
    shutil.copy(src, f'mapa/zdroje/{o.scene}-klein1.png')
    shutil.copy(src, P + '.png')
elif not os.path.exists(P + '.png'):
    shutil.copy(S + '-stavba.png', P + '.png')
if o.veci:
    src = cand(o.veci)
    shutil.copy(src, f'mapa/zdroje/{o.scene}-veci-klein1.png')
    shutil.copy(src, P + '-veci.png')
elif not os.path.exists(P + '-veci.png'):
    shutil.copy(S + '-veci.png', P + '-veci.png')
shutil.copy(S + '.png', P + '-vzor.png')
shutil.copy(S + '-skupiny.png', P + '-skupiny.png')
m = json.load(open(S + '.json', encoding='utf-8'))
old = json.load(open(P + '.json', encoding='utf-8')) if os.path.exists(P + '.json') else {}
n = os.path.basename(P)
m.update(image=n + '.png', labels=n + '-skupiny.png', source=f'{o.scene}-klein1.png' if o.stavba else old.get('source', 'vzor'),
         split={'veci': n + '-veci.png', 'vzor': n + '-vzor.png'})
for k in ('windows', 'windowsFrom', 'objects', 'objectsNote', 'mask', 'hide'):
    if k in old and (k != 'windows' or old.get('windowsFrom') == 'obrazek'):
        m[k] = old[k]
if not o.stavba and old.get('source', 'vzor') == 'vzor':
    m['windows'] = []  # the template's windows do not match a painted picture: marked by hand once it is chosen
json.dump(m, open(P + '.json', 'w', encoding='utf-8'), ensure_ascii=False)
print(P, m['tiles'], m['door'])
