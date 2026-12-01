# Trvalý svět Wyrmhollow

Od revize mapy 1 hraje hra jeden trvalý svět, který je pro všechny hráče stejný. Procedurální generátor
zůstává, ale je to **nástroj autora**: navrhne základ, ten se uloží a dál se upravuje. Hra už svět
negeneruje (výjimka: vývojářský režim `?seed=N`).

## Vrstvy dat

| Vrstva | Kde | Kdo ji mění | Obsah |
|---|---|---|---|
| **Statická mapa** | `public/world/` (v gitu) | autor (generátor, editor) | terén, biomy, cesty, budovy, místa, NPC rozmístěná ručně |
| **Stav světa** (`WorldState`) | později server / úložiště | hra během hraní | změny objektů (otevřená truhla, spálený dům), čas |
| **Postup hráče** (`PlayerSave`) | později účet / úložiště | hra | pozice, objevená místa, (později inventář, úkoly) |

Stav světa i uložená hra odkazují na mapu **jen přes stabilní ID** a pamatují si revizi mapy. Úprava
mapy je proto nerozbije. Odkaz na smazaný obsah se nahlásí (`danglingRefs`) a hra ho přeskočí.

## Soubory mapy

```
public/world/
  manifest.json          formát, ID světa, revize obsahu, čítače ID, hash každého souboru, zamčené oblasti
  places.json            celoplošný obsah: království, regiony, místa (města, hrady, tábory…), cesty, start
  chunks/<cx>_<cy>.json  64×64 dlaždic: vrstvy terénu + budovy, kůly opevnění, NPC ukotvené v chunku
  overview.png           obrázek mapy pro HUD (aby nebylo nutné načíst všechny chunky)
```

- **JSON v kanonickém tvaru** (seřazené klíče, bez mezer): stejný obsah dá vždy stejný text, takže
  git ukazuje jen skutečné změny a hash je stabilní.
- **Vrstvy terénu** (`biome, deco, level, ramp, paving, solid, region`) jsou kódované `rle8` (běhy hodnot,
  base64), výška `elevation` jako `u16` (přesnost 1/65535). Každý kodek má v datech prefix, takže lze
  později přidat další bez změny starých souborů.
- **Kontrola integrity:** manifest drží hash každého souboru. Poškozený nebo nesourodý soubor se
  odmítne, místo aby se tiše načetl špatně.
- **Velikost:** svět 1024×1024 dlaždic = 256 chunků, celkem asi 5 MB (GitHub Pages je posílá
  komprimované). Hráč stahuje jen chunky ve svém okolí.

## Stabilní ID

Tvar `<prefix>-<číslo v base36>`, například `ob-01a3`. Prefixy:

| Prefix | Druh |
|---|---|
| `kr` | království |
| `rg` | region |
| `pl` | místo (město, hrad, tábor, památka) |
| `ob` | objekt (budova, stánek, studna…) |
| `cs` | cesta |
| `np` | ručně umístěné NPC |
| `zm` | zamčená oblast |

- ID se přidělí jednou a **nikdy se nemění ani znovu nepoužije**: čítače v manifestu jen rostou.
- Nový obsah dostane další číslo. Smazané ID zůstane volné navždy.
- Pořadí čísel u objektů je zároveň pořadí kreslení (stejné jako při generování).
- Vesničané, kteří se jen procházejí, zůstávají generovaní za běhu. Postavy s rolí (obchodníci, zadavatelé
  úkolů) dostanou záznam `NpcRecord` s ID.

## Verze a migrace

- Každý dokument má `format`. Když se formát změní, zvýší se konstanta (`MAP_FORMAT`,
  `WORLD_STATE_FORMAT`, `PLAYER_SAVE_FORMAT`) a do `src/world/store/migrate.ts` přibude krok
  *z verze n na n+1*.
- Staré soubory se při načtení převedou krok po kroku. Soubor novější než hra se odmítne.
- `revision` v manifestu je revize **obsahu**: zvýší se jen při skutečné změně. Každý chunk si pamatuje
  revizi, ve které se naposledy změnil.

## Rozšiřování světa

- `bounds` v manifestu udává pokrytou oblast v chuncích. Formát dovoluje i záporné souřadnice, takže svět
  může růst na všechny strany, aniž by se změnily souřadnice existujícího obsahu. Hra zatím umí čtverec
  od 0,0. To je jediné místo, které se při rozšíření upraví.
- Království obsahují regiony (`kingdoms[].regions`). Nová království a regiony se přidávají jako nový
  obsah s novými ID.
- `locks` (zamčené oblasti) a `locked` u míst a objektů chrání ruční práci před regenerováním.

## Načítání ve hře

1. `main.ts` načte `manifest.json` a `places.json`. Vznikne „kostra“ světa: místa, regiony a cesty jsou
   známé, terén je prázdný (nenačtená dlaždice = hluboké moře, nedá se na ni vstoupit).
2. Před startem se načte okolí startu (±80 dlaždic). Za hry se okolí hrdiny dočítá průběžně (±96 dlaždic).
3. Vykreslovací worker čte stejné soubory nezávisle a každý chunk kreslí až ve chvíli, kdy má jeho data
   i okraj 24 dlaždic (budovy přesahují do sousedů).
4. Vesnice ožije, až je v paměti celá její oblast. Prostorové indexy kreslení se po načtení přestaví.

Zdrojový kód: `src/world/store/`. Je bez Phaseru a DOM, aby šel spustit i na herním serveru.

## Nástroje

- `npm run bake -- --seed 42 [--force]` vygeneruje svět a uloží ho jako mapu. Přes existující mapu
  odmítne zapisovat bez `--force`, protože mapa je teď zdroj pravdy. Pokračuje v čítačích ID a revizích.
- `?seed=N` ve hře: vývojářský náhled generátoru (svět jen v paměti, nic se neukládá).
- `?mainpaint`: kreslení v hlavním vlákně (testuje cestu pro prohlížeče bez OffscreenCanvas).

## Plán editoru (další etapy)

Editor bude samostatná stránka (`nastroje/editor.html`) se stejným rendererem (Phaser, WebGL, Pix,
3D budovy, osvětlení). Pracuje nad týmž `WorldStream` a ukládá přes `bakeWorld`, který vrací jen změněné
chunky.

1. **Jádro úprav:** každá úprava je příkaz (`apply` / `revert`) nad daty mapy. Z toho plyne Undo/Redo
   i náhled: příkaz se provede do kopie dotčených chunků a potvrdí se až po schválení.
2. **Výběr a objekty:** umístit, posunout, otočit (po 15°, model se přepočítá), smazat. U generovaných
   budov upravit parametry (druh, velikost, půdorys, materiály) a vygenerovat znovu se stejným ID.
3. **Terén:** štětce pro biom, výšku, srázy, schody. Kreslení cest a řek jako křivek (cesty už jsou
   křivky v `places.json`).
4. **Generování v oblasti:** vesnice, hrad nebo tábor do vybraného obdélníku. „Regenerovat oblast“
   přepíše jen nezamčené objekty a oblasti mimo `locks`. Nové objekty dostanou nová ID.
5. **Kontroly:** kolize (překryv masek budov), průchodnost (dveře → cesta, brána tábora → oheň, propojení
   míst cestou) a hlášení odkazů na smazaný obsah.
6. **Ukládání:** zápis změněných chunků s novou revizí, automatická záloha předchozí revize, načtení
   libovolné revize.

## Kooperace (výhled)

Server drží statickou mapu (stejné soubory) a jeden `WorldState`. Hráči mají své `PlayerSave`.
Všechny odkazy jdou přes ID, chunky se posílají stejně jako dnes ze souborů a logika v `src/world/`
je bez závislosti na prohlížeči. Server tedy může použít tentýž kód.
