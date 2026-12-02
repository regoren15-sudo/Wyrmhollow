import type { Poi } from './world/types';

export type Lang = 'cs' | 'en';

const STRINGS = {
  cs: {
    loading: 'Tvořím svět…',
    mapError: 'Mapu světa se nepodařilo načíst. Zkontroluj připojení a obnov stránku.',
    biome: ['Hlubiny', 'Moře', 'Řeka', 'Brod', 'Pláž', 'Louky', 'Les', 'Bažiny', 'Poušť', 'Vrchoviny', 'Sněžné pláně', 'Hory'],
    seed: 'Semínko světa',
    newWorld: 'Nový svět',
    close: 'Zavřít',
    worldMap: 'Mapa světa',
    hint: 'Šipky / WASD (Shift = běh) nebo klepni na mapu',
    run: 'Běh',
    day: 'Den',
    poi: {
      capital: 'Hlavní město', village: 'Vesnice', port: 'Přístav', castle: 'Hrad', tower: 'Strážní věž',
      darktower: 'Věž temného mága', ruins: 'Ruiny', cave: 'Jeskyně', camp: 'Tábor banditů', lighthouse: 'Maják',
      oldoak: 'Prastarý dub', stones: 'Kamenný kruh', shrine: 'Lesní svatyně', totems: 'Kruh totemů', obelisk: 'Obelisk', cairn: 'Mohyla',
      mine: 'Opuštěný důl', temple: 'Starobylý chrám',
    },
    regionKind: {
      oakvale: 'Dubové údolí', birchwood: 'Březový kraj', goldwood: 'Zlatolesí', pinewood: 'Temné bory', heath: 'Vřesoviště',
      fen: 'Blata', dunes: 'Duny', frost: 'Mrazivý kraj', highland: 'Vysočina',
    },
    legend: 'Legenda',
    trade: {
      general: 'Smíšené zboží', armorer: 'Zbrojíř', weapons: 'Zbraně', alchemist: 'Alchymista', bakery: 'Pekárna', butcher: 'Řezník',
      tailor: 'Krejčí', jeweler: 'Klenotník', books: 'Knihy a svitky', herbalist: 'Bylinkářka', fletcher: 'Lukař', bank: 'Banka',
      guild: 'Cech dobrodruhů', tavern: 'Hostinec', smith: 'Kovárna', temple: 'Chrám', stable: 'Stáje',
    },
    near: 'U dveří',
    trait: { fishing: 'Rybářská vesnice', mining: 'Hornická osada', farming: 'Zemědělská vesnice', lumber: 'Dřevařská osada', market: 'Trhová ves' },
    youAreHere: 'Tady jsi',
  },
  en: {
    loading: 'Forging the world…',
    mapError: 'The world map could not be loaded. Check your connection and reload the page.',
    biome: ['Deep sea', 'Sea', 'River', 'Ford', 'Beach', 'Meadows', 'Forest', 'Swamp', 'Desert', 'Highlands', 'Snowfields', 'Mountains'],
    seed: 'World seed',
    newWorld: 'New world',
    close: 'Close',
    worldMap: 'World map',
    hint: 'Arrows / WASD (Shift = run) or tap the map',
    run: 'Run',
    day: 'Day',
    poi: {
      capital: 'Capital', village: 'Village', port: 'Harbour', castle: 'Castle', tower: 'Watchtower',
      darktower: 'Dark mage tower', ruins: 'Ruins', cave: 'Cave', camp: 'Bandit camp', lighthouse: 'Lighthouse',
      oldoak: 'Ancient oak', stones: 'Stone circle', shrine: 'Forest shrine', totems: 'Totem circle', obelisk: 'Obelisk', cairn: 'Cairn',
      mine: 'Abandoned mine', temple: 'Ancient temple',
    },
    regionKind: {
      oakvale: 'Oak vale', birchwood: 'Birchlands', goldwood: 'Goldenwood', pinewood: 'Dark pinewood', heath: 'Heathland',
      fen: 'Fens', dunes: 'Dunes', frost: 'Frostlands', highland: 'Highlands',
    },
    legend: 'Legend',
    trade: {
      general: 'General store', armorer: 'Armourer', weapons: 'Weaponsmith', alchemist: 'Alchemist', bakery: 'Bakery', butcher: 'Butcher',
      tailor: 'Tailor', jeweler: 'Jeweller', books: 'Books & scrolls', herbalist: 'Herbalist', fletcher: 'Bowyer', bank: 'Bank',
      guild: "Adventurers' guild", tavern: 'Tavern', smith: 'Smithy', temple: 'Temple', stable: 'Stables',
    },
    near: 'At the door',
    trait: { fishing: 'Fishing village', mining: 'Mining hamlet', farming: 'Farming village', lumber: 'Lumber camp', market: 'Market town' },
    youAreHere: 'You are here',
  },
};

export type Strings = (typeof STRINGS)['cs'];

let lang: Lang = 'cs';

export function initLang(param: string | null): Lang {
  let stored: string | null = null;
  try { stored = localStorage.getItem('lang'); } catch { /* storage unavailable */ }
  const pick = param ?? stored ?? (navigator.language.toLowerCase().startsWith('cs') ? 'cs' : 'en');
  lang = pick === 'en' ? 'en' : 'cs';
  return lang;
}

export function setLang(l: Lang): void {
  lang = l;
  try { localStorage.setItem('lang', l); } catch { /* storage unavailable */ }
}

export function getLang(): Lang {
  return lang;
}

export function t(): Strings {
  return STRINGS[lang];
}


/** Display name of a place, e.g. "Hrad Kamenštejn" / "Kamenštejn Castle". */
export function poiTitle(p: Poi): string {
  const n = p.name;
  if (lang === 'cs') {
    const pre: Partial<Record<Poi['kind'], string>> = { castle: 'Hrad', tower: 'Věž', darktower: 'Věž', ruins: 'Ruiny', cave: 'Jeskyně', camp: 'Tábor', lighthouse: 'Maják',
      oldoak: 'Prastarý dub', stones: 'Kamenný kruh', shrine: 'Svatyně', totems: 'Totemy', obelisk: 'Obelisk', cairn: 'Mohyla', mine: 'Důl', temple: 'Chrám' };
    return pre[p.kind] ? `${pre[p.kind]} ${n}` : n;
  }
  switch (p.kind) {
    case 'castle': return `${n} Castle`;
    case 'tower': case 'darktower': return `${n} Tower`;
    case 'ruins': return `Ruins of ${n}`;
    case 'cave': return `${n} Cave`;
    case 'camp': return `${n} Camp`;
    case 'lighthouse': return `${n} Lighthouse`;
    case 'oldoak': return `The ${n} Oak`;
    case 'stones': return `${n} Stones`;
    case 'shrine': return `${n} Shrine`;
    case 'totems': return `${n} Totems`;
    case 'obelisk': return `${n} Obelisk`;
    case 'cairn': return `${n} Cairn`;
    case 'mine': return `${n} Mine`;
    case 'temple': return `Temple of ${n}`;
    default: return n;
  }
}

// ------------------------------------------------------------------ world editor (developer tool)
const EDITOR = {
  cs: {
    title: 'Editor světa',
    loading: 'Načítám pracovní mapu…',
    loadingChunks: 'Načítám chunky',
    noServer: 'Editor běží jen ve vývojovém serveru (npx vite).',
    revision: 'Revize',
    published: 'Publikováno',
    unsaved: 'neuloženo',
    saved: 'Uloženo',
    save: 'Uložit', publish: 'Publikovat', play: 'Hrát', undo: 'Zpět', redo: 'Znovu',
    detail: 'Detail', overview: 'Celek', snap: 'Mřížka', light: 'Světlo',
    tools: 'Nástroje', toolSelect: 'Výběr', toolPan: 'Posun', toolArea: 'Oblast',
    toolHint: { select: 'Klik = výběr, Shift = přidat, tažení = přesun nebo výběr rámečkem', pan: 'Tažení posouvá mapu (také pravé tlačítko nebo mezerník)', area: 'Tažením označ oblast pro generátor nebo zámek' },
    generators: 'Generátory',
    library: 'Knihovna',
    search: 'Hledat', searchPh: 'název, druh nebo ID…',
    all: 'Vše',
    catBuildings: 'Budovy', catProps: 'Předměty', catNature: 'Příroda', catPlaces: 'Místa',
    properties: 'Vlastnosti', nothing: 'Nic není vybráno. Klikni na objekt na mapě.', many: 'Vybráno objektů',
    position: 'Poloha', angle: 'Natočení', size: 'Velikost', variant: 'Varianta', newVariant: 'Jiná varianta',
    style: 'Styl sídla', region: 'Region', floors: 'Patra', plan: 'Půdorys', wall: 'Zdi', roof: 'Střecha', roofColor: 'Barva střechy', wallColor: 'Barva zdí',
    keep: 'ponechat', auto: 'automaticky',
    original: 'Původní návrh z generátoru. Změna parametru vytvoří nový návrh se stejným ID.',
    flat2d: '2D sprite: nelze natáčet ani měnit parametry.',
    lock: 'Zamknout', unlock: 'Odemknout', locked: 'Zamčeno: chráněno před úpravami a generátory.',
    duplicate: 'Duplikovat', remove: 'Smazat', lockArea: 'Zamknout oblast', unlockArea: 'Zrušit zámky v oblasti', checkArea: 'Zkontrolovat oblast',
    areaNone: 'Není označená oblast. Použij nástroj Oblast.',
    run: 'Generovat náhled', reroll: 'Jiná varianta', confirm: 'Potvrdit', cancel: 'Zrušit',
    previewOn: 'Náhled – potvrď nebo zruš. Ostatní úpravy jsou pozastavené.',
    noSpot: 'V oblasti se nenašlo vhodné místo – zvětši ji nebo vyber rovnější zem.',
    needArea: 'Vyber oblast (nástroj Oblast).', needObjects: 'Vyber objekty nebo oblast.',
    result: (c: number, s: number, l: number) => `Změněno: ${c} · přeskočeno: ${s} · zamčeno: ${l}`,
    gen: {
      rebuild: { name: 'Přestavba budov', desc: 'Nový návrh vybraných budov nebo všech budov v oblasti. Poloha, natočení, druh a ID zůstanou.' },
      vegetation: { name: 'Vegetace', desc: 'Les, háj nebo kvetoucí louka v oblasti, s přirozenými shluky a mýtinami. Cesty, dveře a zámky zůstanou volné.' },
      site: { name: 'Sídlo, hrad, tábor', desc: 'Celá vesnice, přístav, hlavní město, hrad nebo tábor banditů v oblasti – stejným kódem jako generátor světa (náves, domy, pole, hradby, palisády). Volitelně cesta k nejbližší silnici.' },
      road: { name: 'Cesta', desc: 'Silnice od dveří vybrané budovy k nejbližší cestě, nebo napříč oblastí (z levého horního do pravého dolního rohu). Mosty přes řeky, schody na srázech.' },
      river: { name: 'Řeka', desc: 'Řeka z nejvyššího místa oblasti po spádu až k moři nebo jezeru; cesty ji přejdou po mostech. Budovy a zámky jí stojí v cestě.' },
      terrain: { name: 'Terén', desc: 'Pahorkatina, horské pásmo, nížina, plošina nebo jezero s měkkým přechodem do okolí. Biomy, srázy a porost se přepočtou podle pravidel generátoru; sídla a cesty zůstanou.' },
      biome: { name: 'Biom', desc: 'Les, louka, bažina, poušť, sníh nebo vrchovina v oblasti s přirozenou hranicí (nebo „automaticky“ podle podnebí). Porost se vytvoří podle pravidel generátoru.' },
    } as Record<string, { name: string; desc: string }>,
    param: {
      region: 'Region', base: 'Styl', size: 'Velikost', floors: 'Patra', roof: 'Střecha', kind: 'Druh porostu', density: 'Hustota', clumps: 'Shlukování',
      variety: 'Rozmanitost', replace: 'Nahradit stávající', edge: 'Měkký okraj',
      site: 'Druh', trait: 'Obživa', connect: 'Napojit na cesty', reach: 'Dosah (dlaždice)', relief: 'Tvar', strength: 'Síla', biome: 'Biom',
    } as Record<string, string>,
    opt: {
      keep: 'ponechat', auto: 'automaticky', '0': 'malá', '1': 'střední', '2': 'velká',
      broadleaf: 'listnatý les', conifer: 'jehličnatý les', mixed: 'smíšený les', birch: 'březový háj', meadow: 'kvetoucí louka', shrubs: 'křoviny a vřes',
      meadow_: 'louky', forest: 'les', snow: 'sníh', desert: 'poušť', coast: 'pobřeží', town: 'město', mining: 'hornické', farm: 'statek',
      oakvale: 'Dubové údolí', birchwood: 'Březový kraj', goldwood: 'Zlatolesí', pinewood: 'Temné bory', heath: 'Vřesoviště', fen: 'Blata', dunes: 'Duny', frost: 'Mrazivý kraj', highland: 'Vysočina',
      tile: 'pálené tašky', shingle: 'šindel', thatch: 'došky', slate: 'břidlice', moss: 'mechový šindel', flat: 'plochá',
      timber: 'hrázděné', plank: 'prkna', painted: 'natřená prkna', log: 'kulatiny', stone: 'kámen', brick: 'cihla', adobe: 'hlína',
      rect: 'obdélník', L: 'L', T: 'T', U: 'U',
      village: 'vesnice', port: 'přístav', capital: 'hlavní město', castle: 'hrad', camp: 'tábor banditů',
      'trait.farming': 'zemědělská', 'trait.fishing': 'rybářská', 'trait.mining': 'hornická', 'trait.lumber': 'dřevařská', 'trait.market': 'trhová',
      'relief.hills': 'pahorkatina', mountains: 'horské pásmo', lowland: 'nížina', plateau: 'plošina', lake: 'jezero',
      'biome.grass': 'louky', 'biome.forest': 'les', swamp: 'bažina', 'biome.desert': 'poušť', 'biome.snow': 'sníh', 'biome.hills': 'vrchovina',
    } as Record<string, string>,
    problems: 'Kontrola', noProblems: 'Bez problémů.',
    problem: { 'door-blocked': 'Dveře jsou zablokované', 'door-isolated': 'Od dveří nevede cesta', overlap: 'Překrývá jiný objekt' } as Record<string, string>,
    conflict: { occupied: 'Místo je obsazené', water: 'Nelze stavět do vody nebo skal', edge: 'Mimo mapu', locked: 'Zamčený objekt nebo oblast' } as Record<string, string>,
    confirmPublish: 'Publikovat pracovní mapu do hry? Současná herní mapa se zálohuje.',
    publishedOk: (r: number) => `Publikováno: revize ${r}.`,
    savedOk: (r: number, n: number) => `Uloženo: revize ${r} (${n} souborů).`,
    saveFailed: 'Uložení selhalo',
    nothingToSave: 'Žádné změny k uložení.',
    leaveWarn: 'Máš neuložené změny.',
    backups: 'Zálohy', restore: 'Obnovit', confirmRestore: 'Obnovit pracovní mapu z této zálohy? Současný stav se nejdřív zálohuje.',
    playHint: 'Herní režim – Esc = zpět do editoru',
    noWalk: 'Tady se nedá stát, vyber místo na souši.',
    shortcuts: 'V výběr · H posun · A oblast · R/Shift+R otočit · Del smazat · Ctrl+D duplikovat · L zamknout · Ctrl+Z/Y zpět/znovu · Ctrl+S uložit · Tab celek · P hrát · G mřížka',
    kind: {
      house: 'Dům', inn: 'Hostinec', castle: 'Hrad', tower: 'Věž', darktower: 'Temná věž', ruins: 'Ruiny', cave: 'Jeskyně', well: 'Studna', windmill: 'Větrný mlýn',
      lighthouse: 'Maják', tent: 'Stan', campfire: 'Ohniště', stall: 'Stánek', sign: 'Ukazatel', fence: 'Plot', boat: 'Loďka', smithy: 'Kovárna', shop: 'Obchod',
      chapel: 'Kaple', barn: 'Stodola', statue: 'Socha', barrel: 'Sud', crate: 'Bedna', hay: 'Seno', woodpile: 'Dříví', bench: 'Lavička', lamp: 'Lampa', cart: 'Vozík',
      flowers: 'Květiny', fishrack: 'Sušák ryb', nets: 'Sítě', mine: 'Důl', minecart: 'Důlní vozík', ore: 'Ruda', stable: 'Stáj', sawmill: 'Pila', logpile: 'Klády',
      scarecrow: 'Strašák', fencev: 'Plot (svislý)', wall: 'Hradba', wallv: 'Hradba (svislá)', watchtower: 'Strážní věž', guardhouse: 'Strážnice', wagon: 'Vůz',
      weaponrack: 'Stojan zbraní', target: 'Terč', banner: 'Prapor', menhir: 'Menhir', shrine: 'Svatyně', cairn: 'Mohyla', obelisk: 'Obelisk', totem: 'Totem',
      oldoak: 'Prastarý dub', shed: 'Kůlna', laundry: 'Prádlo', chopblock: 'Špalek', wheelbarrow: 'Kolečko', beehive: 'Úl', coop: 'Kurník', tools: 'Nářadí',
      pillar: 'Sloup', chest: 'Truhla', palisade: 'Palisáda', palisadev: 'Palisáda (svislá)', altar: 'Oltář', tombstone: 'Náhrobek', board: 'Vývěska',
      gatearch: 'Brána', torch: 'Pochodeň', lookout: 'Hláska', bonfire: 'Táborák', logseat: 'Sedátko', table: 'Stůl', hiderack: 'Sušák kůží', brokencart: 'Rozbitý vůz',
      debris: 'Trosky', fountain: 'Kašna', gate: 'Branka', commandtent: 'Velitelský stan', sacks: 'Pytle', workbench: 'Ponk', cage: 'Klec', leanto: 'Přístřešek', meatrack: 'Sušák masa',
    } as Record<string, string>,
    deco: ['', 'Listnatý strom', 'Borovice', 'Zasněžená borovice', 'Skála', 'Keř', 'Kaktus', 'Suchý strom', 'Rákos', 'Štít', 'Bříza', 'Podzimní strom', 'Mohutný dub', 'Vrba', 'Palma',
      'Balvan', 'Kámen', 'Houby', 'Pařez', 'Kmen', 'Kapradí', 'Vysoká tráva', 'Kosti', 'Útes', 'Vřes', 'Lupina', 'Kvetoucí keř', 'Ovocný strom'],
    decoErase: 'Vymazat porost',
  },
  en: {
    title: 'World editor',
    loading: 'Loading the working map…',
    loadingChunks: 'Loading chunks',
    noServer: 'The editor only runs in the development server (npx vite).',
    revision: 'Revision',
    published: 'Published',
    unsaved: 'unsaved',
    saved: 'Saved',
    save: 'Save', publish: 'Publish', play: 'Play', undo: 'Undo', redo: 'Redo',
    detail: 'Detail', overview: 'Overview', snap: 'Grid', light: 'Light',
    tools: 'Tools', toolSelect: 'Select', toolPan: 'Pan', toolArea: 'Area',
    toolHint: { select: 'Click = select, Shift = add, drag = move or box-select', pan: 'Drag to pan (also right button or space)', area: 'Drag to mark an area for a generator or a lock' },
    generators: 'Generators',
    library: 'Library',
    search: 'Search', searchPh: 'name, kind or id…',
    all: 'All',
    catBuildings: 'Buildings', catProps: 'Props', catNature: 'Nature', catPlaces: 'Places',
    properties: 'Properties', nothing: 'Nothing selected. Click an object on the map.', many: 'Objects selected',
    position: 'Position', angle: 'Turn', size: 'Size', variant: 'Variant', newVariant: 'Another variant',
    style: 'Settlement style', region: 'Region', floors: 'Storeys', plan: 'Plan', wall: 'Walls', roof: 'Roof', roofColor: 'Roof colour', wallColor: 'Wall colour',
    keep: 'keep', auto: 'automatic',
    original: 'Original generator design. Changing a parameter makes a new design with the same id.',
    flat2d: '2D sprite: cannot turn or change parameters.',
    lock: 'Lock', unlock: 'Unlock', locked: 'Locked: protected from edits and generators.',
    duplicate: 'Duplicate', remove: 'Delete', lockArea: 'Lock area', unlockArea: 'Remove locks in area', checkArea: 'Check area',
    areaNone: 'No area marked. Use the Area tool.',
    run: 'Generate preview', reroll: 'Another variant', confirm: 'Confirm', cancel: 'Cancel',
    previewOn: 'Preview – confirm or cancel. Other edits are paused.',
    noSpot: 'No fitting spot in the area – make it bigger or choose flatter ground.',
    needArea: 'Choose an area (Area tool).', needObjects: 'Choose objects or an area.',
    result: (c: number, s: number, l: number) => `Changed: ${c} · skipped: ${s} · locked: ${l}`,
    gen: {
      rebuild: { name: 'Rebuild buildings', desc: 'A new design for the chosen buildings or all buildings in the area. Place, turn, kind and id stay.' },
      vegetation: { name: 'Vegetation', desc: 'A forest, grove or flowering meadow in the area, in natural clumps and clearings. Ways, doors and locks stay free.' },
      site: { name: 'Settlement, castle, camp', desc: 'A whole village, port, capital, castle or bandit camp in the area, made by the world generator’s own code (square, houses, fields, walls, palisades). Optionally a road to the nearest road.' },
      road: { name: 'Road', desc: 'A road from the chosen building’s door to the nearest road, or across the area (top-left to bottom-right corner). Bridges over rivers, stairs on cliffs.' },
      river: { name: 'River', desc: 'A river from the highest ground of the area downhill to the sea or a lake; roads cross it on bridges. Buildings and locks stand in its way.' },
      terrain: { name: 'Terrain', desc: 'Hills, a mountain range, a lowland, a plateau or a lake, blended softly into the land around. Biomes, cliffs and growth follow the generator’s rules; settlements and roads stay.' },
      biome: { name: 'Biome', desc: 'Forest, meadow, swamp, desert, snow or highland in the area with a natural border (or “automatic” from the climate). Growth follows the generator’s rules.' },
    } as Record<string, { name: string; desc: string }>,
    param: {
      region: 'Region', base: 'Style', size: 'Size', floors: 'Storeys', roof: 'Roof', kind: 'Growth', density: 'Density', clumps: 'Clumping',
      variety: 'Variety', replace: 'Replace existing', edge: 'Soft edge',
      site: 'Kind', trait: 'Livelihood', connect: 'Connect to roads', reach: 'Reach (tiles)', relief: 'Shape', strength: 'Strength', biome: 'Biome',
    } as Record<string, string>,
    opt: {
      keep: 'keep', auto: 'automatic', '0': 'small', '1': 'medium', '2': 'large',
      broadleaf: 'broadleaf forest', conifer: 'conifer forest', mixed: 'mixed forest', birch: 'birch grove', meadow: 'flowering meadow', shrubs: 'shrubs and heather',
      meadow_: 'meadow', forest: 'forest', snow: 'snow', desert: 'desert', coast: 'coast', town: 'town', mining: 'mining', farm: 'farm',
      oakvale: 'Oakvale', birchwood: 'Birchwood', goldwood: 'Goldwood', pinewood: 'Dark pinewoods', heath: 'Heath', fen: 'Fens', dunes: 'Dunes', frost: 'Frostland', highland: 'Highland',
      tile: 'clay tiles', shingle: 'shingle', thatch: 'thatch', slate: 'slate', moss: 'mossy shingle', flat: 'flat',
      timber: 'timber frame', plank: 'planks', painted: 'painted boards', log: 'logs', stone: 'stone', brick: 'brick', adobe: 'adobe',
      rect: 'rectangle', L: 'L', T: 'T', U: 'U',
      village: 'village', port: 'port', capital: 'capital', castle: 'castle', camp: 'bandit camp',
      'trait.farming': 'farming', 'trait.fishing': 'fishing', 'trait.mining': 'mining', 'trait.lumber': 'lumber', 'trait.market': 'market',
      'relief.hills': 'hills', mountains: 'mountain range', lowland: 'lowland', plateau: 'plateau', lake: 'lake',
      'biome.grass': 'meadow', 'biome.forest': 'forest', swamp: 'swamp', 'biome.desert': 'desert', 'biome.snow': 'snow', 'biome.hills': 'highland',
    } as Record<string, string>,
    problems: 'Checks', noProblems: 'No problems.',
    problem: { 'door-blocked': 'The door is blocked', 'door-isolated': 'No way leads from the door', overlap: 'Overlaps another object' } as Record<string, string>,
    conflict: { occupied: 'The place is taken', water: 'Cannot build in water or rock', edge: 'Off the map', locked: 'Locked object or area' } as Record<string, string>,
    confirmPublish: 'Publish the working map to the game? The current game map is backed up.',
    publishedOk: (r: number) => `Published: revision ${r}.`,
    savedOk: (r: number, n: number) => `Saved: revision ${r} (${n} files).`,
    saveFailed: 'Saving failed',
    nothingToSave: 'No changes to save.',
    leaveWarn: 'You have unsaved changes.',
    backups: 'Backups', restore: 'Restore', confirmRestore: 'Restore the working map from this backup? The current state is backed up first.',
    playHint: 'Play mode – Esc = back to the editor',
    noWalk: 'Nobody can stand here; pick a spot on land.',
    shortcuts: 'V select · H pan · A area · R/Shift+R turn · Del delete · Ctrl+D duplicate · L lock · Ctrl+Z/Y undo/redo · Ctrl+S save · Tab overview · P play · G grid',
    kind: {
      house: 'House', inn: 'Inn', castle: 'Castle', tower: 'Tower', darktower: 'Dark tower', ruins: 'Ruins', cave: 'Cave', well: 'Well', windmill: 'Windmill',
      lighthouse: 'Lighthouse', tent: 'Tent', campfire: 'Campfire', stall: 'Stall', sign: 'Signpost', fence: 'Fence', boat: 'Boat', smithy: 'Smithy', shop: 'Shop',
      chapel: 'Chapel', barn: 'Barn', statue: 'Statue', barrel: 'Barrel', crate: 'Crate', hay: 'Hay', woodpile: 'Woodpile', bench: 'Bench', lamp: 'Lamp', cart: 'Cart',
      flowers: 'Flowers', fishrack: 'Fish rack', nets: 'Nets', mine: 'Mine', minecart: 'Minecart', ore: 'Ore', stable: 'Stable', sawmill: 'Sawmill', logpile: 'Log pile',
      scarecrow: 'Scarecrow', fencev: 'Fence (vertical)', wall: 'Wall', wallv: 'Wall (vertical)', watchtower: 'Watchtower', guardhouse: 'Guardhouse', wagon: 'Wagon',
      weaponrack: 'Weapon rack', target: 'Target', banner: 'Banner', menhir: 'Menhir', shrine: 'Shrine', cairn: 'Cairn', obelisk: 'Obelisk', totem: 'Totem',
      oldoak: 'Ancient oak', shed: 'Shed', laundry: 'Laundry', chopblock: 'Chopping block', wheelbarrow: 'Wheelbarrow', beehive: 'Beehive', coop: 'Coop', tools: 'Tools',
      pillar: 'Pillar', chest: 'Chest', palisade: 'Palisade', palisadev: 'Palisade (vertical)', altar: 'Altar', tombstone: 'Tombstone', board: 'Notice board',
      gatearch: 'Gate', torch: 'Torch', lookout: 'Lookout', bonfire: 'Bonfire', logseat: 'Log seat', table: 'Table', hiderack: 'Hide rack', brokencart: 'Broken cart',
      debris: 'Debris', fountain: 'Fountain', gate: 'Gate', commandtent: 'Command tent', sacks: 'Sacks', workbench: 'Workbench', cage: 'Cage', leanto: 'Lean-to', meatrack: 'Meat rack',
    } as Record<string, string>,
    deco: ['', 'Broadleaf tree', 'Pine', 'Snowy pine', 'Rock', 'Bush', 'Cactus', 'Dead tree', 'Reeds', 'Peak', 'Birch', 'Autumn tree', 'Great oak', 'Willow', 'Palm',
      'Boulder', 'Stone', 'Mushrooms', 'Stump', 'Log', 'Fern', 'Tall grass', 'Bones', 'Crag', 'Heather', 'Lupin', 'Flowering bush', 'Fruit tree'],
    decoErase: 'Clear growth',
  },
};

export type EditorStrings = (typeof EDITOR)['cs'];
/** Texts of the world editor (a developer tool; not part of the game's interface). */
export function ed(): EditorStrings {
  return EDITOR[lang];
}

// ------------------------------------------------------------------ 32 px sample scene (developer tool)
const SAMPLE = {
  cs: {
    title: 'Ukázka 32×32',
    loading: 'Připravuji ukázkovou scénu…',
    help: 'WASD / šipky = chůze (Shift = běh) · klik = jdi sem · 1 kápě/helma · 2 štít · 3 meč · 4 plášť · 5 zbroj · G barvy',
    info: (z: number, t: string) => `Dlaždice 32×32 · postava 24×44 · zvětšení ×${z} · ${t}`,
  },
  en: {
    title: '32×32 sample',
    loading: 'Preparing the sample scene…',
    help: 'WASD / arrows = walk (Shift = run) · click = go here · 1 hood/helmet · 2 shield · 3 sword · 4 cloak · 5 armour · G colours',
    info: (z: number, t: string) => `Tiles 32×32 · figure 24×44 · zoom ×${z} · ${t}`,
  },
};
/** Texts of the 32 px sample scene (a developer tool). */
const DUM = {
  cs: { title: 'Výtvarný test: dům', help: 'WASD / šipky = chůze (Shift = běh) · klik = jdi sem · tři způsoby tvorby vedle sebe', labels: ['1 · procedurální (A)', '2 · vygenerovaný PNG (?raw = původní barvy)', '3 · geometrie + navržené textury'], missing: 'čeká na PNG: public/assets/test/dum-ext.png (zadání: docs/specifikace-dum.md)' },
  en: { title: 'Art test: a house', help: 'WASD / arrows = walk (Shift = run) · click = go here · three ways of making art side by side', labels: ['1 · procedural (A)', '2 · generated PNG (?raw = original colours)', '3 · geometry + designed textures'], missing: 'awaiting PNG: public/assets/test/dum-ext.png (brief: docs/specifikace-dum.md)' },
};
/** Texts of the house art test (nastroje/dum32). */
export function dumText(): (typeof DUM)['cs'] { return DUM[lang]; }

export function sampleText(): (typeof SAMPLE)['cs'] { return SAMPLE[lang]; }

// ------------------------------------------------------------------ usable things (src/world/objects.ts)
const OBJ = {
  cs: {
    names: {
      anvil: 'Kovadlina', grindstone: 'Brus', forge: 'Výheň', quench: 'Kád s vodou', coal: 'Dřevěné uhlí', bench: 'Lavice',
      barrel: 'Sud', sacks: 'Pytle', flour: 'Pytle mouky', crates: 'Bedny', firewood: 'Dříví', chopping: 'Špalek', trough: 'Koryto',
      hay: 'Seno', cart: 'Vozík', millstone: 'Mlýnský kámen', grave: 'Hrob', well: 'Studna',
    } as Record<string, string>,
    verbs: {
      sharpen: 'Nabrousit meč', repair: 'Vyklepat výstroj', wash: 'Opláchnout se', sit: 'Posadit se', search: 'Prohledat', read: 'Přečíst nápis',
      chop: 'Naštípat dříví', take: 'Vzít poleno', draw: 'Nabrat vodu', look: 'Prohlédnout', pray: 'Pomodlit se', warm: 'Zahřát se',
    } as Record<string, string>,
    done: {
      sharpen: 'Ostří se leskne. Meč je nabroušený.', repair: 'Pár ran kladivem a přezky drží jako nové.', wash: 'Voda je ledová, ale osvěží.',
      sit: 'Chvíli posedíš a posloucháš vesnici.', search: 'Nic užitečného, jen prach a pavučiny.', chop: 'Pár polen navíc na zimu.',
      take: 'Bereš si suché poleno.', draw: 'Vědro je plné studené vody.', pray: 'Chvíli stojíš v tichu.', warm: 'Teplo z výhně ti prohřeje ruce.',
    } as Record<string, string>,
    look: {
      anvil: 'Těžká kovadlina, okraje vyleštěné léty práce.', grindstone: 'Pískovcový brus na šlapání, kámen je ještě mokrý.',
      forge: 'Uhlíky pod popelem ještě dýchají.', quench: 'Voda je černá od okují.', coal: 'Hromada dřevěného uhlí pro výheň.',
      hay: 'Voní létem.', cart: 'Ruční vozík, jedno kolo trochu hapruje.', millstone: 'Náhradní běhoun, čeká, až se ten starý ohraje.',
    } as Record<string, string>,
    epitaphs: ['Zde odpočívá Bořek, kovář. Kladivo ztichlo.', 'Anežka, mlynářova žena. Mouka i laskavost.', 'Neznámý poutník. Došel.',
      'Vítek, utonul na jaře. Potok si ho vzal.', 'Starý Hamm. Byl tu dřív než brána.'],
    needs: (what: string): string => (what === 'sword' ? 'Potřebuješ meč.' : 'Něco ti chybí.'),
    key: 'E',
  },
  en: {
    names: {
      anvil: 'Anvil', grindstone: 'Grindstone', forge: 'Forge', quench: 'Quench tub', coal: 'Charcoal', bench: 'Bench',
      barrel: 'Barrel', sacks: 'Sacks', flour: 'Flour sacks', crates: 'Crates', firewood: 'Firewood', chopping: 'Chopping block', trough: 'Trough',
      hay: 'Hay', cart: 'Handcart', millstone: 'Millstone', grave: 'Grave', well: 'Well',
    } as Record<string, string>,
    verbs: {
      sharpen: 'Sharpen sword', repair: 'Mend gear', wash: 'Wash', sit: 'Sit down', search: 'Search', read: 'Read inscription',
      chop: 'Chop wood', take: 'Take a log', draw: 'Draw water', look: 'Look', pray: 'Pray', warm: 'Warm up',
    } as Record<string, string>,
    done: {
      sharpen: 'The edge gleams. Your sword is sharp.', repair: 'A few hammer blows and the buckles hold like new.', wash: 'The water is icy, but it wakes you up.',
      sit: 'You sit a while and listen to the village.', search: 'Nothing useful, only dust and cobwebs.', chop: 'A few more logs for the winter.',
      take: 'You take a dry log.', draw: 'The bucket is full of cold water.', pray: 'You stand a while in silence.', warm: 'The heat of the forge warms your hands.',
    } as Record<string, string>,
    look: {
      anvil: 'A heavy anvil, its edges polished by years of work.', grindstone: 'A treadle sandstone grinder, the stone still wet.',
      forge: 'Embers still breathe under the ash.', quench: 'The water is black with scale.', coal: 'A heap of charcoal for the forge.',
      hay: 'It smells of summer.', cart: 'A handcart, one wheel wobbles a little.', millstone: 'A spare runner stone, waiting for the old one to wear out.',
    } as Record<string, string>,
    epitaphs: ['Here lies Borek, smith. The hammer fell silent.', 'Agnes, the miller\'s wife. Flour and kindness.', 'An unknown pilgrim. Arrived.',
      'Vitek, drowned in spring. The brook took him.', 'Old Hamm — here before the gate.'],
    needs: (what: string): string => (what === 'sword' ? 'You need a sword.' : 'Something is missing.'),
    key: 'E',
  },
};
/** Names, verbs and messages of usable things. */
export function objText(): (typeof OBJ)['cs'] { return OBJ[lang]; }
