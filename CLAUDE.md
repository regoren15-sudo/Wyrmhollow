# Wyrmhollow – poznámky pro Claude

- Uživatel komunikuje česky; hra je dvojjazyčná (cs + en) – nové texty vždy do `src/i18n.ts` v obou jazycích.
- Stack: TypeScript + Phaser 3.90 + Vite, testy ve Vitest. Před commitem: `npm test && npm run build`.
- `src/world/` musí zůstat bez závislosti na Phaseru/DOM (plánovaná kooperace se serverovou logikou).
- Grafika se kreslí v kódu (`src/gfx/`), styl: dlaždice 16×16, 1px tmavý obrys (#14101c), stínování světlo zleva nahoře. Referenční návrh: `navrhy/mapa_v2.png`.
- Svět musí být deterministický podle seedu (žádné Math.random v generátoru).
- Plán etap a rozhodnutí: `docs/navrh-hry.md`.
