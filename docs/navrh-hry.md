# Návrh hry (pracovní verze)

Název: **Wyrmhollow** (česky Dračí sluj).

## Rozhodnuto
| Téma | Rozhodnutí |
|---|---|
| Platforma | Web – hraje se v prohlížeči na PC i telefonu (klávesnice i dotykové ovládání) |
| Jazyky | Angličtina + čeština (přepínání v menu) |
| Kdo to dělá | Kód, grafiku i hudbu připravuje Claude |
| Rozsah | Velký projekt, stavěný po etapách |
| Atmosféra | Dobrodružná |
| Příběh | Něco mezi: volný průzkum, úkoly hlavně dobrovolné, lehká hlavní linka |
| Smrt | Žádný roguelike. Hrdina přijde o část věcí/zlaťáků, probudí se v nejbližší vesnici a zaplatí léčiteli |
| Svět | Procedurálně generovaný – krajina, vesnice, dungeony, úkoly, monstra |
| Hrdina | Jeden hrdina na hráče |
| Postup | Úrovně (+ výbava) |
| Obtížnost | Střední |
| Multiplayer | Kooperace (víc hráčů ve stejném světě) |
| Grafika | Styl návrhu `navrhy/mapa_v2.png` – pohled shora, dlaždice 16×16, tmavé UI |

## Doporučení (schváleno)

### Svět: konečný kontinent
- Velký kontinent (např. 1024×1024 dlaždic) generovaný ze seedu, načítaný po kouscích (chunky 32×32).
- Biomy z výšky, vlhkosti a teploty: louky, lesy, hory, bažiny, poušť, tundra, pobřeží; řeky tečou z hor do moře.
- Startovní vesnice uprostřed klidné oblasti, obtížnost roste se vzdáleností (zóny podle úrovně).
- Vesnice a města se skládají z ručně kreslených šablon, cesty je propojují.
- Proč ne nekonečný svět: konečný má strukturu (hlavní město, regiony, okraje), úkoly můžou odkazovat na konkrétní místa, spoluhráči se neztratí daleko od sebe a ukládání je jednodušší. Později lze přidat ostrovy.

### Smrt
- Ztráta části zlaťáků a nevybavených věcí z batohu, ty zůstanou v „hrobu“ na místě smrti a dají se do určité doby vyzvednout.
- Probuzení v nejbližší vesnici, léčitel si řekne o poplatek podle úrovně.

### Boj: klasický tahový + časová osa + přesný úder
- Boj na samostatné obrazovce, pořadí tahů podle rychlosti ukazuje časová osa.
- Akce: Útok, Dovednost, Předmět, Obrana, Útěk.
- Přesný úder: zmáčkneš ve správnou chvíli a dáš silnější ránu / snížíš zásah. Lze vypnout.
- Kooperace: hráči poblíž se připojí do stejného boje, každý ovládá svého hrdinu.

### Technologie
- **TypeScript + Phaser 3** (2D herní engine pro web, funguje na mobilech), sestavení přes Vite.
- **Node.js server s Colyseus** pro kooperaci; herní logika oddělená od vykreslování, aby šla spouštět na serveru.
- Ukládání nejdřív v prohlížeči, s kooperací na serveru.

## Etapy
1. ✅ Generátor kontinentu + chůze hrdiny (klávesnice, dotyk) + kamera
2. Vesnice, postavy, dialogy, obchod
   - ✅ Zajímavá místa (vesnice, hlavní město, přístavy, hrady, věže, ruiny, jeskyně, tábory, majáky) se jmény
   - ✅ Cesty mezi sídly s mosty a schody, mapa světa s ikonami a legendou
   - ✅ Větší měřítko budov (domy 3–5 dlaždic, hrad 12×8), každý dům jiný (materiály, střechy, štíty, komíny, okenice…)
   - ✅ Kovárna, obchod, kaple, stodola, hostinec; styly podle krajiny (louky, les, sníh, poušť, pobřeží, město)
   - ✅ Vesnice s dvorky, zahrádkami, pěšinkami a náměstím; svět 1024×1024, ostřejší obraz, širší záběr, běh
   - ✅ Obyvatelé podle typu vesnice, zvířata v ohradách, den a noc
   - ⏳ Mluvení s postavami, dialogy, obchod
3. Tahový boj, monstra, úrovně
4. Předměty, batoh, výbava, smrt a ukládání
5. Generované úkoly
6. Dungeony
7. Kooperace
8. Hudba, zvuky, ladění, překlady

## Zpětná vazba z hraní
- **Etapa 1 (zpětná vazba):** příroda málo rozmanitá → víc druhů stromů, kameny různých velikostí, hory každá jiná, drobné ozdoby (řeší se hned).
- Svět působí prázdně → vyřeší cesty a zajímavá místa (POI) v etapě 2.
- „Něčemu to chybí“ → plán: 1) ✅ pohyb a život (voda, zvířata, ptáci, listí, sníh, mraky), 2) ✅ výška terénu se srázy a plošinami, 3) světlo a denní doba, 4) lidská stopa (etapa 2).
- Budovy byly všechny stejné, cesty nenavazovaly, svět působil malý → vyřešeno (viz etapa 2).
- Prostředí působilo pravidelně a jednotvárně, hrad plochý, vesnice stejné → vyřešeno:
  plynulé cesty a přechody, stromy v různých velikostech, shluky vegetace, stíny, nový hrad,
  typy vesnic (rybářská, hornická, zemědělská, dřevařská, trhová), obyvatelé a zvířata,
  den a noc s rozsvícenými okny, kouř z komínů.
- Perspektiva, měřítko, hory jako dekorace, umělé cesty, sytá zelená → vyřešeno: tlumenější
  barvy, stromy 2–3× vyšší než postava, dveře na výšku postavy, štíty domů, hory jako terasovitý
  skalní masiv se skalisky, cesty jako vyhlazené křivky, stíny podle tvaru objektů a pod postavami.
- Biomy tvořily rovnoběžné pásy, vegetace rovnoměrná → vyřešeno: klima z nepravidelných skvrn, vrchoviny jen
  na skalnatém podkladu, údolí a průsmyky v horách, střídání houštin a holin, skalní pole se skalisky.
- **Vzhled hrdiny podle vybavení:** postava se bude skládat z vrstev (tělo, zbroj, helma, zbraň, štít), aby se měnila podle toho, co má na sobě (etapa 4).
- Cesta vypadala vyvýšená, stromy zakrývaly postavu → vyřešeno: cesta zapuštěná do terénu, průhledný kruh kolem schované postavy.
- Okolí hradu prázdné, oblasti nerozpoznatelné → vyřešeno:
  - **Hrady:** hradby s nárožními věžemi a bránou, dlážděné nádvoří, strážnice, stáje, prapory,
    vojenský tábor (stany, oheň, stojany se zbraněmi, terče) a zásobovací vozy; uvnitř vojáci a lučištníci.
  - **Kraje:** kontinent je rozdělený na ~25 krajů s vlastním jménem a povahou. Povaha určuje převládající
    stromy, odstín trávy, stavební styl (materiál zdí a barva střech) a typická místa:
    | Kraj | Stromy | Domy | Památka / drobnosti |
    |---|---|---|---|
    | Dubové údolí | mohutné duby | hrázděné, červené tašky | prastarý dub, boží muka u cest |
    | Březový kraj | břízy | bílé zdi, modré břidlice | kamenný kruh, menhiry |
    | Zlatolesí | podzimní listnáče | roubenky, oranžové šindele | lesní svatyně s lucernami |
    | Temné bory | smrky, kapradí | roubenky, mechové střechy | kruh totemů |
    | Vřesoviště | řídké břízy, vřes, balvany | kámen a doškové střechy | kamenný kruh, menhiry a mohyly |
    | Blata | vrby, suché stromy | prkna, došky | totemy |
    | Duny | palmy, kaktusy | nepálené cihly | obelisky |
    | Mrazivý kraj / Vysočina | smrky, skaliska | kámen, břidlice | mohyly |
- Vesnice jako objekty na trávníku, málo polí, nic k objevování, přesuny příliš rychlé → vyřešeno:
  - **Usedlosti:** každý dům má ušlapaný dvorek, věci u zdí (dřevo, sudy, náčiní, úly, kurník, kolečko,
    špalek), někdy kůlnu nebo šňůru s prádlem, plot podél pozemku, zahrádku a ovocný strom za domem.
  - **Pole:** zemědělská vesnice má 9–13 polí kolem dokola (pšenice, ječmen, zelenina, len, úhor), pastviny mezi nimi.
  - **Místa k průzkumu:** rozsáhlé ruiny (zdi, sloupy, dlažba, hroby, truhly), opuštěné doly (koleje, vozík,
    ruda), tábory banditů za palisádou, starobylé chrámy s oltářem, jeskyně s kostmi a pokladem; ke 60 %
    vede z cesty pěšina s ukazatelem, ostatní jsou skryté. Truhly s poklady i mimo cesty.
  - **Měřítko:** svět 1024×1024, vesnice od sebe ≥ 62 dlaždic, chůze 5,7 dlaždice/s (běh 10).
  - Truhly zatím nejdou otevřít – obsah přijde s předměty (etapa 4).
- Vesnice jako hromádka budov → přirozené sídlo:
  - **Náves:** větší dlážděný střed s dominantou (studna / socha), lípou na okraji, lavičkami, lampami,
    vývěskou a truhlíky; hospoda, obchod, kovárna a kaple stojí čelem k návsi (u kaple hřbitůvek).
  - **Hierarchie cest:** hlavní silnice → 2–4 uličky (polní cesty) z návsi → pěšinky ke dveřím a k polím.
  - **Domy podél uliček:** na severní straně čelem k uličce, na straně jižní občas zády; u uliček
    sever–jih stojí domy štítem k uličce s bočním vchodem.
  - **Zóny:** náves → obytný pás podél uliček → hospodářské budovy (stodoly, stáje, pila) na okraji → pole a pastviny;
    na vjezdech ukazatel, někdy boží muka nebo lampa.
  - **Každá domácnost něco dělá:** sedlák (seno, kolečko, kůlna), včelař, drůbež, dřevař, pradlena, rybář,
    horník, obchodník… a asi třetina domů je jen tichý domov s lavičkou nebo ovocným stromem (nepřeplácat).
  - **Kontaktní stíny:** tmavý lem tam, kde se budovy, stromy, ploty a věci dotýkají země.
- Grafika podle referenčních obrázků (celkový dojem, ne jen jedno místo):
  - stromy s korunami z nasvícených chomáčů, tmavé mezery mezi nimi;
  - zem: trsy trávy, kamínky se stínem, shluky lučních květin (kopretiny, máky, pryskyřníky, chrpy);
  - srázy jako opěrné zdi z kamenů s mechem, kamenné schody;
  - tábor banditů: kulatá palisáda z ostrých kůlů, brána s pochodněmi a prapory, strážní věž s hlídkou,
    vatra s kamením a rožněm, stany s ohněm uvnitř, stůl, sedátka, sušák kůží;
  - vesnice: mech na starých střechách, truhlíky v oknech, prapory a stánky na návsi, jemná dlažba, kamenná studna;
  - barevné doladění kamery (sytost, kontrast, vinětace).
- Příroda podle reference luk: teplá žlutozelená tráva s kresbou stébel, trsy lupin a kvetoucí keře
  v lučních skvrnách, mech na kamenech, světlejší koruny stromů, lekníny u břehů, jeleni a laně,
  kteří se pasou, popocházejí a utečou, když se přiblížíš.
- „Všechno je moc uhlazené, čisté, v perfektním stavu“ → opotřebení a stopy života:
  špína a vlhkost u paty zdí, šmouhy od deště, opadaná omítka s cihlami, praskliny, chybějící a záplatované
  tašky, rozbité ploty (chybějící latě, prasklá břevna, nakřivo), plevel a vydrolené kameny v dlažbě,
  louže a bláto na cestách, otisky kopyt, vyšlapané lysiny a suchá místa v trávě, větvičky a listí,
  polosuché keře, padlé kmeny s mechem a houbami, zchátralé opuštěné domy (~10 %), rozbité vozy a haraburdí
  u cest; barevné doladění méně syté.
- Světlo (decentně, pixel art zůstává ostrý): ambient occlusion kolem paty objektů (ditherovaná),
  stíny podle polohy slunce (6 fází dne, mapa se při změně plynule prolne), barevný nádech podle denní doby
  (modrá hodinka, růžový úsvit, zlatá hodinka, fialový soumrak, modrá noc), blikající záře ohňů a pochodní
  (slabě i ve dne), sluneční paprsky mezi stromy v lese.
- Další směr: místo přidávání objektů vylepšovat samotné vykreslování (vlastní WebGL shadery v Phaseru).
- **Vykreslování (etapa „render“):**
  - Pixel-perfect: plátno přesně v obrazových bodech zařízení (u hustých displejů polovina + CSS 2× nearest),
    celočíselný zoom, kamera se posouvá po obrazových bodech (dříve po herních pixelech → chvění až 3 body),
    všechny sprity se přichytávají k mřížce obrazovky; HUD je HTML nad plátnem.
  - Vlastní GLSL shader (GradeFX): zkrocení sytosti (hlavně zelené), jemná S-křivka kontrastu, teplé světlo /
    chladné stíny, tón podle hodiny, decentní vinětace; jasná teplá světla si nechávají barvu.
  - Pojistky: Canvas 2D fallback (`?canvas`), automatické vypnutí shaderu na pomalém zařízení.
  - Další etapa: přepracování generátoru Pix (koruny, skály, jemnější obrysy, stínování, fasády, méně vzorů,
    klidnější tráva, jednotný směr světla).
- **Generátor Pix (etapa 1):** selektivní barevné obrysy místo černé čáry (tmavší vpravo dole), klidnější tráva
  (stébla jen v ostrůvcích), fasetované kameny (plochý vršek, zkosené hrany, světlo zleva shora), koruny
  z vroubkovaných chomáčů s barevnou odchylkou, kůra/větve/kořeny, jehličnany s kresbou jehličí a nepravidelnými
  patry, zdi a střechy s náhodnou variací (prkna různých délek, kameny s nasvícenou hranou, tašky a šindele
  s odchylkou) místo pravidelných vzorů, okna s parapetem a nadpražím. Výkon: sprity přírody ~0,4 s jednorázově
  (4× zpomalené CPU), dílek mapy beze změny (~150 ms ve vlákně).
- Zpětná vazba z telefonu: kameny i napůl zapuštěné v zemi; skalní „pyramidy“ nahrazeny hromadami balvanů;
  pole s měkkým okrajem a zvlněnými brázdami, nepravidelná, plot buď kolem dokola (s brankou), nebo žádný.
- **Hlavní město:** kašna na náměstí, kolem cech dobrodruhů, banka, hostinec a chrám; dvě tržní ulice s obchody
  (smíšené zboží, zbrojíř, zbraně, alchymista, pekárna, řezník, krejčí, klenotník, knihy, bylinkářka, lukař),
  každý s vlastním vývěsním štítem, výlohou a markýzou. Struktury nesou `trade` pro budoucí obchodování;
  u dveří panel ukáže název podniku.
- **Pohyb do 8 směrů:** šikmé kroky (bez řezání rohů přes stromy, zdi a srázy, krok je √2 delší),
  klávesnice kombinuje dvě šipky a u překážky po ní klouže; ťuknutí/kliknutí hledá trasu A* v 8 směrech
  s malou cenou za zatáčku → přímá cesta s co nejméně zlomy. Vesničané zatím chodí ve 4 směrech.
- **Zakřivená opevnění (`world.stakes`):** palisády a hradby se nestaví z dlaždicových dílů. Obvod je křivka
  nebo polygon (`src/world/curves.ts`), po něm se po 3 px (kámen po 5 px) rozmístí jednotlivé kůly/bloky;
  každý je samostatný sprite s vlastní výškou, šířkou a barvou, řazený do hloubky, se stínem. Kolize = dlaždice
  pod patou kůlu. Spadlé a nakloněné kůly u poškozených úseků.
- **Banditské tábory:** archetypy kruh, ovál, protáhlý, organický, podkova, polygon, poškozený, provizorní
  a „u překážky“ (útes, voda, skála nahradí část palisády). Účel (nájezdníci, pašeráci, lovci, válečná družina)
  určuje vybavení. Ohniště, velitelský stan, věž, stany 1–2 dlaždice, sedátka, zásoby, klece, sušáky, přístřešky,
  pracovní stoly… se rozmísťují podle tvaru; každé umístění ověřuje průchodnost (brána → ohniště, truhly, vchody
  stanů). Brána míří k nejbližší cestě, vyšlapaná pěšina ven, uvnitř nepravidelně ušlapaná zem.
  Tábor, ze kterého se nedá vyjít, se nevytvoří.
- **Hrad:** velké oválné kamenné hradby po křivce, 6 věží + 2 u brány, stánky podél vnitřní strany hradeb,
  nádvoří se strážnicí, stájemi, studnou a kašnou, vojenský tábor venku.
- **Parametrická architektura (3D model → pixel art):**
  - `world/arch.ts` navrhne budovu jako 3D model: kvádry a válce (křídla L/T/U, přístavky, verandy, balkony,
    markýzy, komíny, věže), střechy (sedlová, valbová, pultová, plochá, kužel, jehlan) s přesahem a sklonem,
    otvory na konkrétních stěnách (dveře, okna s okenicemi, výlohy, vrata, střílny, rozety, vývěsní štíty).
  - Natočení po 15° podle ulice/návsi s občasnou odchylkou; z modelu se spočítá dlaždicová maska zdí (kolize),
    rám spritu a dlaždice přede dveřmi (pěšiny a vesničané k ní).
  - `gfx/render3d.ts`: promítnutí do kamery hry (x, y − z), odvrácené plochy pryč, z-buffer, osvětlení plochy
    zleva shora, materiály a otvory v souřadnicích plochy (sledují perspektivu), švy hran, stín pod okapem,
    opotřebení, sníh; vrací i polohu oken (noční světla) a komínů (kouř).
  - Hrady: 4 typy uspořádání (palác kolem nádvoří, samostatný donjon, nároží L, dvojice věží), věže různé
    šířky, výšky a tvaru (kruhové/hranaté, kužel/jehlan/cimbuří), brána na různých místech a v různé podobě,
    někdy druhá nižší hradba s předbraním, schodišťová věžička na nádvoří.
- **Projekce budov (schváleno):** jedna ortografická kamera pro všechny modely; budova se natočí kolem svislé
  osy a teprve pak promítne (hloubka × 0,64, výška × 1). Vzory materiálů se přizpůsobí měřítku plochy
  (spáry vždy ≥ 1 px, řady ≥ 3 px), osvětlené stěny teplejší, stinné chladnější, světlé hrany a přesahy střech.
  Stíny, kontaktní lem a ztmavení u základů se počítají z 3D tvaru; obrázek se dělí na „před/za postavou“
  podle zadního okraje půdorysu v každém sloupci. Orientace: ~45 % srovnaných s mřížkou, většina podle
  uličky/návsi, sousedé v řadě drží úhel, svah za zády, jen menšina natočená „po svém“.
  3D modely mají i stánky, stany, přístřešky, kůlny, ploty, strážní věže a strážnice. Mosty jsou dál dlažba
  v terénu, palisády a hradby kůly po křivce.
- **Sjednocený styl (hybrid: generovaný tvar + ručně kreslené předlohy):** `gfx/materials.ts` obsahuje ručně
  nakreslené navazující vzorky materiálů (pálené tašky, šindel, břidlice, došky, omítka, prkna, kulatiny, kámen,
  cihla, nepálená hlína, sudové dužiny, plátno) a razítka detailů (okna 2/4 tabulky, dveře, klenuté dveře).
  Vzorky neukládají barvy, ale kroky v paletě; každý materiál má 8stupňovou paletu se stíny posunutými do
  modrofialova a světly do žluta, takže světlo i stín jsou posun v paletě, ne násobení (barevné stíny).
  Rasterizér předlohy jen „pokládá“ na plochy 3D modelu. Proporce: domy převážně přízemní, nízké a široké,
  ploché sklony a přesah střech 4–6 px; kamenný sokl, vystupující trámy hrázděných stěn, parapety a okenice,
  komíny kamenné/cihlové/štíhlé/se stříškou, mech a vlhkost u země. Do stejné projekce převedeny i studna,
  větrný mlýn, maják, věže, sudy a bedny (dál ve 2D zůstávají drobnosti jako lavičky, hromady dříví, úly).
- **Trvalý svět (etapa 1):** jeden svět pro všechny hráče uložený jako data (`public/world/`, po chuncích
  64×64, stabilní ID, verze formátu, hash souborů, revize obsahu). Generátor slouží jako nástroj autora
  (`npm run bake`), hra jen načítá okolí hrdiny. Statická mapa je oddělená od stavu světa a postupu hráčů.
  Podrobnosti a plán editoru: `docs/trvaly-svet.md`.
- **Editor světa (etapa 1):** samostatný vývojářský nástroj nad stejným rendererem jako hra: výběr, přesun,
  3D natáčení, parametry budov (recepty, stejné ID), knihovna s náhledy, hledání, zámky objektů i oblastí,
  Undo/Redo, generátory s náhledem a variantami (přestavba budov, vegetace), kontrola průchodnosti,
  bezpečné ukládání po chuncích, zálohy, publikace a herní režim přímo v editoru. Popis: `docs/editor.md`.
- **Editor – etapa 2 (generátory):** sídla, hlavní města, hrady a tábory v oblasti přímo kódem `poi.ts`,
  cesty (A* a pokládání z generátoru), řeky, terén a biomy pomocí funkcí vyjmutých z `generator.ts`
  (`fieldSampler`, `biomeFor`, `decoPicker`, `traceRiver`, `paintRiver`, `computeLevels`) – generovaný svět
  ze seedu zůstal beze změny (ověřeno proti uložené mapě).
- **Natáčení drobných objektů podle účelu:** stany, velitelský stan, hláska, brána tábora, stůl, sedátko, ponk,
  sušáky, stojan zbraní, klec, prapor, stánky a strážní věže mají 3D modely (`propModel`) a `orientProps`
  (poi.ts) je natočí: vybavení tábora k ohni, brána ven, věže dovnitř opevnění, stánky do středu návsi,
  jinak k nejbližší cestě; široké objekty nejvýš 30° od svého půdorysu. Uložená mapa převedena nástrojem
  `npm run orient` (revize 2, ID a kolize beze změny). Brána tábora už může stát i u bočního vchodu.
- **Zemědělská krajina (přepracováno):**
  - *Komplexy* (`farmland` v poi.ts): statek se stodolou, dvorem a blokem polí za ní; pole u mlýna;
    oplocená pastvina s brankou ke vsi a zvířaty; ovocný sad (stromy v řadách po 2 dlaždicích, úly,
    někdy oplocený); zahrádka u domu se záhony a brankou na straně dveří; dvorek s kurníkem.
    Počet a druh podle obživy sídla, varianty velikosti a polohy, sousední terasa povolena, řeky,
    budovy a dveře respektovány, ke každé brance a stavení vede pěšina.
  - *Pole*: blok se dělí na obdélníková pole různé velikosti oddělená travnatými mezemi. Každé pole
    má jednu plodinu (pšenice, mrkev, zelí, brambory, dýně), jednu fázi (zoráno, oseto, roste, zralé,
    sklizeno) a jeden směr řádků; vše se odvozuje z rohu pole, takže řádky plynule navazují přes
    dlaždice. Okraj: travnatý lem a ušlapaná souvrať. Uvnitř polí a na mezích žádné kameny ani keře.
  - *Ploty*: úseky na mřížce dlaždic, sloupky v pravidelných rozestupech, `fenceModels` napojuje
    rohy, odbočky a pokračování a ukončuje volné konce; branka = průchod se dvěma sloupky a břevnem.
    Zadní hrana plotu pro dělení „před/za postavou“ leží na linii sloupků (dříve celý plot nad hráčem);
    hráč, vesničané a zvířata se řadí podle nohou.
  - Uložená mapa převedena nástrojem `npm run farms` (revize 3; ostatní objekty i místa mají stejná ID).
- **Pole a ploty – grafika (přepracováno):** `src/gfx/fields.ts`. Zemina s brázdami, které se po pár pixelech
  lámou, hřebeny rozpadlé na nasvícené hroudy, drobky v brázdě, kamínky; okraj pole se rozpadá do skutečné
  trávy místa (žádný rámeček). Rostliny jsou malé sprity v řádcích s mírnou odchylkou polohy, kreslené
  odzadu dopředu se stínem u paty: pšenice (stébla, klasy se světlem zleva, osiny), mladé obilí, strniště,
  mrkev (nať + oranžová hlava), zelí (hlávka v listech), brambory (trs s květy), dýně (listy + žebrovaná dýně),
  klíčky po osetí; 6–10 variant každé, velikost k postavě (pšenice ~10 px, postava 16 px). Některé meze
  mezi poli jsou pěšinky. Ploty: jeden sloupek uprostřed každé dlaždice, rohy a konce silnější s hlavicí
  a jsou společné oběma stranám, příčky končí uvnitř sousedního sloupku; svislé úseky ukazují řadu sloupků
  s jednou příčkou; branka = dva silné sloupky (napříč východozápadním plotem s břevnem), ušlapaná zem
  a volný průchod z obou stran. Náhled: `/nastroje/pole.html?scale=3`. Uložená mapa: revize 4.
