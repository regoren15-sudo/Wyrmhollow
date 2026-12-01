# Wyrmhollow – poznámky pro Claude

- Uživatel komunikuje česky; hra je dvojjazyčná (cs + en) – nové texty vždy do `src/i18n.ts` v obou jazycích.
- Stack: TypeScript + Phaser 3.90 + Vite, testy ve Vitest. Před commitem: `npm test && npm run build`.
- `src/world/` musí zůstat bez závislosti na Phaseru/DOM (plánovaná kooperace se serverovou logikou).
- Grafika se kreslí v kódu (`src/gfx/`), styl: dlaždice 16×16, 1px tmavý obrys (#14101c), stínování světlo zleva nahoře. Referenční návrh: `navrhy/mapa_v2.png`.
- Svět musí být deterministický podle seedu (žádné Math.random v generátoru).
- Plán etap a rozhodnutí: `docs/navrh-hry.md`.
- Vykreslování: Phaser 3 WebGL (pixel-perfect kamera: celočíselný zoom, posun po obrazových bodech, `renderRoundPixels`),
  barevné doladění shaderem `src/game/GradeFX.ts` (jen WebGL, při pomalém zařízení se samo vypne).
  Canvas 2D fallback musí fungovat: testuj s `?canvas`; `?nograde` vypne shader, `?grade` vynutí.
- Architektura: budovy (domy, obchody, kovárny, stodoly, stáje, kaple, strážnice, pily, hrady) jsou parametrické
  3D modely (`src/world/arch.ts`: objemy, střechy, otvory, natočení, půdorysná maska, dveře) vykreslované
  softwarovým rasterizérem do pixel artu (`src/gfx/render3d.ts`). Nikdy neotáčet hotové sprity Phaserem.
  Náhled: `npx vite` → `/nastroje/arch.html?n=24&scale=2` (`&castle` pro hrady); pole a ploty `/nastroje/pole.html`.
- **Trvalý svět:** hra hraje uloženou mapu `public/world/` (manifest, places, chunky 64×64, overview.png), ne generátor.
  Generátor je nástroj autora: `npm run bake -- --seed 42 --force` přepíše celou mapu (bez `--force` odmítne).
  Mapa je zdroj pravdy – neměň ji omylem; změny generátoru se do hry dostanou až novým zapečením.
  Formát, ID, migrace a stav hráčů: `src/world/store/` a `docs/trvaly-svet.md`. `?seed=N` = vývojářský náhled
  generátoru, `?mainpaint` = kreslení v hlavním vlákně. Po změně formátu: zvýšit verzi + migrace v `migrate.ts`.
- Údržba mapy: `npm run farms` přestaví zemědělskou krajinu sídel (pole, zahrady, pastviny, sady, ploty); `npm run orient` natočí drobné objekty uložené mapy (zachová ID, přeskočí zamčené a ručně upravené).
- **Editor světa** (vývojářský nástroj, jen `npx vite` → `/nastroje/editor.html`, není v buildu): `src/editor/`,
  logika úprav `src/world/edit/` (bez Phaseru/DOM), ukládání `scripts/editor-api.ts` (vite plugin jen pro serve).
  Pracovní mapa `mapa/pracovni/`, zálohy `mapa/zalohy/`, publikace do `public/world/`. Návod a plán: `docs/editor.md`.
  Každá úprava = ChangeSet přes Draft (Undo/Redo, náhled generátorů); objekty neměnit na místě, vždy kopie se stejným uid.
  Nové generátory přidávat do `src/world/edit/generators.ts` (parametry, zámky, náhled).
- **Přechod na 32×32** (varianta A, reference Stoneshard): logika v dlaždicích/jednotkách (`src/world/space.ts`, volný pohyb `moveBody`),
  grafika přes `ART` (`src/gfx/scale.ts`, `toPx`/`fromPx`; hra zatím `ART = 1`). Proporce `CLASSIC` / `PROPORTIONS_A` v `arch.ts`
  (nezvětšovat plošně, každý prvek k postavě 22 jednotek). Postavy a bytosti = vrstvené spritesheety (`src/gfx/sheets.ts`,
  `src/game/LayeredActor.ts`, assety `public/assets/postavy/`). Výtvarný styl 32 px: jedna paleta `src/gfx/hd/palette.ts` (snap, palRamp), terén `hd/ground.ts`, vegetace `hd/flora.ts`,
  materiály budov pro 32 px `swatchFor` (16 px hra beze změny). Ukázka `/nastroje/ukazka32.html`. Podrobnosti: `docs/grafika-32.md`.
  **Výtvarná pravidla pro všechny nové assety: `docs/styl-32.md`** (perspektiva, světlo, paleta, obrysy, detail ve shlucích, materiály, vegetace, postavy).
  Svět nepřegenerovávat, dokud uživatel neschválí ukázku. Záloha hry před přechodem: větev `zaloha/pred-32px`.
- **Grafika od teď externě** (rozhodnutí uživatele): Claude dál nepřekresluje grafiku kódem, ale řeší mechaniky, generování,
  rozmístění, kolize, animace a import. Assety dodává uživatel (generování obrázků) nebo kreslíř.
  Import: `python3 scripts/import_sprite.py zdroj.png cíl.png --width W --canvas WxH --anchor x,y`
  (odstraní pozadí, zmenší, převede do palety, obrys, kotva). Zdroje do `mapa/zdroje/`. Postup a šablona zadání: `docs/obrazove-assety.md`.
  Srovnávací scéna `/nastroje/dum32.html`: parcela 2 načte `public/assets/test/dum-ext.png`.
- **Interaktivní budovy a předměty (návrh, čeká na rozhodnutí):** architektura `docs/interaktivni-objekty.md`
  (definice → instance → stav → zobrazení, interiéry na stejné mapě se skrýváním střech, hranové stěny, světelná mapa,
  rozdílové ukládání), technická specifikace assetů `docs/specifikace-assetu.md` (vrstvy budov, sockety, manifesty, stavy).
