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
