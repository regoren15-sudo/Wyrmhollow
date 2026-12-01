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

## Měřítko a kontrola

- Postava hráče je 24 × 44 px, 1 m ≈ 24 px na výšku. Dveře musí být vyšší než postava (aspoň 48 px).
- Dům v testu: zdi 132 px široké, celek s přesahy asi 156 px, plátno 202 × 264 px, kotva (101, 256).
  Přesné zadání pro kreslíře je v `docs/specifikace-dum.md`.
- Výtvarná pravidla (světlo, perspektiva, obrysy, paleta) jsou v `docs/styl-32.md`. Platí i pro externí assety.
- Generované obrázky mívají nestejně velké „pixely“, vyhlazené hrany a nesourodé světlo. Proto import
  a kontrola ve hře před dalším assetem.
- **Licence:** před použitím ověřit podmínky generátoru obrázků pro komerční použití a zdroj uchovat.
