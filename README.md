# Wyrmhollow

2D pixel art RPG s tahovými souboji, které se hraje v prohlížeči na PC i na telefonu.
Svět je procedurálně generovaný kontinent, každé „semínko“ (seed) vytvoří jiný svět.

**Hrát:** https://regoren15-sudo.github.io/Wyrmhollow/ (po zapnutí GitHub Pages, viz níže)

## Ovládání
- PC: šipky / WASD (Shift = běh), nebo klikni na místo na mapě. `M` otevře mapu světa.
- Telefon: šipky na obrazovce (tlačítko Běh), nebo klepni na místo na mapě. Klepnutí na minimapu otevře mapu světa.
- Parametry v adrese: `?seed=123` (konkrétní svět), `?lang=en` / `?lang=cs`.

## Vývoj
```bash
npm install
npm run dev      # vývojový server na http://localhost:5173
npm test         # testy generátoru světa
npm run build    # produkční build do dist/
```

## Struktura
- `src/world/`: generátor světa, šum, hledání cesty. Čistá logika bez Phaseru (poběží i na serveru pro kooperaci).
- `src/gfx/`: veškerá pixel art grafika kreslená v kódu (dlaždice, stromy, hory, hrdina).
- `src/game/`: Phaser scény (svět, pohyb, kamera).
- `src/ui/`: HTML rozhraní (panel, minimapa, mapa světa, ovládací kříž).
- `docs/navrh-hry.md`: návrh hry a etapy.
- `navrhy/`: obrázky návrhů, `nastroje/`: pomocné skripty (`npx vite` + `/nastroje/gallery.html` = galerie všech budov).

Font Pixelify Sans je pod licencí SIL Open Font License.
