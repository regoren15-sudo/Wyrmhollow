# Editor světa Wyrmhollow

Vývojářský nástroj pro tvorbu trvalého světa. Hlavní způsob tvorby je **parametrické procedurální generování**
s náhledem a potvrzením. Ruční úpravy slouží k opravám a doladění.

## Spuštění

```
npx vite
→ http://localhost:5173/nastroje/editor.html        (?lang=en anglicky, ?canvas bez WebGL)
```

Editor existuje jen ve vývojovém serveru. Do sestavené hry se nedostane: stránka ani její ukládací služba
nejsou součástí buildu, takže pro hráče není dostupný.

## Pracovní a publikovaná mapa

| Složka | Účel |
|---|---|
| `mapa/pracovni/` | pracovní mapa editoru; při prvním spuštění vznikne kopií publikované mapy (commitni ji, chceš-li uchovat rozpracovanou práci) |
| `mapa/zalohy/` | automatické zálohy před každým uložením, obnovením a publikací; drží se posledních 40, nezměněné soubory nezabírají místo (pevné odkazy) |
| `public/world/` | publikovaná mapa, kterou hraje hra |

- **Uložit** (Ctrl+S) zapíše jen změněné chunky, `places.json` a manifest s novou revizí. Každý soubor se
  nejdřív zapíše pod dočasným jménem a pak přejmenuje, manifest jde poslední. Server ověří hash každého
  souboru proti manifestu. Uložení z neaktuální revize (například z druhé záložky) odmítne.
- **Publikovat** sestaví ověřenou kopii vedle živé mapy, starou zazálohuje a obě složky prohodí. Hra stahuje
  soubory podle jejich hashe, takže se nikdy nesmíchají soubory z různých revizí.
- **Zálohy** (pravý panel) lze obnovit. Obnovený obsah dostane novou revizi a předchozí stav se nejdřív
  zazálohuje.

## Ovládání

| Akce | Ovládání |
|---|---|
| výběr | klik; Shift přidá nebo ubere; tažení v prázdnu = výběr rámečkem |
| přesun | tažení vybraných objektů; průhledný náhled je červený, pokud by objekt kolidoval |
| přichytávání k mřížce | G nebo tlačítko Mřížka; vypnuto = jemné posunutí o pixely (±8 px), kolize zůstává po dlaždicích |
| natočení | R / Shift+R po 15°, nebo posuvník ve vlastnostech (skutečné 3D natočení modelu) |
| parametry | pravý panel: styl, region, velikost, patra, půdorys, zdi, střecha, barvy, „Jiná varianta“ (stejné ID) |
| duplikovat / smazat | Ctrl+D / Delete |
| zamknout | L nebo tlačítko; zamčené objekty nejdou upravit a generátory je přeskočí |
| oblast | nástroj Oblast (A): tažením označ oblast pro generátor, zámek nebo kontrolu |
| knihovna | levý panel: budovy, předměty, příroda s náhledy ze stejného rendereru; klik = pokládání, Esc = konec |
| hledání | levý panel: místa a objekty podle názvu, druhu nebo ID; klik = skok |
| zoom | kolečko (1×–4× ostře po pixelech, pod 1× celkový pohled); Tab = detail / celek |
| posun mapy | pravé nebo prostřední tlačítko, mezerník + tažení, nebo nástroj Posun (H) |
| světlo | výběr hodiny: stíny a barevné ladění jako ve hře |
| Zpět / Znovu | Ctrl+Z / Ctrl+Y |
| hrát | P: hra se spustí přímo v editované mapě v místě kamery, Esc vrátí do editoru |

## Generátory

Generátory používají přímo kód generátoru světa (`poi.ts`, `generator.ts`). Ten zapisuje rovnou do světa;
`src/world/edit/capture.ts` zaznamená všechny změny, svět vrátí a změny přehraje jako běžnou vratnou úpravu.
Zásah do zamčeného objektu nebo oblasti odmítne celý, neúspěšné pokusy o umístění se vracejí.

Každý generátor má vlastní parametry. „Generovat náhled“ výsledek ukáže, ale nepotvrdí. „Jiná varianta“
zkusí další náhodné semínko. Potvrdit (Enter) nebo Zrušit (Esc). Během náhledu jsou ostatní úpravy
pozastavené. Zamčené objekty i oblasti zůstávají nedotčené.

| Generátor | Cíl | Parametry |
|---|---|---|
| **Sídlo, hrad, tábor** | oblast | druh (vesnice, přístav, hlavní město, hrad, tábor banditů), obživa vesnice, napojit na cesty; staví přímo kód generátoru světa (`poi.ts`): náves, domy, zahrady, pole, hradby, palisády, tábory; hledá rovné místo uvnitř oblasti |
| **Cesta** | vybraná budova nebo oblast | dosah; od dveří k nejbližší silnici, nebo z rohu do rohu oblasti; A* hledání a pokládání cest z generátoru (mosty, schody) |
| **Řeka** | oblast | z nejvyššího místa oblasti po spádu k vodě (`traceRiver` / `paintRiver` z generátoru); cesty dostanou mosty, budovy a zámky ji zastaví |
| **Terén** | oblast | tvar (pahorkatina, horské pásmo, nížina, plošina, jezero), síla, měkký okraj; biomy, srázy a porost se přepočtou pravidly generátoru (`biomeFor`, `computeLevels`, `decoPicker`), sídla a cesty zůstanou |
| **Biom** | oblast | les, louky, bažina, poušť, sníh, vrchovina nebo automaticky podle podnebí; přirozená hranice, porost podle generátoru |
| **Přestavba budov** | vybrané budovy nebo všechny v oblasti | region, styl, velikost, patra, střecha; poloha, natočení a ID zůstanou; nový návrh musí mít průchozí dveře, jinak zkusí jinou variantu |
| **Vegetace** | oblast | druh porostu (listnatý, jehličnatý, smíšený, březový háj, kvetoucí louka, křoviny), hustota, shlukování, rozmanitost, nahradit stávající, měkký okraj; respektuje biom (sníh, poušť, bažina, pláž), cesty a okolí dveří |

## Architektura

```
src/world/edit/      čistá logika bez prohlížeče (půjde použít i na serveru)
  changes.ts         ChangeSet (objekty a dlaždice před/po), Draft, History → Undo/Redo i náhledy
  ops.ts             přesun, natočení, přestavba, přidání, mazání; kolize (solid) se drží v souladu
  recipes.ts         recepty: parametry, ze kterých se objekt znovu vygeneruje (uloží se jako `gen`)
  checks.ts          průchodnost: dveře volné a napojené na cestu
  generators.ts      rozhraní Generator + generátory
src/editor/          prohlížečová část editoru
  Editor.ts          stav (výběr, historie, náhled, zámky, ukládání, publikace)
  EditorScene.ts     plocha ve Phaseru: chunky ze stejného rendereru jako hra, výběr, tažení, náhledy
  ui.ts              panely, knihovna, hledání, vlastnosti, klávesy
  main.ts            spuštění a herní režim (samostatná instance hry nad editovaným světem)
scripts/editor-api.ts  ukládací služba vývojového serveru (uložení, zálohy, publikace, obnova)
```

Vykreslování v editoru obstarává tentýž worker jako ve hře. Po každé změně dostane aktuální svět
a překreslí jen dotčené chunky.

## Plán dalších etap

1. **Štětce:** biom, vegetace, výška a srázy s nastavitelnou velikostí, hustotou a rozmanitostí (Undo po tazích
   už funguje u pokládání porostu).
2. **Cesty a řeky jako křivky:** kreslení, úprava bodů, automatické mosty a brody.
3. ~~Generátory sídel, terénu, biomů, cest a řek~~ (hotovo, etapa 2).
4. Další parametry sídel (velikost, počet domů, obchody) a zajímavá místa (ruiny, věže, svatyně).
5. **Regenerace oblasti:** přegenerování vybraného výřezu s napojením na okolí, přičemž zamčené zůstane.
6. **Úpravy terénu:** výšky, srázy, schody.
