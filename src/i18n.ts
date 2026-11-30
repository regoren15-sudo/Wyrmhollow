export type Lang = 'cs' | 'en';

const STRINGS = {
  cs: {
    loading: 'Tvořím svět…',
    biome: ['Hlubiny', 'Moře', 'Řeka', 'Brod', 'Pláž', 'Louky', 'Les', 'Bažiny', 'Poušť', 'Vrchoviny', 'Sněžné pláně', 'Hory'],
    seed: 'Semínko světa',
    newWorld: 'Nový svět',
    close: 'Zavřít',
    worldMap: 'Mapa světa',
    hint: 'Šipky / WASD nebo klepni na mapu',
  },
  en: {
    loading: 'Forging the world…',
    biome: ['Deep sea', 'Sea', 'River', 'Ford', 'Beach', 'Meadows', 'Forest', 'Swamp', 'Desert', 'Highlands', 'Snowfields', 'Mountains'],
    seed: 'World seed',
    newWorld: 'New world',
    close: 'Close',
    worldMap: 'World map',
    hint: 'Arrows / WASD or tap the map',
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
