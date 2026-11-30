import { PoiKind } from './types';

/** Czech-sounding place names built from roots and endings. Deterministic via the supplied rng. */

const ROOTS = [
  'Lip', 'Bor', 'Dub', 'Jas', 'Kamen', 'Vrb', 'Mlýn', 'Břez', 'Zlat', 'Stud', 'Smrk', 'Javor', 'Hlin', 'Rokyt', 'Ol',
  'Buk', 'Jedl', 'Lesk', 'Strán', 'Vod', 'Luh', 'Hor', 'Dol', 'Ryb', 'Med', 'Krás', 'Chlum', 'Vys', 'Bystř', 'Lom',
  'Hloub', 'Jezer', 'Skal', 'Trav', 'Mok', 'Ostr', 'Klen', 'Jarn', 'Vlč', 'Sokol', 'Kos', 'Sov', 'Hrušk', 'Třešn',
  'Ječm', 'Žit', 'Mech', 'Kapr', 'Bobr', 'Zubr', 'Dráč', 'Vran', 'Rus', 'Černo', 'Bělo', 'Modro',
];
const VILLAGE_END = ['ová', 'ice', 'any', 'ov', 'ín', 'ná', 'ec', 'ník', 'ky', 'nice', 'ovec', 'ovice', 'iny', 'ná Lhota', 'ov Dvůr'];
const CASTLE_END = ['štejn', 'berk', 'hrad', 'ov', 'ec', 'perk', 'ín', 'burk', 'stein'];
const REGION_END = ['sko', 'ovsko', 'icko', 'ansko', 'ensko', 'ovina', 'ánie'];
const WILD_END = ['ová', 'ec', 'ín', 'ky', 'ná', 'ov'];

export class NameGen {
  private used = new Set<string>();
  constructor(private rnd: () => number) {}

  /** root + ending, without doubled letters at the seam ("Smrk" + "ky" -> "Smrky") */
  private join(root: string, end: string): string {
    return root.slice(-1).toLowerCase() === end[0] ? root + end.slice(1) : root + end;
  }

  private pick<T>(a: T[]): T {
    return a[Math.floor(this.rnd() * a.length)];
  }

  private fresh(make: () => string): string {
    for (let i = 0; i < 50; i++) {
      const n = make();
      if (!this.used.has(n)) { this.used.add(n); return n; }
    }
    const n = make() + ' ' + (this.used.size + 1);
    this.used.add(n);
    return n;
  }

  region(): string {
    return this.fresh(() => this.join(this.pick(ROOTS), this.pick(REGION_END)));
  }

  name(kind: PoiKind): string {
    switch (kind) {
      case 'castle':
        return this.fresh(() => this.join(this.pick(ROOTS), this.pick(CASTLE_END)));
      case 'capital':
      case 'village':
      case 'port':
        return this.fresh(() => this.join(this.pick(ROOTS), this.pick(VILLAGE_END)));
      default:
        return this.fresh(() => this.join(this.pick(ROOTS), this.pick(WILD_END)));
    }
  }
}
