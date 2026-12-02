# Obrázkové assety (externí grafika)

Rozdělení práce od této chvíle:

| Claude | Externí grafika (generování obrázků, ruční kresba) |
|---|---|
| herní mechaniky, generování světa, rozmístění objektů | postavy, budovy, stromy a vegetace |
| pohyb, kolize, souboje, magie | zvířata a nestvůry, terénní textury |
| import, měřítko, kotvy, animace v kódu | spritesheety |

Generátor světa zůstává procedurální, ale vybírá a skládá připravené assety místo toho, aby je kreslil.
Procedurální grafika (`src/gfx/hd/`) slouží jako zástupná, dokud nepřijde hotový asset.

## Postup pro jeden asset

1. **Vygenerovat obrázek** podle šablony níže, na jednolitém pozadí (ideálně purpurovém `#ff00ff`) nebo s průhledností.
2. **Uložit zdroj** do `mapa/zdroje/` (původní velký obrázek, kvůli pozdějším úpravám).
3. **Importovat** (Claude):
   ```
   python3 scripts/import_sprite.py mapa/zdroje/dum.png public/assets/test/dum-ext.png --width 156 --canvas 202x264 --anchor 101,256
   ```
   Nástroj:
   - odstraní pozadí i s rozmazaným okrajem;
   - zmenší objekt na herní měřítko (`--width` je šířka celého objektu v herních pixelech);
   - nastaví průhlednost jen na 0/255 a odstraní osamocené pixely;
   - převede barvy do palety hry a přidá 1px obrys;
   - umístí objekt na kotvu a zapíše JSON.
4. **Porovnat ve hře:** `npx vite` → `/nastroje/dum32.html` (parcela 2) při zvětšení ×2 vedle postavy.
5. **Dočistit** v Aseprite, pokud něco nesedí: zdvojené pixely, rozmazané hrany, cizí barvy.

## Automaticky přes ComfyUI

1. `python scripts/comfy_variants.py --count 8` (ComfyUI na http://127.0.0.1:8188, workflow
   `scripts/comfy/spritekiln_text2pixel.json`): vygeneruje varianty podle šablony níže (img2img ze vzoru perspektivy
   `mapa/zdroje/vzor-perspektivy.png` = dum-gen13 bez bočních stěn, pixel art 288 px, aby dveře měly aspoň 48 px) a zkontroluje obrys
   (pozadí, celistvost, rovná základna, svislé hrany, souměrnost, plátno).
2. Projít `mapa/kandidati/<běh>/prehled.png`. Kontroly nevidí obsah: chybné dveře, komíny, okna a viditelné
   boční stěny musí vyřadit člověk.
3. `python scripts/comfy_variants.py --run <běh> --pick 3,7` uloží vybrané do `mapa/zdroje/dum-genN.png`
   a naimportuje je do `public/assets/test/dum-gN.png` (náhled `/nastroje/dum32.html?gen=N,…`).

Volby: `--subject`, `--details`, `--denoise`, `--no-ref`, `--help`.

**Budovy ve vesnici: herní kamera (shora, střecha zabírá většinu obrázku, nízká přední stěna) a žádná boční
stěna.** Budova kreslená „z očí chodce“ (vysoká stěna, úzká střecha) ani budova s boční stěnou do hry nesedí.
Postup (sada `<název>-gen4` + `chalupa-gen5`):
1. `npx vite-node scripts/vzory-budov.ts`: hra vykreslí jednoduché budovy svým 3D rendererem v herním úhlu
   a měřítku (velikost, materiál, štít k nám / okap k nám v `SPECS`) → `mapa/zdroje/vzory/predni/<název>.png`.
2. `python scripts/comfy_variants.py --kind budova --material house|barn|smithy|leanto|inn --character zadny
   --ref mapa/zdroje/vzory/predni/<název>.png --denoise 0.5,0.6 --subject … --details …`: přemaluje render,
   výsledek (`*_hotovo.png`) má přesný obrys vzoru, herní paletu a měřítko, pozadí se neodstraňuje (to v `--kind dum`
   vyžíralo světlé omítky).
3. Hotový obrázek do `public/assets/test/<název>-gN.png` + JSON (plátno 256×256, kotva 128,250).
Hrázděný štít (`wall: 'timber'`, štít k nám) dostane ve vzoru trámy (vaznice, sloupek, vzpěry, stínovaná omítka),
aby je generátor měl podle čeho kreslit (sada 6: `chalupa-gen6`, `hospoda-gen6`).
Náhled ve vesnici: `/nastroje/ukazka32.html?nova&domy` (= sada 6; `?domy=1`, `=2`, `=4` jsou starší sady pro srovnání).
Hra budovu zapustí do země (pata 3 px pod rozeklaným okrajem trávy, zašpiněná spodní řada, kontaktní stín)
a rozdělí na dvě vrstvy podle zadní hrany půdorysu: postava zajde za střechu, před zdí je vidět celá.
**Výchozí styl budov je FLUX Klein** (rozhodnutí uživatele 2. 12. 2026; Z-Image se taky líbí, hodí se jako
alternativa pro výjimečné stavby). Sada `<název>-k1` (`mapa/zdroje/<název>-klein1.png`), náhled `?nova&domy`
(= `domy=k`), stejná vesnice ze Z-Image `?nova&domy=6`.
Model Klein: `--workflow scripts/comfy/spritekiln_klein.json` (FLUX.2 Klein 4B + `spritekiln_klein_pixel_art`,
4 kroky, asi 2× rychlejší): větší klidné plochy a výraznější stín na pravé straně střechy, méně drobného šumu;
občas cizí barva omítky (zelená, žlutá) nebo fialový lem z pozadí na kraji, takové varianty vyřadit.
Složené budovy (bloky spojených domů jako v městečku: `COMPOUNDS` ve `vzory-budov.ts` → `mapa/zdroje/vzory/slozene/`,
plátno roste podle budovy, JSON nese půdorys, masku a dveře; trámy dostane každý hrázděný štít): `hostinec`,
`radove-domy`. Ve vesnici `?nova&domy` stojí na návsi místo hospody se stájí a patrového domu (`reshape` v ukazka32.ts).
Fialový lem z pozadí generátor teď sám nahradí barvou vzoru (`in_place`).
Scénky (`SCENES`: dům i s kusem udusané hlíny a věcmi kolem, sudy, pytle, dříví…; nemusí být obdélník – dům do L,
přístavky): generují se najednou kvůli jednotnému světlu a rukopisu, `vzory/sceny/<název>-skupiny.png` nese
pro každý pixel skupinu (R = 16 × index do `groups` v JSON; renderer vrací `volAt`). Hra obrázek rozřeže
(`cutScene` v ukazka32.ts): `zem` pod postavu s roztřepeným okrajem, `dum` jako budova, ostatní skupiny
jako samostatné věci řazené podle své paty a s kolizí. Co generátor dokreslí navíc na hlínu, zůstane na zemi.
**Hlína scény je herní terén** (rozhodnutí uživatele 2. 12. 2026): obrázek jen určí, kde hlína leží
(`earthToYard`: dlaždice pokryté z víc než 25 % dostanou dlažbu Yard), kreslí ji terén stejně jako cesty a dvory,
takže navazuje a každé vylepšení cest se projeví i tady. Z vygenerované hlíny zůstává jen to, co leží mezi zdmi
stavby (klenba průchodu, podlaha přístřešku). `?zemsceny` ukáže původní hlínu z obrázku pro srovnání.
JSON scény nese i půdorys (`tiles`, `mask`, `door`), v němž blokuje jen to, co stojí na zemi (objemy se `z > 0`
ne), takže průchod pod patrem zůstává volný. Hotové scény: `chalupa-dvur`, `kovarna-dvur` (otevřený přístřešek
s výhní) a `brana` (dva domy, nad uličkou místnost na kamenném překladu, v průchodu tmavá klenba z hlíny).
Brána stojí na severu vesnice přes uličku k dřevorubcům. Na scény stačí denoise 0,4–0,45, jinak se věci posunou.
`mlyn` (vodní kolo čelem k nám, složené z plátků s lopatkami a nábojem; přístavek musí být nižší než kolo,
jinak ho zakryje střecha) stojí u potoka místo kamenného domu, voda scény se na řece nekreslí (`genHouse`).
`kaple` (bílá kaple štítem k silnici, dřevěná zvonice nad hřebenem, hřbitůvek se zídkou, kříži a náhrobky) stojí
na západě u silnice; hřbitov a zvonice jsou neprůchozí, kříže a náhrobky jsou samostatné věci.
**Rozdělená scéna – generátor nekreslí zem** (rozhodnutí uživatele 2. 12. 2026): hlína generovaná s budovou
dělala víc potíží, než přinesla (pokaždé jiný odstín, světlé prahy, díry, stín jako obdélník). `scripts/vzory-budov.ts`
proto ke každé scéně píše i `<scéna>-stavba.png` (jen objemy `dum`, vykreslené zvlášť, aby za sudem nic nechybělo,
a zarovnané na plátno scény) a `<scéna>-veci.png` (jen předměty, vyříznuté z vykreslené scény). Generátor dostane
každou zvlášť; dvůr a podlaha pod přístřeškem jsou jen skupina `zem` šablony a kreslí je terén hry. Ve hře
`<scéna>-k2.json` s `"split": { "veci": …, "vzor": … }` (načte `cutSplit`), obrázky `-k2.png` (stavba), `-k2-veci.png`,
`-k2-vzor.png` (šablona scény, z ní světlo a stín hlíny pod střechou) a `-k2-skupiny.png`.

**Sockety scén a atmosféra** (`src/game/Ambience.ts`, ukázka `?time=19.5`, `?time=22`): JSON nese `objects`
(skupina → druh věci z `src/world/objects.ts`, s níž hráč umí zacházet klávesou E), `chimneys` (z nich jde kouř),
`glows` (výheň: mihotavá záře, jiskry, v noci světlo) a `windows` `[x, y, š, v]` v px obrázku (po setmění se
rozsvítí tmavé sklo uvnitř obdélníku, rámy zůstanou). Komíny a výhně ze šablony sedí, **okna ne**: generátor je
často přesune (kovárna dostala okno do štítu místo dvou v přízemí). Proto mají `*-k1.json` okna vyznačená ručně
podle obrázku (`"windowsFrom": "obrazek"`); po novém vygenerování obrázku je potřeba je vyznačit znovu (pomůže
mřížka přes obrázek). Přes den táhnou krajem stíny mraků, večer a v noci svět ztmavne vrstvou barvy hodiny
(násobení) a světla se přičítají nad ní, stejně ve WebGL i v Canvasu.
Patrové domy (kamenné přízemí, hrázděné patro): `base`, `jetty` ve `SPECS` (`patrovy-dum`, `kamenny-dum`).
Nevycházet z `dum-gen12` (má proužek boční stěny) ani z `scripts/predni_vzory.py` (čelní pohled z výšky očí).

## Šablona zadání pro generátor obrázků (anglicky, generátory jí rozumějí nejlépe)

```
Pixel art sprite of a small medieval timber-framed cottage with a thatched roof, gable end facing the viewer,
for a 2D top-down RPG with 32x32 px tiles, in the style of dark realistic medieval pixel art
(muted earthy colours, deep shadows, weathered materials). Three-quarter top-down oblique view from the south:
vertical edges stay vertical, no vanishing point, we see the front wall and both roof slopes from above,
the side walls are not visible. Light from the upper left: left roof slope lit, right slope in shadow,
deep shade under the eaves. Details: whitewashed lime plaster between dark oak beams, stone plinth,
one leaded window with open shutters and a flower box, a plank door with iron strap hinges under a small
pent roof, stone chimney on the shaded slope, moss on the lower thatch, worn plaster at the foot of the wall.
Crisp pixels, no anti-aliasing, no gradients, no text, no ground, no cast shadow, single object centred
on a flat solid magenta #FF00FF background.
```

Pro další assety stačí vyměnit popis objektu. Zachovejte perspektivu, světlo, styl a pozadí.

## Šablona: povrch

Bezešvé textury terénu 128 × 128 px (4 × 4 dlaždice), jen v barvách ramp svého materiálu
(`src/gfx/hd/palette.ts`), aby na nich fungovalo stínování terénu posunem po rampě.
Generátor: `python scripts/comfy_variants.py --kind zem --material trava|hlina|cesta|dlazba`
(popis materiálu je ve skriptu, `MATERIALS`; vlastní `--subject` a `--details` ho nahradí).

Pozor: slova „tiles“, „tileable“ nebo „32x32“ v zadání vedou model ke kreslení mřížky. Bezešvost
zajišťuje generátor (dlaždicový model), zadání má popisovat jen povrch.

```
Pixel art texture of short meadow grass, for a dark realistic medieval RPG (muted earthy colours, deep
shadows, weathered materials), a patch of ground seen from above at a steep angle from the south: round
things look slightly flattened vertically, no horizon, the ground fills the whole picture edge to edge.
Light from the upper left: small highlights on the upper left of every stone and clump, shade on the
lower right. Details: two calm tones in large soft patches, tufts of taller blades, clover leaves in small
islands. Natural irregular placement like real ground, detail in small clusters of 2 to 5 pixels with calm
areas between them, no random pixel noise, no squares, no checkerboard, no objects, no buildings,
no cast shadows. Crisp pixels, no anti-aliasing, no gradients, no text, even overall brightness.
```

## Šablona: budova

Budovy, ploty, branky a drobné stavby vesnice. Vzorem je stavba vykreslená hrou ze 3D modelu
(ukázková scéna, uloženo do `mapa/zdroje/vzory/budovy/`). Generátor ji jen přemaluje (síla 0,35–0,45),
výsledek si nechá přesný obrys vzoru (stejný rozměr i kotva), takže sedí na půdorys, dveře a rozdělení
na část za postavou a před ní. Popisy podle druhu stavby jsou ve skriptu (`BUILDINGS`).
`python scripts/comfy_variants.py --kind budova --material house --ref mapa/zdroje/vzory/budovy/budova-01-house.png`

```
Pixel art sprite of a medieval village house, for a 2D top-down RPG, in the style of dark realistic medieval
pixel art (muted earthy colours, deep shadows, weathered materials). Three-quarter top-down oblique view from
the south: vertical edges stay vertical, no vanishing point, we see the front wall and the roof from above.
Light from the upper left: lit left and upper faces, the right side and the eaves in deep cool shade.
Details: weathered materials as in the picture. Crisp pixels, no anti-aliasing, no gradients, no text,
no ground, no cast shadow, single object centred on a flat solid magenta #FF00FF background.
```

## Šablona: porost

Keře, kapradí, rákos, kameny a pařezy na plátně 64 × 64, kotva = pata. Generátor je jen jemně dokreslí
z kreslených vzorů (`npx vite-node scripts/vzory-stromu.ts`):
`python scripts/comfy_variants.py --kind porost --material ker|kapradi|rakos|kamen|parez`
(popisy jsou ve skriptu, `PLANTS`).

```
Pixel art sprite of a low dense hazel bush, for a 2D top-down RPG, in the style of dark realistic medieval
pixel art (muted earthy colours, deep shadows, weathered materials). Three-quarter top-down oblique view
from the south: we see it from the side and a little from above, its foot at the bottom of the picture.
Light from the upper left: upper left masses lit, lower right in deep shade. Details: round masses of small
leaves lit on the upper left, dark gaps between the masses. Crisp pixels, no anti-aliasing, no gradients,
no text, no ground, no grass, no cast shadow, single object centred on a flat solid magenta #FF00FF background.
```

## Šablona: strom

Strom: koruna 60–76 px, výška 90–120 px (2–2,7× postava), kotva = pata kmene. Stín na zem kreslí hra.
Generátor: `python scripts/comfy_variants.py --kind strom` (bříza, smrk: `--subject`, `--details`).

```
Pixel art sprite of a single old oak tree with a short thick trunk, a root flare and crooked limbs,
for a 2D top-down RPG with 32x32 px tiles, in the style of dark realistic medieval pixel art
(muted earthy colours, deep shadows, weathered materials). Three-quarter top-down oblique view from the south:
the trunk stands vertical, we see the tree from the side and a little from above, the foot of the trunk
at the bottom of the picture. Light from the upper left: upper left leaf masses lit, lower right masses
in deep shade, dark gaps between the masses. Details: a broad uneven crown built from big clumps of leaves
at the ends of the limbs, branches showing through the gaps, rough grey-brown bark with vertical furrows,
small leaf clusters sticking out of the crown edge. Crisp pixels, no anti-aliasing, no gradients, no text,
no ground, no grass, no cast shadow, single object centred on a flat solid magenta #FF00FF background.
```

## Měřítko a kontrola

- Postava hráče je 24 × 44 px, 1 m ≈ 24 px na výšku. Dveře musí být vyšší než postava (aspoň 48 px).
- Dům v testu: zdi 132 px široké, celek s přesahy asi 156 px, plátno 202 × 264 px, kotva (101, 256).
  Přesné zadání pro kreslíře je v `docs/specifikace-dum.md`.
- Výtvarná pravidla (světlo, perspektiva, obrysy, paleta) jsou v `docs/styl-32.md`. Platí i pro externí assety.
- Generované obrázky mívají nestejně velké „pixely“, vyhlazené hrany a nesourodé světlo. Proto import
  a kontrola ve hře před dalším assetem.
- **Licence:** před použitím ověřit podmínky generátoru obrázků pro komerční použití a zdroj uchovat.
