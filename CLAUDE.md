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
  Náhled: `npx vite` → `/nastroje/arch.html?n=24&scale=2` (`&castle` pro hrady).
