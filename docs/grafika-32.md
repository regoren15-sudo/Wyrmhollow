# Grafika 32×32 (varianta A)

Stoneshard slouží jako reference pro perspektivu, proporce a míru detailu, ne jako předloha ke kopírování.

## Rozhodnuto

| | |
|---|---|
| Logická dlaždice | 16×16 jednotek (`UNITS`, `src/world/space.ts`), beze změny |
| Grafická dlaždice | 32×32 px (`ART = 2` obrazové body na jednotku, `src/gfx/scale.ts`) |
| Postava | asi 24×44 px (22 jednotek vysoká) |
| Rámec animace | 64×64 px, větší podle potřeby (zvířata, nestvůry) |
| Pohyb | volný a plynulý: poloha je desetinné číslo v dlaždicích, libovolný směr (`moveBody`) |
| Logika | počítá v dlaždicích a jednotkách, nikdy v obrazových bodech; rozlišení grafiky je jen `ART` |

## Souřadnice

- **Svět** (`src/world/`): dlaždice jako celá čísla (mřížka terénu, kolize), polohy postav jako `WPos`
  s desetinnými dlaždicemi (bod chodidel). `canStand` a `moveBody` řeší kolize tělem o poloměru
  `PERSON` a klouzání podél překážek.
- **Grafika**: `toPx(t)` převádí dlaždice na obrazové body (`t * 16 * ART`), `fromPx` obráceně.
  Hra dnes běží s `ART = 1`; ukázka a budoucí hra s `ART = 2`.
- 3D modely budov (`arch.ts`) jsou v logických jednotkách a `renderModel(m, ART)` je vykreslí
  v libovolném měřítku. Při `ART = 2` přidá materiálům detaily (hrany cihel, kresba dřeva, tašky)
  a dveře a okna kreslí po bodech. Při `ART = 1` je výstup beze změny.

## Proporce

Nic se nezvětšuje jedním koeficientem. Rozměry jsou v předvolbách `CLASSIC` (současná hra)
a `PROPORTIONS_A` (postava 22 jednotek) v `src/world/arch.ts`. Vybírají se `setProportions()`.

| Prvek | Klasické | A | Proč |
|---|---|---|---|
| postava | 16 | 22 | základ |
| dveře | 9×16 | 13×26 | postava jimi projde s rezervou (1,18× její výšky) |
| okno | 6×8 | 8×11 | parapet ve výšce pasu (9) |
| podlaží | 20 | 30 | strop nad hlavou, ne o kus výš |
| dům | 34–40 | 56–66 | místnosti, ne kulisa; dům je ~2,5× výška postavy |
| plot | 10,5 | 15 | po pás až hrudník |
| studna, sudy, bedny, stůl | | o 20–40 % větší | sedí k ruce a pasu, ne k dlaždici |

Ještě zbývá doladit: stodola, stáj, kaple, strážnice, hrad, pila a ostatní drobné objekty.
Cesty: hlavní cesta 2 dlaždice (64 px, víc než dvě postavy vedle sebe), stezky 1 dlaždice.
Stromy: koruna 60–76 px, výška 90–120 px (2–2,7× postava).

## Postavy, zvířata, nestvůry: obrázkové sprity

Prostředí, budovy a terén se kreslí v kódu. Živé bytosti jsou obrázky se snímky (spritesheety)
po vrstvách: tělo, boty, zbroj, plášť, pokrývka hlavy, zbraň, štít. Formát je v `src/gfx/sheets.ts`.

Složka postavy (např. `public/assets/postavy/poutnik/`):

```
postava.json      { format: 1, name, art: 2, figure: [24, 44], layers: { body: "body.json", ... }, wear: [...] }
body.json         jedna vrstva
body.png          její snímky
...
```

Vrstva (`LayerSheet`):

```json
{
  "format": 1, "image": "body.png", "frame": [64, 64], "anchor": [32, 58],
  "dirs": 4, "slot": "body",
  "animations": { "idle": { "row": 0, "frames": 4, "fps": 4 }, "walk": { "row": 4, "frames": 8, "fps": 10 } },
  "z": { "default": 10 }
}
```

- `anchor` je bod chodidel ve snímku (tím se postava staví na svou polohu ve světě).
- `dirs`: `8` (s, sw, w, nw, n, ne, e, se), `4` (s, w, n, e) nebo `"mirror-e"` (s, w, n; východ = zrcadlený západ).
  Každá animace má jeden řádek na směr v tomto pořadí, snímky zleva doprava.
- `slot` říká, co vrstva nahrazuje (helma a kápě sdílí `head`).
- `z` určuje pořadí vrstev podle směru (štít vpředu, když jde postava doleva, plášť vpředu, když jde nahoru).
- Všechny vrstvy jedné postavy mají stejný rámec, kotvu, animace a směry.

**Import vlastních assetů:** nakreslit listy v libovolném editoru (Aseprite apod.), přidat k nim JSON
a zapsat je do `postava.json`. Renderer (`src/game/LayeredActor.ts`) se nemění. Test
`tests/sheets.test.ts` ověří rozměry listů (`checkSheet`). Ukázková postava se generuje skriptem
`npx vite-node scripts/postava.ts`, ale jde stejnou cestou jako cizí obrázky.

## Ukázková scéna

`npx vite` → `/nastroje/ukazka32.html` (`?lang=cs|en`, `?time=18`, `?canvas`, `?nograde`).
Kousek vesnice ve 32×32 s proporcemi A, vrstvenou postavou a volným pohybem:
WASD nebo šipky, Shift = běh, klik nebo klepnutí = jdi sem; 1 kápě/helma, 2 štít, 3 meč, 4 plášť, 5 zbroj, G barvy.
Uložená mapa ani hra se tím nemění.

## Další kroky (až po schválení ukázky)

1. Doladit proporce A u ostatních budov a předmětů.
2. Terén, příroda a pole ve 2× (pokračování `src/gfx/hd/`).
3. Hra na `ART = 2` s plynulým pohybem hráče a NPC.
4. Nové zapečení světa.

Návrat: větev `zaloha/pred-32px` je hra před začátkem přechodu. Dokud se nezmění `ART` ve hře,
`main` hraje stejně jako ona.
