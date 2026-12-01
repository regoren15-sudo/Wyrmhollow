# Technická specifikace grafických assetů (32 px)

Závazné pro externí tvorbu: generování obrázků, kreslíř nebo Aseprite. Architektura, pro kterou
jsou assety určené: `docs/interaktivni-objekty.md`. Výtvarná pravidla: `docs/styl-32.md`.
Postup importu: `docs/obrazove-assety.md`.

## 1. Společné pro všechny assety

| | |
|---|---|
| Měřítko | dlaždice **32 × 32 px**; logicky 16 jednotek; postava 24 × 44 px (1 m ≈ 24 px na výšku) |
| Perspektiva | kosý pohled shora od jihu; svislé hrany svisle; hloubka země zkrácená **0,64**; žádný úběžník; boční (V/Z) stěny nejsou vidět |
| Světlo | zleva shora (severozápad); nasvícené levé a horní plochy; **bez vrženého stínu na zem** (hra ho kreslí sama); kontaktní ztmavnutí u paty smí být |
| Barvy | jen paleta hry (`src/gfx/hd/palette.ts`); díky tomu fungují barevné varianty (výměna ramp) a noční ztmavení |
| Obrys | 1 px tmavý selektivní (tmavší odstín sousední barvy), u vrstev jen na vnějším obrysu vrstvy |
| Soubor | PNG RGBA; alfa jen **0 nebo 255** (výjimka: `shadow.png`); bez vyhlazování a přechodů |
| Plátno | rozměry v násobcích 32 px; všechny vrstvy jednoho assetu **stejně velké a se stejnou kotvou** (přesně na sebe) |
| Kotva | bod plátna, který leží na **jihozápadním rohu půdorysu na úrovni země** (u postav a malých věcí bod chodidel) |
| Denní stav | kreslit za dne a se **zhasnutými** okny; svit je zvláštní vrstva `glow.png` |
| Zrcadlení | nepoužívá se (obrátilo by světlo); každé natočení se kreslí zvlášť |

Složka assetu: `public/assets/<kategorie>/<id>/` obsahuje `asset.json` (manifest) a PNG vrstvy nebo spritesheety.
Zdroje (velké obrázky, `.aseprite`) patří do `mapa/zdroje/<id>/`.

## 2. Budovy (skořepiny)

### Vrstvy (všechny na stejném plátně)

| Soubor | Obsah | Kdy je vidět |
|---|---|---|
| `roof.png` | celá střecha, štíty nad korunou zdí, komín, vikýře | venku; uvnitř zmizí |
| `facade.png` | jižní (přední) stěna celá: okna, dveřní otvor, podezdívka, přístřešky nad dveřmi | venku |
| `facade-cut.png` | jižní stěna seříznutá na **16 px** výšky s korunou zdi (pohled shora na tloušťku zdi), otvory dveří zachované | uvnitř |
| `interior-back.png` | vnitřní líc severní stěny (a vnitřní líce štítů) v plné výšce podlaží, s okny zevnitř | uvnitř |
| `floor.png` | podlaha interiéru v rozsahu půdorysu (nebo jen materiál a hra skládá dlaždice) | uvnitř |
| `glow.png` | jen svítící pixely: tabulky oken zvenku i zevnitř, lucerny | v noci a podle stavu |
| `shadow.png` *(volitelně)* | maska vrženého stínu (alfa 0–255), jinak ho spočítá hra z výšek | venku |

- Dveřní křídla, okenice, lucerny a znaky **nejsou** ve vrstvách budovy. Jsou to samostatné objekty v soketech.
  Ve fasádě zůstává jen otvor nebo rám.
- Boční stěny a jejich korunu kreslí hra z půdorysu. Nekreslete je.
- **Výšky:** podlaží 60 px (koruna zdi přízemí), dveřní otvor aspoň 26 × 48 px, parapet asi 20 px nad podlahou.

### Manifest budovy (`asset.json`)

```json
{
  "format": 1, "id": "chalupa-hrazdena-4x3", "kind": "building", "type": "cottage", "tags": ["obytna", "venkov"],
  "footprint": { "w": 4, "h": 3, "mask": ["####", "####", "####"] },
  "canvas": [192, 288], "anchor": [32, 272],
  "levels": [{ "z": 0, "height": 60 }],
  "layers": { "roof": "roof.png", "facade": "facade.png", "facadeCut": "facade-cut.png",
              "interiorBack": "interior-back.png", "floor": "floor.png", "glow": "glow.png" },
  "sockets": {
    "doors":   [{ "id": "vchod", "edge": "S", "tile": [2, 2], "width": 1, "accepts": ["dvere-1"] }],
    "windows": [{ "id": "o1", "edge": "S", "tile": [0, 2], "glowRect": [44, 214, 22, 18] }],
    "chimney": { "tile": [3, 0], "smoke": [150, 32] },
    "lights":  [{ "id": "lucerna", "tile": [2.9, 2.95], "z": 34, "accepts": ["lucerna-zed"] }],
    "attach":  [{ "id": "zapad", "edge": "W", "accepts": ["pristavek-drevnik"] }]
  },
  "interior": { "program": "cottage" },
  "variants": { "palette": ["dosky", "sindel"] }
}
```

- Souřadnice `tile` jsou v dlaždicích od severozápadního rohu půdorysu. Hrana `edge` je S/V/J/Z
  (`"S"` = sever, `"J"` = jih). Souřadnice `[x, y]` v `glowRect` a `smoke` jsou v pixelech plátna.
- `facadeCut` a `interiorBack` jsou povinné u budov, do kterých se dá vstoupit. Kulisy (např. hrad v dálce) je nemají.

## 3. Objekty se stavy (dveře, truhly, nábytek, stanice, lucerny)

### Spritesheet

- Snímky v mřížce, řádky = stavy nebo animace, sloupce = snímky. Rámec v násobcích 32 px (dveře 32 × 64, truhla 32 × 32,
  výheň 64 × 64). Kotva je u všech snímků stejná.
- Natočení: povinně **jih (čelem k nám)**, podle typu i **východ a západ**, sever jen pokud dává smysl.
  Každé natočení má vlastní sadu řádků.
- `glow` řádky pro svítící části (plamen, výheň) jsou na stejném listu nebo ve zvláštním souboru.

### Manifest objektu

```json
{
  "format": 1, "id": "truhla-kovana", "kind": "container",
  "footprint": { "w": 1, "h": 0.5 }, "collision": [[0.1, 0.05, 0.8, 0.4]],
  "sheet": "truhla.png", "frame": [32, 32], "anchor": [16, 28], "facings": ["S", "E", "W"],
  "states": {
    "closed":  { "row": 0, "frames": [0] },
    "opening": { "row": 0, "frames": [0, 1, 2, 3], "fps": 12, "then": "open" },
    "open":    { "row": 0, "frames": [3] },
    "closing": { "row": 0, "frames": [3, 2, 1, 0], "fps": 12, "then": "closed" },
    "broken":  { "row": 1, "frames": [0] }
  },
  "interact": [{ "id": "pred", "at": [0.5, 0.75], "facing": "N", "verbs": ["open", "close", "lock", "pick"], "users": "both" }],
  "lights": [], "save": ["state", "lock", "inventory", "condition"]
}
```

- **Dveře** (`kind: "door"`) leží na hraně: `edge`, šířka v dlaždicích, stavy `closed/opening/open/closing/locked`,
  kolize `blockEdge` jen v zavřených stavech, body `venku` a `uvnitř`.
- **Stanice** (`kind: "station"`): stavy `idle/working/cold`, animace ve `working`, `lights` se stavem
  (`"when": ["working"]`), body s `actorAnim` (`hammer`, `grind`, `cook`…).
- **Nábytek** (`kind: "furniture"`): `slots` u bodů (lavice pro 2), slovesa `sit/sleep/use`, `actorAnim`.
- **Okolní animace** (`kind: "ambient"`: mlýn, kouř, prapor): `animations.idle` s `fps`, nic se neukládá.
- **Světla** v manifestu: `{ "at": [x, y], "z": px, "radius": dlaždice, "colour": "#ffb060", "intensity": 0.8, "flicker": 0.15, "when": ["night"] }`.

## 4. Postavy a bytosti

Platí formát z `docs/grafika-32.md`: vrstvy, rámec 64 × 64 a kotva u chodidel (32, 58).
Pro interakce přibydou animace `sit`, `sleep`, `use`, `hammer`, `grind`, `open` v 8 (nebo aspoň 4) směrech.

## 5. Interiérová sada (modulární)

| Díl | Rozměr | Poznámka |
|---|---|---|
| podlahy | dlaždice 32 × 32, navazující | 4 až 8 variant na materiál: prkna, hlína, kámen |
| vnitřní stěna (líc) | 32 px široký úsek × 60 px | navazující vodorovně, varianty: s oknem, s výklenkem, s dveřním otvorem |
| koruna zdi | 32 px úsek, 8 px tloušťka (pohled shora) | rovně, roh, T-spoj, konec u dveří |
| nábytek | podle manifestu | postel, stůl, lavice, stolička, truhla, police, skříň, ohniště, pec, sud, vědro, kolébka |

Nábytek se umísťuje na mřížce **½ dlaždice** (16 px), proto jeho půdorys a kolize jsou v násobcích ½ dlaždice.

## 6. Kontrola před předáním

- Všechny vrstvy mají stejné plátno a kotvu a přesně na sebe navazují.
- Alfa je jen 0 nebo 255, barvy jen z palety, nikde vyhlazování.
- Fasáda bez zvenku vidět bočních stěn, světlo zleva, okna zhasnutá a svit zvlášť v `glow.png`.
- Měřítko sedí: dveře vyšší než postava, parapet v úrovni pasu.
- Manifest prochází kontrolou (`checkAsset`, bude v testech) a asset je vyzkoušený ve srovnávací scéně.
