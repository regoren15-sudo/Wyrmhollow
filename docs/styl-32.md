# Výtvarná pravidla Wyrmhollow (32 px)

Pravidla platí pro vše nové: kreslené v kódu i ručně (externí PNG). Stoneshard je měřítko kvality,
ne předloha. Nic se nekopíruje: ani tvary, ani palety, ani kompozice.

## 1. Pohled a měřítko

- Kosý pohled shora a zepředu (3/4). Země se zkracuje (`FORE`), výšky se kreslí v plné délce.
  Svislé hrany zůstávají svislé. Nic se neotáčí jako hotový obrázek, natočené objekty se kreslí znovu.
- Dlaždice 32×32 px (logicky 16 jednotek, `ART = 2`). Postava 24×44 px, rámec animace 64×64,
  chodidla v bodě (32, 58).
- Velikosti se odvozují od postavy (22 jednotek), ne od dlaždice:

  | Prvek | Velikost (jednotky) |
  |---|---|
  | dveře | 13×26 |
  | parapet | 9 |
  | podlaží | 30 |
  | plot | 15 |
  | stůl | 10 |
  | hlavní cesta | 2 dlaždice |
  | stezka | 1 dlaždice |
  | listnatý strom | 2,5–3,5× postava |
  | smrk | až 3,5× postava |
  | keř | po pás |

## 2. Světlo a stín

- Jedno slunce pro všechno: zleva shora. Nasvícené jsou levé a horní hrany, odvrácené jsou pravé a spodní.
- Stín na zemi padá doprava dolů (`SUN` ve `flora.ts`: kx 0,42, ky 0,14) u budov, stromů, rekvizit i postav.
- Stín je posun o dva stupně dolů po rampě povrchu (`groundPix` s maskou), ne černá vrstva přes obraz.
  Pod předmětem je o stupeň tmavší kontaktní stín.
- Hloubka: co je dál nebo níž (spodní masy koruny, vzdálená končetina, zadní strana), je o stupeň tmavší.
- Barevné doladění (`GradeFX`) je jen celková nálada dne a nesmí opravovat špatné barvy.

## 3. Paleta

- Jen barvy z `src/gfx/hd/palette.ts`. Každý hotový sprite se do ní přichytí (`snap`), budovy stínují
  po jejích rampách (`palRamp`).
- Stíny jdou ke studené modrofialové, světla k teplé okrové. Žádná čistá černá ani bílá
  (výjimkou je obrys `ink`).
- Jeden materiál = jedna rampa. Na velké ploše jsou nejvýš 3 stupně (světlo, základ, stín) a 4. stupeň
  jen na hranách a v detailu.
- Sytost je střídmá a výrazná barva slouží jako akcent (květiny, štít, nápis, oheň).
  Dvě sytá místa vedle sebe se nekladou.

## 4. Obrysy a siluety

- Všechno, co stojí (budovy, stromy, rekvizity, postavy), má 1 px tmavý selektivní obrys
  (tmavší odstín sousední barvy, vpravo dole tmavší). Země, cesty a voda obrys nemají.
- Uvnitř postavy se kreslí kontura tam, kde bližší část kříží vzdálenější (paže přes trup).
- Silueta musí být čitelná i v plné černé: postava má rozlišitelnou hlavu, ramena, zbraň a štít,
  strom kmen, větve a nepravidelnou korunu, dům střechu, okap a dveře.

## 5. Detail a textura

- Žádný náhodný šum po pixelech. Detail se staví ze shluků 2–5 px s nasvíceným a stinným pixelem
  (trs, kamínek, list, jetel, drť).
- Detail má důvod a místo: sešlapané okraje cest, plevel u zdí a plotů, listí pod stromy,
  bláto a sláma u práce, mech ve spárách, kde se nechodí. Plocha bez důvodu zůstává klidná.
- Rozmístění je vždy ve shlucích s proměnnou hustotou (pole hustoty). Pravidelná mřížka ani rovnoměrný
  posyp se nepoužívají.
- Hranice ploch (tráva, hlína, voda) jsou z drobných tvarů (stébla, okraje drnu), ne hladké křivky
  ani zubaté schody dlaždic.
- Textury materiálů nesmí viditelně opakovat vzor. Každá plocha je posunutá, mírně zvlněná a má
  opravy a skvrny po počasí ve velkých plochách.

## 6. Materiály

| Materiál | Pravidla |
|---|---|
| Došky | snopky ve vrstvách, nasvícená pata snopku, stín pod vyšší vrstvou, otřepaný okap, hřebenová role |
| Šindel a břidlice | nepravidelné šířky, vystřídané spáry, stín pod řadou, ojedinělé tmavší kusy |
| Prkna | 5–6 px desky, tmavá spára, světlá horní hrana, posunuté čelní spoje, ojedinělé suky |
| Kámen | kameny různých velikostí se zaoblenými rohy, světlé vlevo nahoře, tmavá malta |
| Dlažba | kladená v řadách, spáry se střídají, okraj tvoří celé kameny, ne useknuté |
| Omítka | klidná, s velkými skvrnami, místy opadaná s kamenem pod ní, šmouhy pod okny, vlhko u paty |
| Dřevo, kůra | svislé brázdy v bězích, suky, kořenové náběhy |
| Voda | hloubka podle vzdálenosti od břehu, mělčina se svítícími kameny, tmavý stín pod severním břehem, světlá linka u jižního, jemný proud (animované odlesky po proudu) |

## 7. Vegetace

- Každý druh má vlastní stavbu, ne jinou barvu stejného tvaru:
  - dub: nepravidelný kmen, kořeny, křivé větve, koruna z mas;
  - bříza: bílý kmen, shluky po stranách;
  - smrk: patra převislých větví.
- Světlo koruny určují velké masy (koule osvětlené zleva shora), drobné shluky listí jsou jen textura.
  Mezi masami je hluboký stín, místy prosvítá větev a z okraje vyčnívají větvičky.
- Les má podrost (keře, kapradí, mladé stromky, ležící kmeny) a tmavší půdu s mechem a listím.
  Přechod do louky tvoří pás vysoké trávy a mladých stromků.

## 8. Postavy a bytosti

- Kreslí se ve vrstvách stejného rámce (tělo, boty, trup, záda, hlava, hlavní ruka, druhá ruka)
  podle formátu v `docs/grafika-32.md`. Vrstvy sedí na stejné kostře a vybavení je skryté tam,
  kde je tělo před ním.
- Animace a směry:

  | Animace | Snímky | Rychlost | Pohyb |
  |---|---|---|---|
  | klid | 4 | 4 fps | dech |
  | chůze | 8 | 11 fps | dopad paty, opačný švih paže |
  | běh | 8 | 14 fps | předklon, pokrčené paže, fáze ve vzduchu |

  Kreslí se 8 směrů. Rychlost přehrávání se řídí skutečnou rychlostí pohybu.
- Oblečení musí být čitelné: každý díl má svou rampu a jasnou hranici (opasek, manžeta, lem).
  Obličej je vidět (oči 1 px).
- Ukázková postava je procedurální a zástupná. Finální postavy, zvířata a nestvůry doporučuji kreslit
  ručně (Aseprite) ve stejném formátu, protože animace a výraz rozhodují víc než u prostředí.

## 9. Život ve vesnici (rozmístění objektů)

- Každý objekt má důvod být právě tam, kde je, a patří k nějaké práci nebo cestě. Dekorace se
  nerozhazují náhodně. Příklady:
  - **dřevo:** klády od lesa → kozlík → špalek se sekerou → hranice u dřevníku;
  - **studna:** vědra u studny;
  - **hospoda:** uvazovací bradlo a koryto u cesty, vůz se sudy u sklepa;
  - **kovárna:** kovadlina a uhlí u výhně, kolo čekající na obruč;
  - **zahrádka:** úly u zahrady, trakař a nářadí u branky;
  - **dvůr:** seno a koryto ve dvoře;
  - **dům:** prádlo za domem, bylinky u kuchyňských dveří.
- Pěšinky vedou tam, kam lidé chodí: ke dveřím, ke studni, do lesa na dřevo, k potoku pro vodu.
  Kolem práce je zem sešlapaná a jsou tam stopy (třísky, sláma, bláto).
- Měřítko se kontroluje proti postavě (44 px):
  - po pás: koryto, kozlík, sudy;
  - pod koleno: špalek, vědro;
  - asi do pasu: věnec studny;
  - kolo vozu: zhruba 3/4 m.
- Dřevo jednoho objektu (plot, most) je z jedné rampy. Rozdíl dílů dělá světlo, ne jiná barva.

## 10. Kompozice prostředí (level design)

- **Jeden úhel pohledu:** kosý pohled od jihu se zkrácením hloubky `FORE` = 0,64 platí pro budovy, ploty,
  postavy (kostra), studnu, sudy, vědra i špalky. Elipsy válců mají poměr os 0,64.
- **Kamera se dívá k severu**, takže vidíme jižní stěny:
  - hlavní řada domů stojí severně od cesty, čelem k ní;
  - stavby jižně od cesty se obracejí čelem k nám a chodí se k nim pěšinou kolem boku;
  - stěny obrácené k východu a západu nejsou vidět.
- **Cesty:**
  - Vedou se jako plynulé křivky (`Way`) a na křižovatkách se plynule rozšiřují.
  - Volné konce pěšin se zužují.
  - Každá cesta někam vede: ke dveřím, vratům, brance, studni, břehu nebo na paseku.
  - Slepé výběžky se nepoužívají a pěšina začíná u prahu.
- **Celky:** budovy tvoří hospodářské a obytné jednotky.
  - **Statek:** stodola, dvůr a dům s dřevníkem.
  - **Hospoda:** stáj a nádvoří u cesty.
  - **Kovárna:** dílenský dvůr.
  - **Chalupa:** zahrada.
  - Mezi celky zůstává klidná tráva.
- **Voda:** potok je čára s meandry a proměnlivou šířkou (`water` pole), na mělčinách úzký, v tůních
  široký. Most stojí na úzkém a rovném úseku kolmo k toku.
- **Denní světlo:** dopoledne je světlé a teplé, s tlumenou sytostí. Stíny se drží o dva stupně rampy,
  žádné šednutí celé scény.
- **Velikost staveb:** stodoly a stáje jsou zvětšené k nové postavě (vrata vyšší než člověk).

## 11. Kontrola

Kontroluje se vždy ve hře, v herním zvětšení (×2) i v přehledu (`?zoom=1`), na počítači i mobilu
a s barevným doladěním i bez. Technicky funkční neznamená hotové: rozhoduje, jak výsledek
vypadá ve hře.
