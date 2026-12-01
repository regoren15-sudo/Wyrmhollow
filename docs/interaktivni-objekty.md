# Interaktivní budovy a předměty – architektura (návrh)

Stav: **návrh k rozhodnutí**, nic z toho zatím není implementováno. Technická specifikace grafiky je
v `docs/specifikace-assetu.md`. Platí rozdělení práce z `docs/obrazove-assety.md`: grafika je externí,
herní funkce, kolize, animace a rozmístění řeší kód. Grafika je jen „kůže“ nad daty.

## 1. Základní princip: data → stav → zobrazení

```
definice (JSON, verzované)  ──►  instance ve světě (uid, pozice, výchozí stav)  ──►  běhový stav (+ uložené změny)
        │                                     │                                        │
   manifest assetu                      generátor / editor                       zobrazení (Phaser)
   (vrstvy, snímky, sockety)            (procedurálně, deterministicky)          jen čte stav a kreslí
```

- **Definice objektu (ObjectDef)** popisuje druh věci: půdorys, kolize, stavy, interakční body,
  sockety, světla, animace a co se ukládá. Vzniká z manifestu assetu a herních pravidel.
  Obrázek nikdy neurčuje kolize ani funkci.
- **Instance** je konkrétní kus ve světě: `uid` (trvalé ID jako dnes u staveb), definice, pozice, natočení,
  varianta, výchozí stav, inventář a vlastník.
- **Běhový stav** je stavový automat instance (zavřeno/otevřeno, zhasnuto/svítí, pracuje, rozbito…).
  Uloženy jsou jen **rozdíly** proti výchozímu stavu světa (malé uložené pozice, viz kap. 9).
- **Zobrazení** (`src/game/objects/`) poslouchá změny stavu a přepíná vrstvy a snímky. Logika
  (`src/world/objects/`) zůstává bez Phaseru a DOM, aby šla později běžet na serveru.

## 2. Budovy: jak skládat grafiku

| Možnost | Popis | Výhody | Nevýhody |
|---|---|---|---|
| **A. Celé budovy jako ilustrace** | Každá budova je jeden obrázek rozdělený do vrstev | Nejvyšší výtvarná kvalita, snadné pro generování obrázků | Málo rozmanitosti, každá velikost je nový obrázek |
| **B. Modulární stavebnice** | Kusy stěn po dlaždicích, rohy, okna, dveře, kusy střech | Libovolné půdorysy, nekonečná rozmanitost | Kusy musí navazovat na pixel, střechy na libovolném půdorysu jsou v pixel artu velmi těžké, generátor obrázků navazující díly neudrží |
| **C. Typové skořepiny + moduly (doporučeno)** | Pro každý typ budovy pár velikostí jako ilustrace ve vrstvách; rozmanitost dávají vyměnitelné moduly v soketech (dveře, okna, komín, přístavek, štít, vývěsní znak, lucerny), materiálové a palety varianty a vybavení okolí; interiéry z modulární sady (podlahy, vnitřní stěny, nábytek) | Kvalita jako u A, rozmanitost blízko B, realistické pro generování obrázků | Sockety je nutné zadat od začátku |

**Doporučení: C.** Například chalupa 4×3, dlouhý dům 6×3, patrový dům 5×4, statek do L, kovárna,
hospoda, stodola, stáj, kaple. Každá ve 2–3 velikostech a 2–3 materiálech, k tomu moduly.
Stávající parametrické 3D modely (`arch.ts`) zůstanou jako **logická skořepina** (půdorys, výška,
dveře, okna, komín) a jako zástupná grafika, dokud nepřijde ilustrace. Manifest ilustrace musí
odpovídat skořepině svého typu.

## 3. Vstup do budov a pohyb uvnitř

| Možnost | Popis | Hodnocení |
|---|---|---|
| Samostatné mapy interiérů (teleport dveřmi) | Nejjednodušší | Neplynulé, odporuje zadání |
| **Interiér na stejné mapě, skrývání střechy (doporučeno)** | Budova má podlahu a vnitřní stěny přímo ve světě; když hráč vejde, střecha zmizí a přední stěna se sníží na řez | Plynulé, jako ve Stoneshardu |

Pravidla zobrazení (pohled od jihu, vidíme jižní stěny, viz `docs/styl-32.md` kap. 10):

- **Venku:** střecha a plná fasáda.
- **Uvnitř** (hráč je v půdorysu budovy, na stejném podlaží):
  - střecha se během ~150 ms zprůhlední do 0;
  - přední (jižní) fasáda se vymění za **řez** (nízká stěna s korunou zdi, výška ½ dlaždice);
  - zadní (severní) vnitřní stěna je vidět celá;
  - boční stěny se v tomto pohledu kreslí jen jako koruna zdi (tmavý pás se světlou hranou), generuje je kód z půdorysu.
- **Za budovou** (hráč je severně a budova ho zakrývá): střecha a fasáda zprůhlední na ~40 %
  (obrys postavy zůstane vidět). Volitelné, přepínatelné.
- **Sousední budovy** se nemění. Okna zvenku vždy ukazují jen fasádu.
- **Patra:** ve verzi 1 jen přízemí, data jsou ale připravená. Budova má `levels`, schody jsou interakční
  bod s přechodem a zobrazuje se jen podlaží, kde hráč je. Sklep je podlaží −1.

## 4. Kolize a stěny

Dnes je budova plně neprůchozí blok dlaždic. Pro interiéry je potřeba:

| Možnost | Popis | Hodnocení |
|---|---|---|
| Stěna = celá dlaždice | Bez změny pohybu | Dlaždice ≈ 1,3 m, takže zdi by byly nesmyslně tlusté a místnosti malé |
| **Stěny na hranách dlaždic (doporučeno)** | Každá dlaždice má příznaky stěn S/V/J/Z, dveře jsou objekty na hraně | Realistické tloušťky, místnosti sdílí zdi, snadné pro generátor i NPC |
| Volné polygony | Nejobecnější | Zbytečně složité |

Doporučeno: **hranové stěny + podmřížka pro nábytek**:
- nábytek se kreslí a koliduje na mřížce ½ dlaždice, tedy 8 jednotek;
- drobné kusy (stolička, vědro) mají vlastní malé obdélníkové kolize;
- `space.ts` (`canStand`, `moveBody`) se rozšíří o test hran a obdélníků. Rozhraní pohybu zůstane stejné.

## 5. Dveře, truhly, nábytek, pracovní stanice

Všechno je **objekt se stavovým automatem**, liší se jen definicí.

- **Dveře:**
  - stavy `closed / opening / open / closing / locked`;
  - zavřené blokují hranu, otevřené ji uvolní;
  - interakční body z obou stran, NPC je otevírají samy;
  - venkovní dveře jsou na jižní fasádě (viditelné) nebo na severní (viditelné zevnitř);
  - boční dveře mají jen otvor v koruně zdi a křídlo kreslí kód jako úzký pruh.
- **Truhly a nádoby:** stavy `closed / open / locked / broken`, inventář (`inventory` id), zámek (klíč nebo obtížnost)
  a loot tabulka se seedem (obsah vzniká až při prvním otevření, pak se ukládá).
- **Nábytek:**
  - interakční body s „místy“ (`slots`), například lavice pro 2, postel pro 1;
  - slovesa `sit / sleep / use`;
  - animace postavy podle bodu, například `sit`, `sleep`.
- **Pracovní stanice** (výheň, kovadlina, brus, ponk, stav, mlýnek):
  - stavy `idle / working / cold`;
  - vlastní animace ve stavu `working`, světlo a zvuk;
  - body pro obsluhu s animací postavy (`hammer`, `grind`…);
  - později recepty.
- **Animované objekty** (mlýn, kolo, kouř z komína, plamen lucerny, prapor):
  - okolní animace podle času;
  - neukládají se, jsou deterministické;
  - běží jen na obrazovce.
- **Změna vzhledu:** stav = sada vrstev a snímků z manifestu. Kromě funkčních stavů i `condition`
  (nový / opotřebený / rozbitý) a sezónní překryvy (sníh na střeše jako vrstva, ne nová budova).

## 6. Interakční body (hráč i NPC)

Jeden systém pro hráče i NPC:

```
{ id, at: [x, y] (dlaždice vůči půdorysu), facing, verbs: [...], users: "player" | "npc" | "both",
  slots: n, actorAnim, reach, requires?: (předmět, nástroj, klíč), schedule?: (tagy pro NPC rozvrh) }
```

- **Hráč:** nejbližší bod v dosahu ukáže nabídku. Klik nebo klávesa přivede postavu na bod, natočí ji a spustí akci.
- **NPC:** rozvrhy hledají body podle tagů (`eat`, `sleep`, `work:smith`, `pray`) a body si rezervují, aby se netlačili.
- Body vznikají z definice objektu. Body budov (dveře, okna, kuchyň) vznikají ze soketů skořepiny.
- Dosažitelnost bodů hlídá generátor interiéru: každý bod musí být dosažitelný ode dveří.

## 7. Procedurální interiéry

Navrženo jako **program místností + pravidla rozmístění**, deterministicky ze seedu a `uid` budovy:

1. **Program podle typu**, například:
   - chalupa: jizba s ohništěm a spací kout;
   - hospoda: šenk, kuchyně, sklep a pokoje v patře;
   - kovárna: dílna a sklad.
2. **Dělení půdorysu** do místností pomocí šablon pro dané velikosti, případně BSP pro velké budovy.
   Vnitřní stěny jsou na hranách, vnitřní dveře mezi místnostmi.
3. **Kotvy ze skořepiny:**
   - ohniště nebo pec u stěny s komínem (socket `chimney`);
   - okna z fasády se propíší do vnitřních stěn;
   - dveře zůstanou volné.
4. **Rozmístění nábytku podle pravidel** (postel ke stěně mimo cestu, stůl uprostřed s lavicemi,
   truhla v nohách postele, police ke zdi…) na mřížce ½ dlaždice, s ohledem na volný prostor interakčních bodů.
5. **Kontrola:** všechny interakční body i dveře jsou dosažitelné (flood fill), jinak se zkusí další varianta.
6. **Drobné předměty** (nádobí, svíčky, nářadí) podle povolání obyvatele.

Interiér se **neukládá celý**. Vždy se znovu vygeneruje a uložené jsou jen změny: odnesené
a přesunuté věci, otevřené truhly. Generátor interiérů má verzi a budova si pamatuje verzi, se kterou
vznikla, aby úprava generátoru nerozbila uložené hry (jako migrace v `src/world/store/`).

## 8. Světlo

| Možnost | Popis | Hodnocení |
|---|---|---|
| Phaser Light2D + normálové mapy | Přesné nasvícení reliéfu | Každý asset by potřeboval normálovou mapu: dvojnásobná práce na grafice, nehodí se ke generovaným obrázkům |
| **Světelná mapa (doporučeno)** | Scéna se ztmaví podle denní doby (ambient), do světelné textury se kreslí měkké kruhy světel (barva, dosah, mihotání) a násobí se se scénou | Funguje s jakýmikoli PNG, levné na výkon |

- Ve **Canvas režimu** zjednodušeně: tmavý překryv a světlé kruhy.
- **Svítící místa** (okna, plamen lucerny, výheň) jsou samostatná **emisní vrstva** (`glow.png`).
  Kreslí se nad tmou a nepřebarví se. V noci se okna rozsvěcí podle obyvatel (kdo je doma a vzhůru).
- Světlo je součást definice objektu (`lights`) a může záviset na stavu: lucerna svítí jen v noci,
  výheň jen ve stavu `working`.
- Venkovní stíny zůstávají jako dnes, jedno slunce zleva shora; v noci se stíny vypnou.

## 9. Ukládání stavu

- **Svět** (`public/world/`) obsahuje instance a výchozí stavy. Je to zdroj pravdy autora.
- **Stav hry** (uložená pozice) obsahuje jen rozdíly: `{ uid: { state, lock, inventory, condition, moved } }`
  a seznam přidaných či odebraných instancí (postavené a zničené věci). Má verzi a migrace jako `src/world/store/migrate.ts`.
- Neukládají se animace, světla podle času ani deterministicky vygenerované interiéry, jen jejich změny.
- Identita: `uid` budovy + lokální číslo objektu v interiéru (`b12:o7`), stabilní díky deterministickému generátoru.

## 10. Moduly kódu (cílový stav)

| Modul | Obsah |
|---|---|
| `src/world/objects/defs.ts` | registr definic (načtení manifestů, kontrola) |
| `src/world/objects/instance.ts`, `state.ts` | instance, stavové automaty, změny, události |
| `src/world/objects/interact.ts` | interakční body, dosah, rezervace |
| `src/world/objects/collision.ts` | hranové stěny, obdélníkové kolize (napojení na `space.ts`) |
| `src/world/interior/` | programy místností, dělení, pravidla nábytku, kontrola dosažitelnosti |
| `src/world/store/` | rozdílové ukládání stavu objektů (nová verze formátu) |
| `src/game/objects/ObjectView.ts`, `BuildingView.ts` | vrstvy, snímky, animace, řazení, řez a skrývání střech |
| `src/game/LightSystem.ts` | světelná mapa, emisní vrstvy, ambient podle času |
| `src/game/InteractUI.ts` | nabídka akcí, přechod k bodu |
| editor | umístění objektů, editace soketů a bodů, náhled stavů |

## 11. Postup (až bude schváleno)

1. **Formát manifestů a definic** a kontrola v testech (bez grafiky, se zástupnými obrázky).
2. **Prototyp v `nastroje/dum32`:** jedna chalupa se vstupem, skrytím střechy, řezem fasády,
   dveřmi a truhlou. Zástupná grafika z dnešních vrstev.
3. Hranové stěny v `space.ts` a generátor interiéru v1 (chalupa).
4. Světelná mapa a noc; okna a lucerny.
5. Ukládání rozdílů, NPC a interakční body, napojení na generátor světa a editor.

## 12. Rozhodnutí, která potřebuji (než se začne kreslit)

1. **Perspektiva:** kosý pohled zepředu (dnešní, doporučeno) vs. izometrie z vygenerovaného obrázku.
   Ovlivňuje všechny assety, proto rozhodnout jako první.
2. **Budovy:** C (typové skořepiny + moduly, doporučeno) vs. A nebo B.
3. **Interiéry:** na stejné mapě se skrýváním střech (doporučeno) vs. samostatné mapy.
4. **Stěny:** na hranách dlaždic (doporučeno) vs. celé dlaždice.
5. **Natočení nábytku:** jen čelní a boční pohled (S + V/Z, doporučeno; sever jen u věcí, které to potřebují)
   vs. vždy 4 směry. Zrcadlení se nepoužívá, protože by obrátilo světlo zleva.
6. **Světlo:** světelná mapa + emisní vrstvy (doporučeno) vs. normálové mapy.
7. **Patra:** verze 1 jen přízemí, data připravená na patra a sklepy.
