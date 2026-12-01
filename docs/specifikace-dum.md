# Zadání: ručně kreslený sprite obytného domu (32 px)

Zadání pro externího pixel artistu. Sprite se vloží do srovnávací scény `nastroje/dum32.html` na parcelu 2,
vedle procedurálního domu (1) a kombinace geometrie s navrženými texturami (3). Všechny tři mají stejné
měřítko, perspektivu i světlo, takže je srovnání objektivní.

## Odevzdání

- `public/assets/test/dum-ext.png`: jeden obrázek, scéna ho po vložení načte sama.
- Volitelně zdrojový soubor (Aseprite `.aseprite` nebo vrstvené PNG): střecha zvlášť od zdí, kvůli pozdějšímu průhledu do interiéru.

## Plátno a kotva

| | |
|---|---|
| Rozměr plátna | **202 × 264 px** (včetně 1px obrysu) |
| Pozadí | plně průhledné; alfa jen 0 nebo 255, bez poloprůhlednosti a vyhlazování |
| Kotevní bod | **(35, 255)**: levý přední roh zdi na úrovni země; hra ho staví na hranu dlaždice |
| Půdorys zdí | 132 px široký (x 35–166), 70 px hluboký na obrazovce (y 185–255) |
| Měřítko | dlaždice 32 × 32 px; postava hráče 24 × 44 px (chodidla dole); dveře min. 26 × 48 px |

Celý dům musí být uvnitř plátna. Stín na zem nekreslete, hra ho přidá sama. Kontaktní ztmavnutí
u paty zdi kreslete.

## Perspektiva

- Kosý pohled shora od jihu (3/4). Svislé hrany zůstávají svislé, nic se nezužuje do dálky.
- Hloubka země je zkrácená poměrem **0,64**: 1 m do hloubky = 0,64 m na výšku obrazovky. Výšky jsou v plné délce.
- Vidíme jižní (přední) stěnu a obě plochy střechy shora. Boční (východní a západní) stěny nejsou vidět.
- Postava 1,8 m = 44 px, tedy 1 m ≈ 24 px na výšku.

## Dům (shodný s variantami 1 a 3)

- Malá obytná chalupa, štít obrácený k divákovi, hřeben vede do hloubky.
- Přízemí hrázděné (dubové trámy, vápenná omítka, výplet), kamenná podezdívka asi 7 px.
- Výška zdi 58 px. Vrchol štítu 128 px nad zemí. Střecha doškem, přesah po stranách asi 11 px,
  silný zaoblený okraj (svitek) na štítu.
- Vlevo okno asi 26 × 22 px: olověné tabulky, okenice, kamenný parapet, truhlík s květinami.
  Vpravo od středu dveře 26 × 48 px: prkna, kované panty, kruh, kamenný práh, stříška na konzolách.
- Kamenný komín na pravé (stinné) ploše střechy u hřebene.
- Opotřebení: mech na spodních řadách došků, opadaná omítka s výpletem, vlhko u paty zdi,
  okopaná pata dveří. Ne náhodný šum, ale konkrétní místa.

## Světlo a paleta

- Světlo zleva shora (severozápad). Levá plocha střechy je nasvícená, pravá ve stínu.
  Přední stěna je v polostínu, pod přesahem střechy a stříškou je hluboký stín.
- Výtvarný směr: **A – temný realismus** (reference kvality Stoneshard, ne předloha). Tlumené zemité tóny,
  stíny ke studené modrofialové, světla k okru, 1px tmavý selektivní obrys.
- Používejte jen barvy z palety hry (`src/gfx/hd/palette.ts`). Hra obrázek do palety přichytí.
  Hlavní rampy (od tmavé ke světlé):

| Materiál | Barvy |
|---|---|
| Došky (thatch) | `#3a2e25` `#50402c` `#685436` `#806940` `#987f4e` `#b09762` `#c6b07a` |
| Dřevo, trámy (wood) | `#241b1d` `#352623` `#483329` `#5d4230` `#74543a` `#8c6848` `#a4805c` |
| Omítka (plaster) | `#5c5452` `#746b63` `#8e8476` `#a69c89` `#bcb29c` `#cfc6af` |
| Kámen (stone) | `#26262f` `#36363f` `#48474e` `#5d5b5f` `#747070` `#8c8781` `#a6a094` `#c0baab` |
| Mech, zeleň (oak) | `#1c2824` `#263628` `#33462c` `#43582f` `#566a34` `#6c7c3a` `#868e44` `#a2a254` |
| Sklo (glass) | `#1a1e2c` `#283242` `#3e4e5e` `#6e848c` |
| Železo (iron) | `#22222a` `#363640` `#4e4e58` `#6c6c74` |
| Látka, okenice (cloth) | `#3c2628` `#5a322e` `#7a4234` `#965a40` |
| Obrys (ink) | `#14101c` `#201b26` `#2c2632` |

Barvy pro květiny a akcenty: `#b04c3e` (červená), `#e0d8c4` (bílá), `#d6b856` (žlutá).

## Kontrola

Otevřít `npx vite` → `/nastroje/dum32.html?zoom=1` a porovnat s parcelami 1 a 3 při herním zvětšení ×2
vedle postavy. Dveře musí být vyšší než postava a parapet ve výšce jejího pasu.
