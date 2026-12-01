import Phaser from 'phaser';
import { CharacterDef, Dir, LayerSheet, frameIndex, layerZ, resolveDir } from '../gfx/sheets';

interface Layer { name: string; sheet: LayerSheet; key: string; cols: number; sprite: Phaser.GameObjects.Sprite }

/**
 * A character drawn from image spritesheets, one sprite per worn layer (body, boots, armour,
 * helmet, weapons...). All layers play the same animation frame and stand on the same feet point;
 * their order follows the direction faced. Swapping equipment is swapping layers: no new art for
 * every combination, and new layers need no code.
 */
export class LayeredActor {
  private layers = new Map<string, Layer>();
  private worn = new Set<string>();
  dir: Dir = 's';
  private anim = 'idle';
  private t = 0;
  /** Feet position in art pixels. */
  x = 0; y = 0;

  private constructor(readonly def: CharacterDef) {}

  /** Load a character (its JSON and every layer it offers) from a folder URL. */
  static async load(scene: Phaser.Scene, base: string): Promise<LayeredActor> {
    const def = (await (await fetch(new URL('postava.json', base))).json()) as CharacterDef;
    const actor = new LayeredActor(def);
    const sheets = await Promise.all(Object.entries(def.layers).map(async ([name, file]) => [name, (await (await fetch(new URL(file, base))).json()) as LayerSheet] as const));
    for (const [name, sheet] of sheets) scene.load.spritesheet(`${def.name}:${name}`, new URL(sheet.image, base).href, { frameWidth: sheet.frame[0], frameHeight: sheet.frame[1] });
    await new Promise<void>((res) => { scene.load.once('complete', () => res()); scene.load.start(); });
    for (const [name, sheet] of sheets) {
      const key = `${def.name}:${name}`, img = scene.textures.get(key).getSourceImage() as HTMLImageElement;
      const sprite = scene.add.sprite(0, 0, key, 0).setOrigin(sheet.anchor[0] / sheet.frame[0], sheet.anchor[1] / sheet.frame[1]).setVisible(false);
      actor.layers.set(name, { name, sheet, key, cols: Math.floor(img.width / sheet.frame[0]), sprite });
    }
    actor.wear(def.wear);
    return actor;
  }

  /** Put on exactly these layers (one per slot: a later one replaces an earlier one in the same slot). */
  wear(names: string[]): void {
    const bySlot = new Map<string, string>();
    for (const n of names) { const l = this.layers.get(n); if (l) bySlot.set(l.sheet.slot, n); }
    this.worn = new Set(bySlot.values());
    for (const l of this.layers.values()) l.sprite.setVisible(this.worn.has(l.name));
  }
  /** Toggle one layer on or off. */
  toggle(name: string): void {
    const names = [...this.worn];
    this.wear(this.worn.has(name) ? names.filter((n) => n !== name) : [...names, name]);
  }
  get wearing(): string[] { return [...this.worn]; }

  /** Advance the animation: `speed` 0 stands idle, 1 walks at the drawn pace, about 1.8 runs (when the sheets have a run). */
  update(dtMs: number, dir: Dir, speed: number): void {
    const any0 = this.layers.values().next().value as Layer;
    const canRun = !!any0?.sheet.animations.run;
    const anim = canRun && speed > 1.35 ? 'run' : speed > 0.05 ? 'walk' : 'idle';
    if (anim !== this.anim) { this.anim = anim; this.t = 0; }
    this.dir = dir;
    const any = this.layers.values().next().value as Layer;
    const a = any.sheet.animations[anim] ?? any.sheet.animations.idle;
    this.t += (dtMs / 1000) * a.fps * (anim === 'walk' ? speed : anim === 'run' ? speed / 1.8 : 1);
    const frame = Math.floor(this.t) % a.frames;
    // depth: the feet decide who stands in front; within the figure the layer order of this direction
    const base = 10 + this.y / 100000;
    for (const l of this.layers.values()) {
      if (!this.worn.has(l.name)) continue;
      const { flip } = resolveDir(l.sheet, dir);
      l.sprite.setFrame(frameIndex(l.sheet, l.cols, anim, dir, frame)).setFlipX(flip).setPosition(this.x, this.y).setDepth(base + layerZ(l.sheet, dir) / 1e7);
    }
  }
}
