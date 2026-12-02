#!/usr/bin/env python3
"""
Generate building variants in ComfyUI, check them technically and import the ones a person picks
(author tool; needs Pillow + numpy and a running ComfyUI with the SpriteKiln nodes).

  python scripts/comfy_variants.py                                  # 8 variants of the brief's cottage -> contact sheet
  python scripts/comfy_variants.py --count 12 --denoise 0.65,0.8,0.9
  python scripts/comfy_variants.py --subject "a small stone smithy with a slate roof, eaves facing the viewer" \
      --details "rough stone walls, a wide plank double door, ..." --prefix kovarna
  python scripts/comfy_variants.py --run 20261201-212923 --pick 3,7  # import variants #03 and #07 of that run

The checks only see the silhouette (perspective, debris, frame). Whether the doors, windows, chimney and
side walls are right is decided by a person from the contact sheet, so nothing is imported automatically.

Per variant:
  1. prompt = the brief template from docs/obrazove-assety.md (object and details can be swapped);
  2. the ComfyUI API workflow (scripts/comfy/spritekiln_text2pixel.json) is queued with its own seed; by default
     it starts from the perspective reference (img2img from mapa/zdroje/vzor-perspektivy.png = dum-gen13, flattened
     onto magenta; dum-gen12 showed a strip of the west wall and the model copied it),
     so its oblique front view carries over; --no-ref = plain text-to-image;
  3. SpriteKiln removes the background, pixelises to the art size and reduces colours;
  4. technical checks of the result: background gone, one whole object inside the frame, no magenta leftovers,
     size and fill, flat base and vertical side edges (front view: no isometric V, no visible side walls),
     a symmetric silhouette, not a copy of the reference, fits the import canvas;
  5. all candidates, a contact sheet (prehled.png) and report.json go to mapa/kandidati/<run>/ (git-ignored).
Import (--run/--pick): the picked variants become sources (mapa/zdroje/<prefix>-genN.png, -raw.png = model output)
and are imported by scripts/import_sprite.py to public/assets/test/<prefix>-gN.png (canvas 300x300, anchor 150,296,
same as dum-g12), for dum-* viewable side by side at /nastroje/dum32.html?gen=N1,N2,N3.

Scale: the art is 288 px (not 256 like dum-gen12) because the door of dum-gen12 is 24x43 px and doors must be at
least 48 px high (taller than the 44 px character); 256 * 48/43 ~ 288. Pixel art is never rescaled afterwards.
"""
import argparse, hashlib, io, json, os, random, re, subprocess, sys, time, uuid
import urllib.error, urllib.parse, urllib.request
from datetime import datetime
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
MAGENTA = (255, 0, 255)

# Limits of the technical checks, calibrated on mapa/zdroje/dum-gen10..12 (front view) against the
# isometric tries (dum-gen2): base 0.005-0.06 vs 0.15, sides 0.004-0.024 vs 0.22, symmetry 0.92-0.98 vs 0.87.
LIMITS = {
    'background': 0.15,     # min share of transparent pixels (the background really went)
    'margin': 2,            # min empty border around the object, art pixels (nothing cut off)
    'main_part': 0.97,      # min share of opaque pixels in the largest connected part (one object, no debris)
    'magenta': 0.003,       # max share of magenta-like pixels left in the object
    'min_size': (0.45, 0.35),  # min object width / height as a share of the art size
    'fill': 0.72,           # min opaque share of the bounding box (a solid building)
    'aspect': (0.75, 1.7),  # width / height
    'base': 0.04,           # max spread (p90 - p10) of the bottom edge / object height: flat base
    'sides': 0.035,         # max spread of the left and right edge of the walls / object width: vertical edges
    'symmetry': 0.88,       # min IoU of the silhouette with its mirror image
    'change': 0.035,        # min mean colour difference from the reference (not just a copy of it)
}

CHECK_NAMES = {  # report names (Czech, without diacritics so they fit any console and the contact sheet)
    'background': 'pozadi', 'margin': 'cely_v_zaberu', 'main_part': 'jeden_objekt', 'magenta': 'zbytky_pozadi',
    'min_size': 'velikost', 'fill': 'plnost', 'aspect': 'pomer_stran', 'base': 'rovna_zakladna',
    'sides': 'svisle_hrany', 'symmetry': 'soumernost', 'change': 'odlisnost_od_vzoru', 'fits': 'vejde_se',
    'trunk': 'kmen_dole',
}

# Asset kinds: brief section in docs/obrazove-assety.md, generation and import settings, own limits.
KINDS = {
    'dum': {'heading': 'Šablona zadání', 'art': '288x288', 'ref': 'mapa/zdroje/vzor-perspektivy.png',
            'denoise': '0.7,0.8', 'canvas': '300x300', 'anchor': '150,296', 'prefix': 'dum', 'limits': {}},
    # trees: img2img from the trees drawn in code (scripts/vzory-stromu.ts: right size, light and palette),
    # on a 208 px canvas (the biggest oak reference is 200 px), the trunk foot is the anchor
    'strom': {'heading': 'Šablona: strom', 'art': '208x208', 'ref': 'mapa/zdroje/vzory/strom-dub-*.png', 'materials': 'TREES',
              'denoise': '0.3,0.38,0.45', 'canvas': '208x208', 'anchor': '104,204', 'prefix': 'strom',
              'limits': {'magenta': 0.0003,  # magenta left in crown gaps: a few pixels already show
                         'change': 0.012,  # light touch-ups of the drawn trees are the point, only reject copies
                         # the game's own oaks are up to 1.25 wide/high, birches and spruces down to 0.3
                         'min_size': (0.12, 0.45), 'fill': 0.3, 'aspect': (0.25, 1.4),
                         'trunk': (0.35, 0.2)}},  # foot of the trunk: max width / object width, max off-centre / width
    # ground cover (bushes, ferns, reeds, stones, stumps): like trees, light touch-ups of the drawn ones
    'porost': {'heading': 'Šablona: porost', 'art': '64x64', 'ref': 'mapa/zdroje/vzory/porost-{material}-*.png',
               # same calibration as the trees: real volume and material, still the drawn thing's shape and size
               'denoise': '0.5,0.6', 'lora': 0.3, 'canvas': '64x64', 'anchor': '32,60', 'prefix': 'porost', 'materials': 'PLANTS',
               # small things (a stump is 24 x 20 px): the size limit only catches empty or broken results
               # sparse and long things too (bare branches, a dead tree, a log 54 x 20 px)
               'limits': {'magenta': 0.0003, 'change': 0.012, 'min_size': (0.2, 0.15), 'fill': 0.12, 'aspect': (0.3, 3.5)}},
    # buildings and village structures: repainted from their own render, keeping its exact silhouette (in place)
    'budova': {'heading': 'Šablona: budova', 'art': 'auto', 'ref': None, 'denoise': '0.35,0.45', 'lora': 0.3, 'canvas': 'auto',
               'anchor': '0,0', 'prefix': 'budova', 'materials': 'BUILDINGS', 'inplace': True,
               'limits': {'magenta': 0.003, 'change': 0.012}},
    # ground: seamless textures (4x4 tiles), text-to-image with the model tiled, only the material's ramps
    # img2img from patches of the ground drawn in code (scripts/vzory-terenu.ts), the model tiled so it comes out seamless
    'zem': {'heading': 'Šablona: povrch', 'art': '128x128', 'ref': 'mapa/zdroje/vzory/zem-{material}-*.png',
            'denoise': '0.35,0.45,0.55', 'canvas': '128x128',
            'anchor': '0,0', 'prefix': 'zem', 'texture': True, 'materials': 'MATERIALS',
            'limits': {'seam': 1.1,       # max difference across the wrap edge / p95 of neighbouring pixel columns
                       'calm': 0.09,      # max spread of brightness between 32 px tiles / mean (no gradient, no blotch)
                       'grid': 0.12}},    # max share of the texture's variation in its strongest repeat (grids, dot rows)
}

# Ground materials: (subject, details, palette ramps the texture may use)
MATERIALS = {
    'trava': ('short meadow grass',
              'two calm tones in large soft patches, tufts of taller blades, clover leaves in small islands',
              ['grass']),
    'hlina': ('bare packed brown earth',
              'flat packed soil in one calm tone, small pebbles and grit in loose clusters, a few fine cracks',
              ['dirt', 'stone']),
    'cesta': ('a trodden earth road surface',
              'packed soil worn smooth, fine gravel and small stones gathered in clusters, shallow dips with darker soil',
              ['dirt', 'stone']),
    'dlazba': ('a cobblestone pavement of rounded setts laid in courses',
               'stones of slightly varied sizes with rounded corners, dark joints that stagger from row to row, '
               'a little moss in some joints',
               ['stone', 'dirt']),
}


# Trees: (subject, details, settings). Calibrated on oaks: LoRA 0.3 and img2img 0.5-0.6 from the drawn tree give
# real volume (clumps with a lit and a shaded side, limbs inside the crown, bark set apart from the leaves)
# without the hard outline around every clump that text-to-image draws. Types without a drawn tree start from
# the nearest one and are changed more.
_CROWN = ('each clump built from small individual leaves with lit tips on the upper left and deep cool shade beneath, '
          'sky gaps and crooked limbs visible inside the crown, no outline around individual clumps, rich but calm detail')
TREES = {
    'dub': ('a single old oak tree with a short thick trunk, a root flare and crooked limbs',
            f'a broad uneven crown of many overlapping leaf clumps, {_CROWN}, thick furrowed grey-brown bark with lit ridges',
            {'ref': 'strom-dub', 'denoise': '0.5,0.6', 'lora': 0.3}),
    'briza': ('a single slender birch tree with a white trunk',
              f'a narrow airy crown of small drooping leaf clusters on thin hanging twigs, {_CROWN}, white bark with '
              'black horizontal marks and a dark rough foot', {'ref': 'strom-briza', 'denoise': '0.5,0.6', 'lora': 0.3}),
    'smrk': ('a single tall spruce tree', 'tiers of drooping dark blue-green boughs, each bough lit on its upper left edge '
             'and dark beneath, a dark gap between the tiers, a narrow pointed top, a short brown trunk at the foot',
             {'ref': 'strom-smrk', 'denoise': '0.5,0.6', 'lora': 0.3}),
    'borovice': ('a single tall scots pine tree', 'a long bare orange-brown upper trunk with flaking bark, a flat irregular '
                 'crown of separate dark green needle tufts on crooked branches, lit on the upper left',
                 {'ref': 'strom-smrk', 'denoise': '0.9,0.95', 'lora': 0.3}),  # at 0.72-0.8 it stays a spruce
    'vrba': ('a single old willow tree by the water', 'a short gnarled leaning trunk, a wide rounded crown of long hanging '
             'curtains of thin silvery-green leaves reaching low, lit on the upper left, darker inside',
             {'ref': 'strom-dub', 'denoise': '0.75,0.82', 'lora': 0.3}),
}

# Buildings and the village's small structures, by the game's structure kind: (subject, details). The reference is
# the structure rendered from its 3D model (mapa/zdroje/vzory/budovy/), given with --ref.
_AGED = 'weathered materials, moss in the joints and at the foot, damp stains, every material in clear clumps of lit and shaded pixels'
BUILDINGS = {
    'barn': ('a large timber barn with a thick thatched roof and big plank doors',
             f'vertical planks with dark gaps, thatch in layered bundles with a frayed eave and a ridge roll, iron hinges, {_AGED}'),
    'house': ('a medieval village house', 'timber framing with lime plaster, stone or plank walls as in the picture, '
              f'a roof of thatch, shingles or slate as in the picture, small leaded windows with shutters, a plank door, {_AGED}'),
    'inn': ('a large medieval inn', f'timber framing with lime plaster, a tiled roof, many small windows, a wide door, {_AGED}'),
    'stable': ('a long wooden stable with a shingle roof', f'rough plank walls, stall openings, irregular shingles, {_AGED}'),
    'smithy': ('a stone smithy with a slate roof and an open forge', f'rough stone walls, a dark open front with a glow of coals, sooty slate, {_AGED}'),
    'leanto': ('a small wooden woodshed lean-to', f'a plank shed with a shingle roof, split firewood stacked inside, {_AGED}'),
    'fence': ('a rustic wooden fence of posts and split rails', 'grey-brown weathered wood, posts lit on the left, rails with knots and cracks, a little moss'),
    'fencev': ('a rustic wooden fence of posts and split rails running away from the viewer', 'grey-brown weathered wood, posts lit on the left, a little moss'),
    'gate': ('a small wooden field gate between two posts', 'grey-brown weathered planks, an iron latch, posts lit on the left'),
    'table': ('a rough wooden table', 'thick worn planks, knots and cracks, lit top'),
    'logseat': ('a log bench', 'a split log on two stumps, bark on the sides, lit top'),
    'stall': ('a small market stall with a striped cloth awning', 'a wooden counter, a faded striped awning, baskets, worn wood'),
}

# A building's own character, so buildings of one kind are not copies: each structure draws one (and a second, half
# of the time) by its name, or --character picks one. Only wear, repairs and small life, never the shape.
CHARACTERS = {
    'svezi': 'freshly limewashed walls and clean new wood, well kept',
    'stary': 'old and sagging, faded and cracked wood, patched roof, crooked shutters',
    'opraveny': 'repaired here and there with newer lighter planks and fresh patches among the old weathered ones',
    'brectan': 'ivy climbing up one corner of the wall',
    'truhliky': 'flower boxes with red and white flowers under the windows',
    'zacouzeny': 'soot stains above the door and the chimney, darkened wood',
    'mechovy': 'thick moss on the roof and on the shaded side, green damp stains low on the walls',
    'nahnily': 'a damp rotting foot of the walls, cracked plaster near the ground, weeds against the wall',
    'osluneny': 'sun-bleached pale wood and faded roof, dry and dusty',
    'obyvany': 'lived in: a bench by the door, tools leaning on the wall, a wreath of dried herbs',
}


def character_for(name, pick=None):
    if pick:
        return ', '.join(CHARACTERS[p] for p in pick.split(','))
    h = int(hashlib.sha1(name.encode()).hexdigest(), 16)
    keys = sorted(CHARACTERS)
    first = keys[h % len(keys)]
    second = keys[(h // 7) % len(keys)]
    return CHARACTERS[first] + (', ' + CHARACTERS[second] if (h // 49) % 2 and second != first else '')


# Ground cover: (subject, details); the drawn references are mapa/zdroje/vzory/porost-<name>-*.png
PLANTS = {
    'ker': ('a low dense hazel bush', 'round masses of small leaves lit on the upper left, dark gaps between the masses, '
            'a few twigs at the edge, sometimes red berries in small clusters'),
    'kapradi': ('a clump of bracken fern', 'arching fronds of small paired leaflets spreading from the middle, '
                'lit fronds on top, darker ones underneath'),
    'rakos': ('a clump of tall reeds and rushes', 'thin upright stalks of different heights, a few brown seed heads, '
              'lit on the left side of every stalk'),
    'kamen': ('a weathered field boulder', 'rounded grey stone with cracks, a lit upper left face and a dark lower right, '
              'a little moss on top'),
    'parez': ('an old tree stump', 'a sawn top with rings, cracked bark on the sides, a root or two, a little moss'),
    'kmen': ('a fallen tree trunk lying on its side', 'cracked grey-brown bark with moss on top, a broken end showing '
             'splintered pale wood, a sawn or torn root end, lit from the upper left'),
    'suchy': ('a dead leafless tree', 'a grey weathered trunk, bare crooked branches, peeling bark, a broken top',
              {'art': '128x128'}),
    # no drawn reference in the game: text-to-image at the size the thing has in the game
    'vetve': ('a few fallen dead branches lying on the ground', 'two or three crooked broken branches crossing each other, '
              'small twigs, grey-brown bark, a few dry leaves, lying flat, seen from above at a steep angle',
              {'art': '48x48'}),
    'zlomeny': ('a broken tree snapped off at mid height', 'a thick trunk ending in a jagged splintered top with pale '
                'torn wood, the fallen upper part lying beside it, roots at the foot, moss on the bark',
                {'art': '96x96'}),
    'houby': ('a small cluster of forest mushrooms', 'three to five brown caps of different sizes on pale stems, '
              'a little moss at their feet', {'art': '24x24'}),
    # undergrowth and meadow plants (no drawn reference: text-to-image at their game size)
    # first try said "seed heads" and came out dry brown, like dead shrubs on the meadow: keep it green
    'trs': ('a clump of tall fresh green meadow grass', 'long thin green blades of different heights leaning a little to '
            'one side, lighter green tips lit on the left, a darker green dense base, summer grass, not dry, not brown',
            {'art': '32x32'}),
    'kvetiny': ('a small clump of wild meadow flowers', 'thin stems and leaves with a few small white, yellow and purple '
                'blossoms, muted colours', {'art': '24x24'}),
    'boruvci': ('a low clump of blueberry shrub on the forest floor', 'many tiny dark green leaves on short twigs, '
                'a few dark blue berries, moss at the foot', {'art': '32x32'}),
    'mladi': ('a young oak sapling', f'a slim trunk and a small loose crown of leaf clumps, {_CROWN}', {'art': '96x96'}),
    # small wooden things of the village and the garden (drawn references from village.ts and flora.ts)
    'drevo': ('a small stack of split firewood', 'split logs with pale cut ends and dark bark, stacked, lit from the upper left', {}),
    'zeli': ('a cabbage growing in a garden bed', 'round head of wrinkled blue-green leaves, outer leaves spreading', {'art': '32x32'}),
    'spalek': ('a chopping block with an axe stuck in it', 'a thick sawn log end with rings and cuts, an iron axe head, '
               'wood chips around the foot', {'art': '40x40'}),
    'kozlik': ('a wooden sawhorse with a log on it', 'crossed legs of rough timber, a log lying across, a saw leaning', {}),
    'hranice': ('a long stack of logs', 'round log ends with rings, lit upper left, bark on top, a little moss', {'art': '72x72'}),
    'trakar': ('a wooden wheelbarrow', 'a plank box on two handles, an iron-rimmed wooden wheel, worn grey wood', {}),
}


def ramps(names):
    """Hex colours of palette ramps from src/gfx/hd/palette.ts."""
    src = (ROOT / 'src/gfx/hd/palette.ts').read_text(encoding='utf-8')
    out = []
    for name in names:
        m = re.search(rf'^\s*{name}: \[(.*?)\] as RGB\[\]', src, re.M)
        if not m:
            raise SystemExit(f'palette.ts: rampa {name} nenalezena')
        out += ['#%02x%02x%02x' % tuple(map(int, c)) for c in re.findall(r'\[(\d+),\s*(\d+),\s*(\d+)\]', m.group(1))]
    return out


# ---------------------------------------------------------------- brief

def brief(heading, subject=None, details=None, extra=None):
    """The prompt template from docs/obrazove-assety.md, with the object and/or details swapped."""
    doc = (ROOT / 'docs/obrazove-assety.md').read_text(encoding='utf-8').replace('\r\n', '\n')
    m = re.search(rf'## {re.escape(heading)}[^\n]*\n.*?```\n(.*?)```', doc, re.S)
    if not m:
        raise SystemExit(f'docs/obrazove-assety.md: nenašel jsem šablonu (oddíl „## {heading}“ s blokem ```)')
    text = ' '.join(m.group(1).split())
    for value, pattern in ((subject, r'(Pixel art \w+ of )(.*?)(, for a )'), (details, r'(Details: )(.*?)(\. Crisp pixels)')):
        if value:
            if not re.search(pattern, text):
                raise SystemExit(f'šablona zadání změnila tvar, nemám kam vložit: {value!r}')
            text = re.sub(pattern, lambda mm: mm.group(1) + value.strip().rstrip('.') + mm.group(3), text, count=1)
    if extra:
        text += ' ' + extra.strip()
    return text


# ---------------------------------------------------------------- ComfyUI API

class Comfy:
    def __init__(self, base, timeout):
        self.base, self.timeout, self.client = base.rstrip('/'), timeout, uuid.uuid4().hex

    def _req(self, path, data=None, ctype=None, timeout=30):
        req = urllib.request.Request(self.base + path, data=data, headers={'Content-Type': ctype} if ctype else {})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()

    def get(self, path):
        return json.loads(self._req(path))

    def post(self, path, obj):
        return self._req(path, json.dumps(obj).encode(), 'application/json')

    def check(self):
        try:
            s = self.get('/system_stats')
        except (urllib.error.URLError, OSError) as e:
            raise SystemExit(f'ComfyUI na {self.base} neodpovídá ({e}). Je spuštěné?')
        dev = s.get('devices') or [{}]
        print(f"ComfyUI {s.get('system', {}).get('comfyui_version', '?')} na {self.base}, {dev[0].get('name', '?')}")

    def upload(self, png, name):
        b = uuid.uuid4().hex
        part = lambda head, body: f'--{b}\r\n{head}\r\n\r\n'.encode() + body + b'\r\n'
        data = (part('Content-Disposition: form-data; name="overwrite"', b'true')
                + part('Content-Disposition: form-data; name="type"', b'input')
                + part(f'Content-Disposition: form-data; name="image"; filename="{name}"\r\nContent-Type: image/png', png)
                + f'--{b}--\r\n'.encode())
        r = json.loads(self._req('/upload/image', data, f'multipart/form-data; boundary={b}', timeout=60))
        return (r['subfolder'] + '/' if r.get('subfolder') else '') + r['name']

    def queue(self, graph):
        try:
            return json.loads(self.post('/prompt', {'prompt': graph, 'client_id': self.client}))['prompt_id']
        except urllib.error.HTTPError as e:
            raise SystemExit(f'ComfyUI odmítlo workflow (HTTP {e.code}):\n{e.read().decode("utf-8", "replace")[:3000]}')

    def wait(self, pid):
        end = time.time() + self.timeout
        while time.time() < end:
            h = self.get(f'/history/{pid}')
            if pid in h:
                st = h[pid].get('status', {})
                if st.get('completed') or st.get('status_str') in ('success', 'error'):
                    return h[pid]
            time.sleep(1)
        raise TimeoutError(f'úloha {pid} nedoběhla do {self.timeout} s')

    def view(self, ref):
        q = urllib.parse.urlencode({'filename': ref['filename'], 'subfolder': ref.get('subfolder', ''), 'type': ref.get('type', 'output')})
        return self._req('/view?' + q, timeout=60)

    def cancel(self, pids):
        try:
            self.post('/queue', {'delete': pids})
            self.post('/interrupt', {})
        except (urllib.error.URLError, OSError):
            pass


def error_text(entry):
    for kind, msg in entry.get('status', {}).get('messages', []):
        if kind == 'execution_error':
            return f"{msg.get('node_type', '?')}: {msg.get('exception_message', '').strip()}"
    return 'neznámá chyba'


# ---------------------------------------------------------------- workflow

def only(g, cls):
    ids = [k for k, n in g.items() if n.get('class_type') == cls]
    if len(ids) != 1:
        raise SystemExit(f'workflow: čekám právě jeden uzel {cls}, je jich {len(ids)}')
    return ids[0]


def build(base, prompt, seed, denoise, ref_name, prefix, o):
    g = json.loads(json.dumps(base))
    sp = only(g, 'SK_StylePreset')
    # "raw prompt": the brief goes to the model as it is (only the LoRA trigger is put in front);
    # "scene": no background words appended, the brief itself asks for flat magenta
    g[sp]['inputs'].update(subject=prompt, style='raw prompt', art_width=o.art[0], art_height=o.art[1],
                           colors=o.colors, background='scene', extra='')
    if o.lora is not None:
        g[only(g, 'LoraLoaderModelOnly')]['inputs']['strength_model'] = o.lora
    ks = only(g, 'KSampler')
    g[ks]['inputs'].update(seed=seed, denoise=denoise)
    if o.steps:
        g[ks]['inputs']['steps'] = o.steps
    # trees: the "ground shadow" removal also eats the dark foot of the trunk and the roots
    # in place (buildings): no cut-out at all, the reference's own silhouette is laid over the result afterwards
    g[only(g, 'SK_BackgroundRemove')]['inputs'].update(enabled=not o.inplace, remove_shadow=o.kind not in ('strom', 'porost'))
    g[only(g, 'SK_SavePixelArt')]['inputs'].update(filename_prefix=prefix, upscale=1, as_animation=False)
    dec = only(g, 'VAEDecode')
    raw = [k for k, n in g.items() if n.get('class_type') in ('PreviewImage', 'SaveImage') and n['inputs'].get('images') == [dec, 0]]
    if not raw:  # keep the model output too (source for later edits)
        raw = [str(max(int(k) for k in g if k.isdigit()) + 1)]
        g[raw[0]] = {'class_type': 'PreviewImage', 'inputs': {'images': [dec, 0]}}
    if ref_name:
        n = max(int(k) for k in g if k.isdigit())
        load, scale, enc = str(n + 1), str(n + 2), str(n + 3)
        g[load] = {'class_type': 'LoadImage', 'inputs': {'image': ref_name}}
        g[scale] = {'class_type': 'ImageScale', 'inputs': {'image': [load, 0], 'upscale_method': 'nearest-exact',
                                                           'width': [sp, 4], 'height': [sp, 5], 'crop': 'center'}}
        g[enc] = {'class_type': 'VAEEncode', 'inputs': {'pixels': [scale, 0], 'vae': [only(g, 'VAELoader'), 0]}}
        g[ks]['inputs']['latent_image'] = [enc, 0]
    return g, only(g, 'SK_SavePixelArt'), raw[0]


def build_texture(base, prompt, seed, palette_hex, prefix, o, ref_name=None, denoise=1.0):
    """A seamless texture graph from the workflow's loaders: the model is tiled (SK_SeamlessTiling), decoded
    seamlessly, pixelised to the art size and mapped onto the material's palette ramps (no background, no outline)."""
    keep = {c: only(base, c) for c in ('UNETLoader', 'LoraLoaderModelOnly', 'CLIPLoader', 'VAELoader', 'KSampler')}
    g = {keep[c]: json.loads(json.dumps(base[keep[c]])) for c in keep}
    unet, lora, clip, vae, ks = (keep[c] for c in ('UNETLoader', 'LoraLoaderModelOnly', 'CLIPLoader', 'VAELoader', 'KSampler'))
    g[lora]['inputs'].update(model=[unet, 0], strength_model=o.lora if o.lora is not None else 0.45)
    shift = base[only(base, 'ModelSamplingAuraFlow')]['inputs'].get('shift', 3)
    gw, gh = (max(16, round(v * max(1, 1024 // max(o.art)) / 16) * 16) for v in o.art)  # like SpriteKiln's gen size
    nodes = {
        'seam': {'class_type': 'SK_SeamlessTiling', 'inputs': {'model': [lora, 0], 'axes': 'both', 'align': 2}},
        'samp': {'class_type': 'ModelSamplingAuraFlow', 'inputs': {'model': ['seam', 0], 'shift': shift}},
        'pos': {'class_type': 'CLIPTextEncode', 'inputs': {'text': 'Pixel art style. ' + prompt, 'clip': [clip, 0]}},
        'neg': {'class_type': 'ConditioningZeroOut', 'inputs': {'conditioning': ['pos', 0]}},
        'lat': {'class_type': 'EmptySD3LatentImage', 'inputs': {'width': gw, 'height': gh, 'batch_size': 1}},
        'dec': {'class_type': 'SK_SeamlessVAEDecode', 'inputs': {'samples': [ks, 0], 'vae': [vae, 0], 'axes': 'both', 'pad_latent': 8}},
        'raw': {'class_type': 'PreviewImage', 'inputs': {'images': ['dec', 0]}},
        'pix': {'class_type': 'SK_PixelPerfect', 'inputs': {'image': ['dec', 0], 'mode': 'fixed_size', 'width': o.art[0],
                                                            'height': o.art[1], 'scale': 8, 'method': 'dominant', 'pre_colors': 48}},
        'pal': {'class_type': 'SK_Palette', 'inputs': {'image': ['pix', 0], 'source': 'hex', 'colors': len(palette_hex),
                                                       'preset': 'PICO-8', 'dither': 'none', 'dither_strength': 0.5,
                                                       'shared_palette': True, 'hex_palette': ' '.join(palette_hex)}},
        'save': {'class_type': 'SK_SavePixelArt', 'inputs': {'images': ['pal', 0], 'filename_prefix': prefix, 'upscale': 1,
                                                             'as_animation': False, 'fps': 8, 'sheet_columns': 0}},
    }
    n = max(int(k) for k in g if k.isdigit())
    ids = {name: str(n + 1 + i) for i, name in enumerate(nodes)}
    relink = lambda v: [ids[v[0]], v[1]] if isinstance(v, list) and len(v) == 2 and v[0] in ids else v
    for name, node in nodes.items():
        g[ids[name]] = {'class_type': node['class_type'], 'inputs': {k: relink(v) for k, v in node['inputs'].items()}}
    g[ks]['inputs'].update(model=[ids['samp'], 0], positive=[ids['pos'], 0], negative=[ids['neg'], 0],
                           latent_image=[ids['lat'], 0], seed=seed, denoise=denoise)
    if ref_name:  # img2img from a patch of the ground drawn in code (scripts/vzory-terenu.ts)
        n = max(int(k) for k in g if k.isdigit())
        load, scale, enc = str(n + 1), str(n + 2), str(n + 3)
        g[load] = {'class_type': 'LoadImage', 'inputs': {'image': ref_name}}
        g[scale] = {'class_type': 'ImageScale', 'inputs': {'image': [load, 0], 'upscale_method': 'nearest-exact',
                                                           'width': gw, 'height': gh, 'crop': 'center'}}
        g[enc] = {'class_type': 'VAEEncode', 'inputs': {'pixels': [scale, 0], 'vae': [vae, 0]}}
        g[ks]['inputs']['latent_image'] = [enc, 0]
    if o.steps:
        g[ks]['inputs']['steps'] = o.steps
    return g, ids['save'], ids['raw']


def tiled(img, n=2):
    """The texture repeated n x n (to see the seams and repetition)."""
    out = Image.new(img.mode, (img.width * n, img.height * n))
    for j in range(n):
        for i in range(n):
            out.paste(img, (i * img.width, j * img.height))
    return out


def analyse_texture(rgba, palette_hex, o):
    """Seamless (the wrap edge looks like any other pixel border), calm (no big gradient or blotch), in the palette."""
    L = {**LIMITS, **KINDS[o.kind]['limits']}
    a = np.asarray(rgba).astype(np.float32)
    rgb = a[:, :, :3]
    checks = {}

    def check(name, ok, value, limit):
        checks[name] = {'ok': bool(ok), 'value': value, 'limit': limit}

    # the wrap edge against the 95th percentile of ordinary neighbouring columns/rows (single pairs vary a lot)
    inner_x = np.percentile(np.abs(np.diff(rgb, axis=1)).mean((0, 2)), 95)
    inner_y = np.percentile(np.abs(np.diff(rgb, axis=0)).mean((1, 2)), 95)
    seam = max(np.abs(rgb[:, 0] - rgb[:, -1]).mean() / max(inner_x, 1e-6), np.abs(rgb[0] - rgb[-1]).mean() / max(inner_y, 1e-6))
    check('bez_svu', seam <= L['seam'], round(float(seam), 2), L['seam'])
    lum = rgb @ np.array([0.299, 0.587, 0.114], np.float32)
    h, w = lum.shape
    blocks = lum[:h // 32 * 32, :w // 32 * 32].reshape(h // 32, 32, w // 32, 32).mean((1, 3))
    calm = float(blocks.std() / max(blocks.mean(), 1e-6))
    check('klidna_plocha', calm <= L['calm'], round(calm, 3), L['calm'])
    # a grid of squares or rows of dots puts much of the variation into a few spatial frequencies
    spec = np.abs(np.fft.fft2(lum - lum.mean())) ** 2
    spec[0, 0] = 0
    low = np.zeros_like(spec, bool)  # the broad soft patches (lowest frequencies) are welcome, not a pattern
    for fy in (-2, -1, 0, 1, 2):
        for fx in (-2, -1, 0, 1, 2):
            low[fy, fx] = True
    peaks = np.sort(spec[~low].ravel())[::-1]
    grid = float(peaks[:4].sum() / max(spec.sum(), 1e-6))
    # paving is laid in courses on purpose: rows are not a fault there
    check('bez_mrizky', grid <= L['grid'] or o.material == 'dlazba', round(grid, 3), L['grid'])
    pal = {tuple(int(x[i:i + 2], 16) for i in (1, 3, 5)) for x in palette_hex}
    cols = {tuple(map(int, c)) for c in np.unique(a[:, :, :3].reshape(-1, 3), axis=0)}
    check('jen_paleta', cols <= pal, len(cols - pal), 0)
    check('pozadi', a[:, :, 3].min() == 255, int(a[:, :, 3].min()), 255)
    score = round(float(np.mean([max(0, 1 - seam / L['seam'] / 2), max(0, 1 - calm / L['calm'])])), 3)
    return checks, {'barev': len(cols)}, score


def flat_reference(path, art):
    """The reference on flat magenta, on a canvas of the art size, bottom centre aligned (never rescaled here:
    a smaller reference stays smaller, so the generated object keeps its size in game pixels)."""
    im = Image.open(path).convert('RGBA')
    bg = Image.new('RGBA', art, MAGENTA + (255,))
    # bottom aligned with a few pixels to spare, so roots reaching below the anchor are not cut by the frame
    bg.alpha_composite(im, ((art[0] - im.width) // 2, max(0, art[1] - im.height - 6))) if im.width <= art[0] and im.height <= art[1] \
        else bg.alpha_composite(im.resize(art, Image.NEAREST))
    buf = io.BytesIO()
    bg.convert('RGB').save(buf, 'PNG')
    return buf.getvalue()


# ---------------------------------------------------------------- checks

def largest_part(M):
    """Share of the opaque pixels in the largest 8-connected part."""
    H, W = M.shape
    seen = np.zeros_like(M)
    total, best = int(M.sum()), 0
    for y, x in np.argwhere(M):
        if seen[y, x]:
            continue
        seen[y, x] = True
        stack, n = [(y, x)], 0
        while stack:
            cy, cx = stack.pop()
            n += 1
            for ny in (cy - 1, cy, cy + 1):
                for nx in (cx - 1, cx, cx + 1):
                    if 0 <= ny < H and 0 <= nx < W and M[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        stack.append((ny, nx))
        best = max(best, n)
        if best * 2 > total:
            break
    return best / total


def features(rgba):
    """Bounding box, silhouette (64x64) and colours (32x32) of the object, for comparing two images."""
    a = np.asarray(rgba)
    M = a[:, :, 3] > 127
    ys, xs = np.nonzero(M)
    box = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
    crop = Image.fromarray(a).crop(box)
    sil = np.asarray(Image.fromarray((M[box[1]:box[3], box[0]:box[2]] * 255).astype(np.uint8)).resize((64, 64), Image.BOX)) > 127
    col = np.asarray(crop.resize((32, 32), Image.BOX)).astype(np.float32)
    return {'sil': sil, 'col': col}


def similarity(f, g):
    iou = float((f['sil'] & g['sil']).sum() / max(1, (f['sil'] | g['sil']).sum()))
    both = (f['col'][:, :, 3] > 127) & (g['col'][:, :, 3] > 127)
    diff = float(np.abs(f['col'][:, :, :3] - g['col'][:, :, :3])[both].mean() / 255) if both.any() else 1.0
    return iou, diff


def analyse(rgba, ref, o):
    a = np.asarray(rgba)
    M = a[:, :, 3] > 127
    H, W = M.shape
    checks, metrics = {}, {}

    L = {**LIMITS, **KINDS[o.kind]['limits']}

    def check(key, ok, value):
        checks[CHECK_NAMES[key]] = {'ok': bool(ok), 'value': value, 'limit': L.get(key)}

    total = int(M.sum())
    check('background', 1 - total / M.size >= LIMITS['background'], round(1 - total / M.size, 3))
    ys, xs = np.nonzero(M)
    if total < 0.02 * M.size or np.ptp(xs) < 8 or np.ptp(ys) < 8:
        check('min_size', False, 'prázdný obrázek')
        return checks, metrics, 0.0
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    B = M[y0:y1 + 1, x0:x1 + 1]
    h, w = B.shape
    check('margin', min(x0, y0, W - 1 - x1, H - 1 - y1) >= LIMITS['margin'], int(min(x0, y0, W - 1 - x1, H - 1 - y1)))
    check('main_part', (part := largest_part(M)) >= LIMITS['main_part'], round(part, 3))
    r, g, b = (a[:, :, i][M].astype(np.int32) for i in range(3))
    mag = float(((r > 140) & (b > 140) & (g * 5 < np.minimum(r, b) * 3) & (np.abs(r - b) < 90)).mean())
    check('magenta', mag <= LIMITS['magenta'], round(mag, 4))
    check('min_size', w >= L['min_size'][0] * W and h >= L['min_size'][1] * H, [int(w), int(h)])
    check('fill', (fill := float(B.mean())) >= L['fill'], round(fill, 3))
    check('aspect', L['aspect'][0] <= w / h <= L['aspect'][1], round(w / h, 2))
    keep = lambda v, lim: max(0.0, 1 - v / lim)
    if o.kind == 'dum':
        # front view: the foot of the front wall is one horizontal line (an isometric house has a V there)
        cols = B[:, int(w * 0.1):int(w * 0.9)]
        cols = cols[:, cols.any(0)]
        bottom = h - 1 - np.argmax(cols[::-1], axis=0)
        base = float((np.percentile(bottom, 90) - np.percentile(bottom, 10)) / h)
        check('base', base <= L['base'], round(base, 3))
        # ... and its corners are vertical: left and right edge of the lower walls stay put
        rows = B[int(h * 0.6):int(h * 0.95)]
        rows = rows[rows.any(1)]
        left, right = np.argmax(rows, axis=1), w - 1 - np.argmax(rows[:, ::-1], axis=1)
        spread = lambda v: float(np.percentile(v, 90) - np.percentile(v, 10))
        sides = (spread(left) + spread(right)) / (2 * w)
        check('sides', sides <= L['sides'], round(sides, 3))
        sym = float((B & B[:, ::-1]).sum() / (B | B[:, ::-1]).sum())
        check('symmetry', sym >= L['symmetry'], round(sym, 3))
        parts = [sym, keep(base, L['base']), keep(sides, L['sides'])]
        metrics.update(zakladna=round(base, 3), hrany=round(sides, 3), soumernost=round(sym, 3))
    elif o.kind != 'strom':
        parts = [min(1.0, fill / 0.6)]  # ground cover: no shape rule beyond the common checks
    else:
        # a tree stands on the foot of its trunk: the lowest rows are narrow and near the middle
        # (a wide bottom = grass, a ground patch or a crown cut off; off-centre = leaning or a bush)
        foot = B[-max(3, h // 16):]
        widths = foot.sum(1)
        centre = float((foot * np.arange(w)).sum() / max(1, foot.sum()))
        tw, off = float(widths.mean() / w), abs(centre - (w - 1) / 2) / w
        check('trunk', tw <= L['trunk'][0] and off <= L['trunk'][1], [round(tw, 2), round(off, 2)])
        parts = [keep(tw, L['trunk'][0]), keep(off, L['trunk'][1]), min(1.0, fill / 0.6)]
        metrics.update(sirka_paty=round(tw, 2), posun_paty=round(off, 2))
    f = features(rgba)
    if ref is not None:
        iou, diff = similarity(f, ref)
        metrics.update(silueta_jako_vzor=round(iou, 3), barevny_rozdil_od_vzoru=round(diff, 3))
        check('change', diff >= L['change'], round(diff, 3))
        parts.append(iou)
    # size after import (+1 px outline on each side) must fit the canvas above the anchor
    ow, oh = (w, h) if not o.width else (o.width, max(1, round(h * o.width / w)))
    ow, oh = ow + 2, oh + 2
    (cw, ch), (ax, ay) = o.canvas, o.anchor
    check('fits', oh <= ay + 1 and ax - ow // 2 >= 0 and ax - ow // 2 + ow <= cw, [ow, oh])
    return checks, metrics, round(float(np.mean(parts)), 3)


# ---------------------------------------------------------------- output

def contact_sheet(cands, path, cols=4, scale=2):
    if not cands:
        return
    scale = max(scale, 512 // cands[0]['image'].width)
    tw, th = (np.array(cands[0]['image'].size) * scale).tolist()
    try:
        font = ImageFont.load_default(size=13)
    except (TypeError, ImportError, OSError):
        font = ImageFont.load_default()
    rows = -(-len(cands) // cols)
    sheet = Image.new('RGB', (cols * (tw + 8) + 8, rows * (th + 52) + 8), (32, 27, 38))
    d = ImageDraw.Draw(sheet)
    for i, c in enumerate(cands):
        x, y = 8 + (i % cols) * (tw + 8), 8 + (i // cols) * (th + 52)
        tile = Image.new('RGBA', (tw, th), (92, 84, 82, 255))
        tile.alpha_composite(c['image'].resize((tw, th), Image.NEAREST))
        sheet.paste(tile.convert('RGB'), (x, y))
        good = c['ok']
        d.rectangle([x - 3, y - 3, x + tw + 2, y + th + 2], outline=(108, 160, 70) if good else (176, 76, 62), width=2)
        mark = ('VYBRAN ' + c['selected']['id']) if c.get('selected') else ('OK' if good else 'NEVYHOVUJE')
        d.text((x, y + th + 6), f"#{c['index']:02d} seed {c['seed']} d {c['denoise']}  skore {c['score']}", fill=(224, 216, 196), font=font)
        bad = ', '.join(k for k, v in c['checks'].items() if not v['ok'])
        d.text((x, y + th + 24), mark if good else f'{mark}: {bad}'[:60], fill=(214, 184, 86) if good else (220, 120, 100), font=font)
    sheet.save(path)


def next_number(prefix):
    used = [0]
    for folder, pat in ((ROOT / 'mapa/zdroje', rf'^{re.escape(prefix)}-gen(\d+)'), (ROOT / 'public/assets/test', rf'^{re.escape(prefix)}-g(\d+)\.')):
        if folder.is_dir():
            used += [int(m.group(1)) for p in folder.iterdir() if (m := re.match(pat, p.name))]
    return max(used) + 1


def leaf_fix(path):
    """Vegetation: the brightest leaf tips snap to the palette's flower yellow and window-glow ramps (a quarter of a
    birch or willow crown), which reads as autumn blotches. Those colours go to the nearest leaf/grass tone instead."""
    src = (ROOT / 'src/gfx/hd/palette.ts').read_text(encoding='utf-8')
    ramp = lambda name: [tuple(map(int, c)) for c in re.findall(r'\[(\d+),\s*(\d+),\s*(\d+)\]', re.search(rf'^\s*{name}: \[(.*?)\] as RGB\[\]', src, re.M).group(1))]
    foreign = set(ramp('glow')) | {ramp('flower')[1]}
    leaves = np.array(ramp('oak') + ramp('birch') + ramp('grass') + ramp('pine'), np.float32)
    im = Image.open(path).convert('RGBA')
    a = np.array(im)
    rgb = a[:, :, :3].reshape(-1, 3)
    hit = np.array([tuple(p) in foreign for p in rgb]) & (a[:, :, 3].reshape(-1) > 0)
    if hit.any():
        d = (((rgb[hit][:, None, :].astype(np.float32) - leaves[None]) * np.array([2, 4, 3], np.float32)) ** 2).sum(2)
        rgb[hit] = leaves[d.argmin(1)].astype(np.uint8)
        a[:, :, :3] = rgb.reshape(a.shape[0], a.shape[1], 3)
        Image.fromarray(a).save(path)
    return int(hit.sum())


def palette_ramps():
    src = (ROOT / 'src/gfx/hd/palette.ts').read_text(encoding='utf-8')
    body = src[src.index('export const R = {'):src.index('};', src.index('export const R = {'))]
    out = {}
    for m in re.finditer(r'^\s*(\w+): \[(.*?)\] as RGB\[\]', body, re.M):
        out[m.group(1)] = [tuple(map(int, c)) for c in re.findall(r'\[(\d+),\s*(\d+),\s*(\d+)\]', m.group(2))]
    return out


def soft_outline(path, lift_darks=False):
    """Selective outline as docs/styl-32.md asks ("a darker shade of the neighbouring colour"): import_sprite's ring is
    30 % of the neighbour's brightness, near black, which on soft vegetation reads as a hard cartoon contour. Each ring
    pixel becomes the neighbour's own ramp two steps down. lift_darks: interior pixels on the two darkest steps of a
    ramp go one step up (a crown too dark and contrasty against the rest of the set)."""
    ramps = {k: v for k, v in palette_ramps().items() if k not in ('ink', 'flower', 'glow')}
    where = {c: (name, k) for name, r in ramps.items() for k, c in enumerate(r)}
    a = np.array(Image.open(path).convert('RGBA'))
    H, W = a.shape[:2]
    op = a[:, :, 3] > 0
    ring = np.zeros_like(op)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        ring |= op & ~np.roll(np.roll(op, dy, 0), dx, 1)
    inner = op & ~ring
    out = a.copy()
    for y, x in zip(*np.nonzero(ring)):
        cols = [tuple(a[y + dy, x + dx, :3]) for dy in (-1, 0, 1) for dx in (-1, 0, 1)
                if 0 <= y + dy < H and 0 <= x + dx < W and inner[y + dy, x + dx]]
        cols = [c for c in cols if c in where]
        if not cols:
            continue
        name, k = where[max(set(cols), key=cols.count)]
        out[y, x, :3] = ramps[name][max(0, k - 2)]
    if lift_darks:
        for y, x in zip(*np.nonzero(inner)):
            hit = where.get(tuple(a[y, x, :3]))
            if hit and hit[1] <= 1:
                out[y, x, :3] = ramps[hit[0]][hit[1] + 1]
    Image.fromarray(out).save(path)


def import_one(c, n, o, run_dir):
    src = ROOT / 'mapa/zdroje' / f'{o.prefix}-gen{n}.png'
    raw = ROOT / 'mapa/zdroje' / f'{o.prefix}-gen{n}-raw.png'
    dst = ROOT / 'public/assets/test' / f'{o.prefix}-g{n}.png'
    for p in (src, raw, dst, dst.with_suffix('.json')):
        if p.exists():
            raise SystemExit(f'{p.relative_to(ROOT)} už existuje, nepřepisuji ho')
    src.write_bytes((run_dir / c['files']['pixel']).read_bytes())
    if c['files'].get('raw') and not o.no_raw:
        raw.write_bytes((run_dir / c['files']['raw']).read_bytes())
    cmd = [sys.executable, str(ROOT / 'scripts/import_sprite.py'), str(src), str(dst),
           '--canvas', 'x'.join(map(str, o.canvas)), '--anchor', ','.join(map(str, o.anchor))]
    if o.width:
        cmd += ['--width', str(o.width)]
    p = subprocess.run(cmd, capture_output=True, text=True, env=dict(os.environ, PYTHONUTF8='1'))
    out = {'id': str(n), 'source': str(src.relative_to(ROOT)), 'sprite': str(dst.relative_to(ROOT)),
           'command': ' '.join(cmd[1:]), 'log': (p.stdout + p.stderr).strip()}
    if p.returncode != 0 or not dst.exists():
        out['error'] = f'import skončil chybou ({p.returncode})'
        return out
    if o.kind in ('strom', 'porost') and o.material != 'kvetiny':
        out['leaf_fix'] = leaf_fix(dst)
    if o.kind in ('strom', 'porost'):
        soft_outline(dst, lift_darks=o.material == 'vrba')
    a = np.asarray(Image.open(dst).convert('RGBA'))
    al = a[:, :, 3]
    ys, xs = np.nonzero(al)
    problems = []
    if not set(np.unique(al).tolist()) <= {0, 255}:
        problems.append('alfa není jen 0/255')
    if xs.min() == 0 or ys.min() == 0 or xs.max() == a.shape[1] - 1:
        problems.append('objekt se dotýká okraje plátna (oříznutý)')
    if 'warning' in p.stderr:
        problems.append('nevejde se nad kotvu')
    if problems:
        out['error'] = '; '.join(problems)
    return out


# ---------------------------------------------------------------- main

def main():
    for s in (sys.stdout, sys.stderr):
        s.reconfigure(errors='replace')
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--url', default='http://127.0.0.1:8188')
    ap.add_argument('--workflow', default=str(ROOT / 'scripts/comfy/spritekiln_text2pixel.json'), help='ComfyUI workflow in API format')
    ap.add_argument('--subject', help='object description instead of the brief\'s cottage (English)')
    ap.add_argument('--details', help='the "Details: ..." sentence of the brief (English)')
    ap.add_argument('--extra', help='text appended to the brief')
    ap.add_argument('--character', help='budova: character(s) from CHARACTERS, comma separated (default: drawn by the name; zadny = none)')
    ap.add_argument('--count', type=int, default=8, help='variants to generate')
    ap.add_argument('--run', help='import mode: run folder name in mapa/kandidati/ (or a path)')
    ap.add_argument('--pick', help='import mode: candidate numbers from the contact sheet, e.g. 3,7')
    ap.add_argument('--seed', type=int, default=None, help='first seed (default random); variant i gets seed + i')
    ap.add_argument('--kind', choices=sorted(KINDS), default='dum', help='asset kind: brief, settings and checks (dum, strom, zem)')
    ap.add_argument('--material', choices=sorted({**MATERIALS, **PLANTS, **TREES, **BUILDINGS}),
                    help='zem: ground material (description and palette ramps); porost: kind of plant or stone')
    ap.add_argument('--ref', help='perspective reference (img2img start + comparison); dum: mapa/zdroje/vzor-perspektivy.png '
                                  '= dum-gen13: front view, no side walls, 288 px; strom: none')
    ap.add_argument('--no-ref', action='store_true', help='text-to-image without the reference')
    ap.add_argument('--denoise', help='img2img strength, cycled over the variants (dum: 0.7,0.8; 0.9+ drifts to isometric)')
    ap.add_argument('--art', help='pixel art size from SpriteKiln (dum 288x288: doors >= 48 px, see above; strom 128x128)')
    ap.add_argument('--colors', type=int, default=48, help='colours before the game palette (dum-gen12: 48)')
    ap.add_argument('--lora', type=float, default=0.45, help='pixel LoRA strength (SpriteKiln "detailed" = 0.45)')
    ap.add_argument('--steps', type=int, default=None, help='sampler steps (default: as in the workflow)')
    ap.add_argument('--prefix', help='file names: mapa/zdroje/<prefix>-genN.png, public/assets/test/<prefix>-gN.png (default = kind)')
    ap.add_argument('--canvas', help='import canvas (dum 300x300 like dum-g12, strom 128x128)')
    ap.add_argument('--anchor', help='import anchor = bottom centre of the object (dum 150,296, strom 64,125)')
    ap.add_argument('--width', type=int, default=None, help='object width in game pixels for the import (default: as generated)')
    ap.add_argument('--no-raw', action='store_true', help='do not keep the model output next to the source')
    ap.add_argument('--timeout', type=int, default=900, help='seconds per variant')
    ap.add_argument('--dry-run', action='store_true', help='print the prompt and the first graph, queue nothing')
    o = ap.parse_args()
    kind = KINDS[o.kind]
    user = {k: getattr(o, k) for k in ('art', 'canvas', 'anchor', 'denoise', 'ref')}
    for key in ('art', 'denoise', 'canvas', 'anchor', 'prefix'):
        if getattr(o, key) is None:
            setattr(o, key, kind[key])
    if o.ref is None:
        o.ref = str(ROOT / kind['ref'].format(material=o.material)) if kind['ref'] else None
    o.no_ref = o.no_ref or o.ref is None
    o.texture = kind.get('texture', False)
    o.inplace = kind.get('inplace', False)
    if o.inplace:
        if not o.ref or not Path(o.ref).exists():
            raise SystemExit(f'--kind {o.kind} potřebuje --ref s vykreslenou stavbou (mapa/zdroje/vzory/budovy/*.png)')
        size = 'x'.join(map(str, Image.open(o.ref).size))  # the render's own size: the result lies exactly over it
        o.art = size if o.art == 'auto' else o.art
        o.canvas = size if o.canvas == 'auto' else o.canvas
        if o.prefix == kind['prefix']:
            o.prefix = Path(o.ref).stem
        # buildings (not fences and small things) get their own character, so no two look copied
        if o.material in ('barn', 'house', 'inn', 'stable', 'smithy', 'leanto') and o.character != 'zadny':
            ch = character_for(Path(o.ref).stem, o.character)
            o.extra = f'{o.extra} {ch}.' if o.extra else f'The building is {ch}.'
            print(f'charakter: {ch}')
    palette_hex = None
    if kind.get('materials'):
        table = globals()[kind['materials']]
        if o.material not in table:
            raise SystemExit(f"--kind {o.kind} potřebuje --material ({', '.join(table)})")
        subj, det, *rest = table[o.material]
        o.subject, o.details = o.subject or subj, o.details or det
        if o.texture:
            palette_hex = ramps(rest[0])
        extra = rest[0] if rest and isinstance(rest[0], dict) else {}
        if extra.get('ref') and user['ref'] is None:
            o.ref = str(ROOT / f"mapa/zdroje/vzory/{extra['ref']}-*.png")
        if extra.get('denoise') and user['denoise'] is None:
            o.denoise = extra['denoise']
        if o.lora == 0.45 and (extra.get('lora') is not None or kind.get('lora') is not None):
            o.lora = extra.get('lora', kind.get('lora'))
        if extra.get('art') and user['art'] is None:  # the thing's own size; canvas and foot follow
            o.art = extra['art']
            w, h = map(int, o.art.split('x'))
            o.canvas = user['canvas'] or o.art
            o.anchor = user['anchor'] or f'{w // 2},{h - 4}'
        # no drawn reference for it in the game: plain text-to-image
        if not o.no_ref and user['ref'] is None and not any(Path(o.ref).parent.glob(Path(o.ref).name)):
            o.no_ref = True
        if o.prefix == kind['prefix']:
            o.prefix = o.material
    o.art = tuple(map(int, o.art.lower().split('x')))
    o.canvas = tuple(map(int, o.canvas.lower().split('x')))
    o.anchor = tuple(map(int, o.anchor.split(',')))
    if o.run or o.pick:
        return pick(o)
    denoise = [1.0] if o.no_ref else [float(v) for v in o.denoise.split(',')]
    seed0 = o.seed if o.seed is not None else random.randrange(1, 2 ** 31)
    prompt = brief(kind['heading'], o.subject, o.details, o.extra)
    base = json.loads(Path(o.workflow).read_text(encoding='utf-8'))
    run = datetime.now().strftime('%Y%m%d-%H%M%S')
    comfy_prefix = f'wyrmhollow/{run}/{o.prefix}'

    # one or more references (comma list, wildcards); variant i starts from reference i mod n
    refs = []
    if not o.no_ref:
        for part in o.ref.split(','):
            p = Path(part.strip())
            p = p if p.is_absolute() else ROOT / p
            found = sorted(p.parent.glob(p.name)) if any(ch in p.name for ch in '*?') else [p]
            refs += [{'path': f, 'feat': features(Image.open(f).convert('RGBA'))} for f in found]
        if not refs:
            raise SystemExit(f'vzor {o.ref} nenalezen')
    make = (lambda seed, dn, ref_name, pre: build_texture(base, prompt, seed, palette_hex, pre, o, ref_name, dn)) if o.texture \
        else (lambda seed, dn, ref_name, pre: build(base, prompt, seed, dn, ref_name, pre, o))
    if o.dry_run:
        g, _, _ = make(seed0, denoise[0], None if o.no_ref else 'REFERENCE.png', comfy_prefix)
        print(prompt, '\n')
        print(json.dumps(g, indent=1, ensure_ascii=False))
        return 0

    comfy = Comfy(o.url, o.timeout)
    comfy.check()
    for r in refs:
        png = flat_reference(r['path'], o.art)
        r['name'] = comfy.upload(png, f'wyrmhollow_ref_{hashlib.sha1(png).hexdigest()[:10]}.png')
    if refs:
        print(f"vzor: {', '.join(r['path'].name for r in refs)} (img2img, denoise {', '.join(map(str, denoise))})")
    run_dir = ROOT / 'mapa/kandidati' / run
    run_dir.mkdir(parents=True, exist_ok=True)
    (run_dir / 'prompt.txt').write_text(prompt + '\n', encoding='utf-8')
    print(f'zadání: {prompt[:110]}...')

    jobs, cands = [], []
    try:
        for i in range(o.count):
            seed, dn = seed0 + i, denoise[i % len(denoise)]
            ref = refs[i % len(refs)] if refs else None
            g, save_id, raw_id = make(seed, dn, ref and ref['name'], f'{comfy_prefix}_c{i:02d}_s{seed}')
            jobs.append({'index': i, 'seed': seed, 'denoise': dn, 'save': save_id, 'raw': raw_id, 'pid': comfy.queue(g), 'ref': ref})
        print(f've frontě ComfyUI: {len(jobs)} variant (seed {seed0}..{seed0 + o.count - 1}), běh {run}')
        for j in jobs:
            t = time.time()
            entry = comfy.wait(j['pid'])
            c = {k: j[k] for k in ('index', 'seed', 'denoise')}
            if j['ref']:
                c['reference'] = j['ref']['path'].name
            c['files'] = {}
            if entry.get('status', {}).get('status_str') == 'error':
                c.update(ok=False, score=0.0, checks={}, metrics={}, error=error_text(entry))
                print(f"  #{j['index']:02d} CHYBA: {c['error']}")
                cands.append(c)
                continue
            outs = entry.get('outputs', {})
            name = f"c{j['index']:02d}_s{j['seed']}"
            pix = outs.get(j['save'], {}).get('images', [])
            if not pix:
                c.update(ok=False, score=0.0, checks={}, metrics={}, error='workflow nevrátil obrázek')
                cands.append(c)
                continue
            (run_dir / f'{name}.png').write_bytes(comfy.view(pix[0]))
            c['files']['pixel'] = f'{name}.png'
            c['comfy_output'] = '/'.join(filter(None, [pix[0].get('subfolder'), pix[0]['filename']]))
            raw = outs.get(j['raw'], {}).get('images', [])
            if raw:
                (run_dir / f'{name}_raw.png').write_bytes(comfy.view(raw[0]))
                c['files']['raw'] = f'{name}_raw.png'
            c['image'] = Image.open(run_dir / f'{name}.png').convert('RGBA')
            if o.inplace:  # the result as it will be used: in the reference's silhouette, in the palette
                c['image'] = in_place(c['image'], Path(o.ref))
                c['image'].save(run_dir / f'{name}_hotovo.png')
                c['files']['final'] = f'{name}_hotovo.png'
            c['checks'], c['metrics'], c['score'] = analyse_texture(c['image'], palette_hex, o) if o.texture \
                else analyse_inplace(c['image'], Path(o.ref), o) if o.inplace \
                else analyse(c['image'], j['ref'] and j['ref']['feat'], o)
            c['ok'] = all(v['ok'] for v in c['checks'].values())
            bad = [k for k, v in c['checks'].items() if not v['ok']]
            print(f"  #{j['index']:02d} seed {j['seed']} d {j['denoise']}: {'vyhovuje' if c['ok'] else 'nevyhovuje (' + ', '.join(bad) + ')'}"
                  f", skóre {c['score']}  [{time.time() - t:.0f} s]")
            cands.append(c)
    except KeyboardInterrupt:
        comfy.cancel([j['pid'] for j in jobs])
        print('přerušeno, zbylé úlohy odebrány z fronty ComfyUI')
        return 130

    contact_sheet([dict(c, image=tiled(c['image'])) if o.texture else c for c in cands if 'image' in c], run_dir / 'prehled.png')
    report = {'run': run, 'url': o.url, 'workflow': str(Path(o.workflow).resolve()), 'prompt': prompt,
              'material': o.material, 'palette': palette_hex,
              'reference': [str(r['path']) for r in refs], 'seed': seed0, 'kind': o.kind, 'limits': {**LIMITS, **kind['limits']},
              'settings': {'art': o.art, 'colors': o.colors, 'lora': o.lora, 'denoise': denoise, 'canvas': o.canvas,
                           'anchor': o.anchor, 'width': o.width},
              'candidates': [{k: v for k, v in c.items() if k != 'image'} for c in cands]}
    (run_dir / 'report.json').write_text(json.dumps(report, indent=1, ensure_ascii=False), encoding='utf-8')

    good = sorted((c for c in cands if c['ok']), key=lambda c: -c['score'])
    print(f'\ntechnicky vyhovuje {len(good)} z {len(cands)}. Přehled: {run_dir.relative_to(ROOT)}/prehled.png')
    print('Kontroly vidí jen technickou stránku (obrys, švy, paletu). Vzhled posuďte v přehledu, pak:')
    mat = f' --material {o.material}' if o.material else ''
    print(f"  python scripts/comfy_variants.py --kind {o.kind}{mat} --run {run} --pick {','.join(str(c['index']) for c in good[:3]) or 'N'}")
    return 0


def pick(o):
    """Import mode: import the candidates a person picked from a run's contact sheet."""
    if not (o.run and o.pick):
        raise SystemExit('import: zadejte --run i --pick (např. --run 20261201-212923 --pick 3,7)')
    run_dir = Path(o.run) if Path(o.run).is_dir() else ROOT / 'mapa/kandidati' / o.run
    report_path = run_dir / 'report.json'
    if not report_path.exists():
        raise SystemExit(f'{report_path} neexistuje')
    report = json.loads(report_path.read_text(encoding='utf-8'))
    by_index = {c['index']: c for c in report['candidates']}
    if o.texture:
        return pick_textures(o, run_dir, report, by_index, report_path)
    if o.inplace:
        return pick_inplace(o, run_dir, report, by_index, report_path)
    n, ids = next_number(o.prefix), []
    for i in (int(v) for v in o.pick.split(',')):
        c = by_index.get(i)
        if not c or not c.get('files', {}).get('pixel'):
            print(f'  #{i:02d}: v běhu není (nebo skončil chybou), přeskakuji')
            continue
        if not c.get('ok'):
            print(f"  #{i:02d}: pozor, nevyhověl kontrolám ({', '.join(k for k, v in c['checks'].items() if not v['ok'])}), importuji na přání")
        c['selected'] = sel = import_one(c, n, o, run_dir)
        print(f"  #{i:02d} -> {sel['sprite']} (zdroj {sel['source']})" + (f"  !! {sel['error']}" if sel.get('error') else ''))
        if not sel.get('error'):
            ids.append(sel['id'])
        n += 1
    report_path.write_text(json.dumps(report, indent=1, ensure_ascii=False), encoding='utf-8')
    if ids and o.prefix == 'dum':
        print(f"Srovnání ve hře: npx vite -> /nastroje/dum32.html?gen={','.join(ids[:3])}")
    return 0 if ids else 1


def in_place(img, ref_path):
    """A repainted building laid exactly over its render: the render's silhouette (alpha), the game palette, the
    soft selective outline. Same size and position as the render, so the scene swaps one for the other."""
    ref = np.array(Image.open(ref_path).convert('RGBA'))
    a = np.array(img.convert('RGBA').resize((ref.shape[1], ref.shape[0]), Image.NEAREST))
    # the magenta background shows through along roof edges (FLUX Klein above all): there the render's own
    # colour comes back, so the silhouette keeps a clean edge instead of a purple fringe
    c = a[:, :, :3].astype(np.int32)
    fringe = (ref[:, :, 3] > 0) & (c[:, :, 0] > c[:, :, 1] + 25) & (c[:, :, 2] > c[:, :, 1] + 25) & (c[:, :, 0] > 90) & (c[:, :, 2] > 90)
    a[fringe, :3] = ref[fringe, :3]
    pal = np.array(sorted({c for name, r in palette_ramps().items() if name not in ('glow',) for c in r}), np.float32)
    rgb = a[:, :, :3].reshape(-1, 3).astype(np.float32)
    d = (((rgb[:, None, :] - pal[None]) * np.array([2, 4, 3], np.float32)) ** 2).sum(2)
    a[:, :, :3] = pal[d.argmin(1)].reshape(a.shape[0], a.shape[1], 3).astype(np.uint8)
    a[:, :, 3] = np.where(ref[:, :, 3] > 0, 255, 0)
    out = Image.fromarray(a)
    tmp = Path(ref_path).with_suffix('.tmp.png')
    out.save(tmp)
    soft_outline(tmp)
    out = Image.open(tmp).convert('RGBA')
    tmp.unlink()
    return out


def analyse_inplace(rgba, ref_path, o):
    """A repainted building: no magenta left inside its silhouette, and changed enough not to be the render again."""
    L = {**LIMITS, **KINDS[o.kind]['limits']}
    a = np.asarray(rgba).astype(np.int32)
    ref = np.asarray(Image.open(ref_path).convert('RGBA')).astype(np.int32)
    M = a[:, :, 3] > 0
    r, g, b = (a[:, :, i][M] for i in range(3))
    mag = float(((r > 140) & (b > 140) & (g * 5 < np.minimum(r, b) * 3)).mean())
    diff = float(np.abs(a[:, :, :3] - ref[:, :, :3])[M].mean() / 255)
    checks = {'zbytky_pozadi': {'ok': mag <= L['magenta'], 'value': round(mag, 4), 'limit': L['magenta']},
              'odlisnost_od_vzoru': {'ok': diff >= L['change'], 'value': round(diff, 3), 'limit': L['change']}}
    return checks, {'rozdil': round(diff, 3)}, round(1 - mag * 50, 3)


def pick_inplace(o, run_dir, report, by_index, report_path):
    """Buildings: the picked repaint goes to public/assets/test/budovy/<render name>.png (the scene swaps it in)."""
    dst_dir = ROOT / 'public/assets/test/budovy'
    dst_dir.mkdir(parents=True, exist_ok=True)
    i = int(o.pick.split(',')[0])
    c = by_index.get(i)
    if not c or not c.get('files', {}).get('final'):
        raise SystemExit(f'#{i:02d}: v běhu není')
    dst = dst_dir / f'{o.prefix}.png'
    dst.write_bytes((run_dir / c['files']['final']).read_bytes())
    if c['files'].get('raw') and not o.no_raw:
        src = ROOT / 'mapa/zdroje/budovy'
        src.mkdir(parents=True, exist_ok=True)
        (src / f'{o.prefix}-raw.png').write_bytes((run_dir / c['files']['raw']).read_bytes())
    c['selected'] = {'id': o.prefix, 'sprite': str(dst.relative_to(ROOT))}
    report_path.write_text(json.dumps(report, indent=1, ensure_ascii=False), encoding='utf-8')
    print(f'  #{i:02d} -> {dst.relative_to(ROOT)}')
    return 0


def pick_textures(o, run_dir, report, by_index, report_path):
    """Ground textures need no cut-out, outline or anchor (they are already seamless and in the palette):
    the picture goes to public/assets/teren/<material>-N.png as it is, sources to mapa/zdroje/teren/."""
    dst_dir, src_dir = ROOT / 'public/assets/teren', ROOT / 'mapa/zdroje/teren'
    dst_dir.mkdir(parents=True, exist_ok=True)
    src_dir.mkdir(parents=True, exist_ok=True)
    pat = re.compile(rf'^{re.escape(o.prefix)}-(\d+)')
    n = max([0] + [int(m.group(1)) for d in (dst_dir, src_dir) for p in d.iterdir() if (m := pat.match(p.name))]) + 1
    done = []
    for i in (int(v) for v in o.pick.split(',')):
        c = by_index.get(i)
        if not c or not c.get('files', {}).get('pixel'):
            print(f'  #{i:02d}: v běhu není (nebo skončil chybou), přeskakuji')
            continue
        if not c.get('ok'):
            print(f"  #{i:02d}: pozor, nevyhověl kontrolám ({', '.join(k for k, v in c['checks'].items() if not v['ok'])}), importuji na přání")
        dst, src = dst_dir / f'{o.prefix}-{n}.png', src_dir / f'{o.prefix}-{n}.png'
        if dst.exists() or src.exists():
            raise SystemExit(f'{dst.name} už existuje, nepřepisuji ho')
        dst.write_bytes((run_dir / c['files']['pixel']).read_bytes())
        src.write_bytes(dst.read_bytes())
        if c['files'].get('raw') and not o.no_raw:
            (src_dir / f'{o.prefix}-{n}-raw.png').write_bytes((run_dir / c['files']['raw']).read_bytes())
        c['selected'] = {'id': str(n), 'sprite': str(dst.relative_to(ROOT)), 'source': str(src.relative_to(ROOT))}
        print(f"  #{i:02d} -> {c['selected']['sprite']}")
        done.append(n)
        n += 1
    report_path.write_text(json.dumps(report, indent=1, ensure_ascii=False), encoding='utf-8')
    return 0 if done else 1


if __name__ == '__main__':
    sys.exit(main())
