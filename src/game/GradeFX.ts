import Phaser from 'phaser';

/**
 * Colour grading for the whole world view (WebGL only; the Canvas renderer simply skips it).
 *
 * One cheap per-pixel pass, no blur, so the pixel art keeps its hard edges:
 *  - tames over-saturated colours, greens most of all
 *  - a gentle filmic S-curve for contrast and depth
 *  - split toning: warm sunlit highlights, cool coloured shadows
 *  - a soft tint that follows the time of day
 *  - a very discreet vignette
 * Night darkness itself is still done by DayNight's multiply layer, so lamps and fires drawn above
 * it keep their glow.
 */

const FRAG = `
#define SHADER_NAME WYRM_GRADE_FS
precision mediump float;
uniform sampler2D uMainSampler;
uniform vec2 uResolution;
uniform vec3 uWarm;       // added to highlights (sunlight colour)
uniform vec3 uCool;       // added to shadows (sky-lit shade colour)
uniform vec3 uTone;       // overall multiply tint for the hour
uniform float uSat;       // overall saturation
uniform float uGreenTame; // extra desaturation for green-dominated pixels
uniform float uContrast;  // strength of the S-curve
uniform float uVignette;
varying vec2 outTexCoord;

void main() {
  vec4 px = texture2D(uMainSampler, outTexCoord);
  vec3 c = px.rgb;
  float L = dot(c, vec3(0.2126, 0.7152, 0.0722));

  // saturation: pull everything a little towards grey, green-dominant pixels a little more
  float green = clamp(c.g - max(c.r, c.b), 0.0, 1.0);
  float sat = uSat * (1.0 - uGreenTame * smoothstep(0.03, 0.22, green));
  // bright warm lights (fire, lamps, lit windows) keep their full colour
  float glow = smoothstep(0.55, 0.85, L) * smoothstep(0.08, 0.3, c.r - c.b);
  sat = mix(sat, 1.08, glow);
  c = mix(vec3(L), c, sat);

  // filmic S-curve around mid-grey: deeper shadows, brighter lights, same mid-tones
  vec3 s = c * c * (3.0 - 2.0 * c);
  c = mix(c, s, uContrast);

  // split toning
  float hi = smoothstep(0.38, 0.92, L);
  float lo = 1.0 - smoothstep(0.06, 0.5, L);
  c += uWarm * hi + uCool * lo;

  c *= uTone;

  // vignette: aspect-correct, starts far from the centre, never more than a slight darkening
  vec2 q = outTexCoord - 0.5;
  q.x *= uResolution.x / uResolution.y;
  float v = smoothstep(0.5, 1.15, length(q) * 1.25);
  c *= 1.0 - uVignette * v;

  gl_FragColor = vec4(clamp(c, 0.0, 1.0), px.a);
}
`;

export interface Grade { warm: [number, number, number]; cool: [number, number, number]; tone: [number, number, number]; sat: number; greenTame: number; contrast: number; vignette: number }

/** Keyframes by hour; values are blended between neighbours. */
const KEYS: [number, Grade][] = [
  [0, { warm: [0, 0, 0.01], cool: [-0.01, 0.0, 0.035], tone: [0.97, 0.98, 1.02], sat: 0.78, greenTame: 0.25, contrast: 0.14, vignette: 0.2 }],
  [5.5, { warm: [0.01, 0, 0.01], cool: [-0.005, 0.0, 0.03], tone: [0.98, 0.97, 1.02], sat: 0.82, greenTame: 0.25, contrast: 0.12, vignette: 0.18 }],
  [7, { warm: [0.05, 0.022, -0.01], cool: [-0.012, 0.004, 0.03], tone: [1.02, 0.99, 0.98], sat: 0.92, greenTame: 0.24, contrast: 0.14, vignette: 0.14 }],
  [10, { warm: [0.035, 0.018, -0.012], cool: [-0.014, 0.004, 0.028], tone: [1.0, 1.0, 0.99], sat: 0.94, greenTame: 0.25, contrast: 0.16, vignette: 0.12 }],
  [14, { warm: [0.03, 0.018, -0.008], cool: [-0.014, 0.006, 0.03], tone: [1.0, 1.0, 1.0], sat: 0.94, greenTame: 0.25, contrast: 0.16, vignette: 0.12 }],
  [17.5, { warm: [0.06, 0.028, -0.02], cool: [-0.01, 0.0, 0.03], tone: [1.02, 0.99, 0.96], sat: 0.94, greenTame: 0.24, contrast: 0.17, vignette: 0.14 }],
  [19.3, { warm: [0.05, 0.012, 0.0], cool: [-0.006, -0.004, 0.04], tone: [1.0, 0.97, 1.0], sat: 0.84, greenTame: 0.28, contrast: 0.15, vignette: 0.17 }],
  [21, { warm: [0, 0, 0.01], cool: [-0.01, 0.0, 0.035], tone: [0.97, 0.98, 1.02], sat: 0.78, greenTame: 0.25, contrast: 0.14, vignette: 0.2 }],
  [24, { warm: [0, 0, 0.01], cool: [-0.01, 0.0, 0.035], tone: [0.97, 0.98, 1.02], sat: 0.78, greenTame: 0.25, contrast: 0.14, vignette: 0.2 }],
];

export function gradeAt(hour: number): Grade {
  let k = 0;
  while (k < KEYS.length - 2 && KEYS[k + 1][0] <= hour) k++;
  const [h0, a] = KEYS[k], [h1, b] = KEYS[k + 1];
  const t = Math.min(1, Math.max(0, (hour - h0) / (h1 - h0)));
  const l = (x: number, y: number) => x + (y - x) * t;
  const l3 = (x: number[], y: number[]) => [l(x[0], y[0]), l(x[1], y[1]), l(x[2], y[2])] as [number, number, number];
  return { warm: l3(a.warm, b.warm), cool: l3(a.cool, b.cool), tone: l3(a.tone, b.tone), sat: l(a.sat, b.sat), greenTame: l(a.greenTame, b.greenTame), contrast: l(a.contrast, b.contrast), vignette: l(a.vignette, b.vignette) };
}

export class GradeFX extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline {
  grade: Grade = gradeAt(12);

  constructor(game: Phaser.Game) {
    super({ game, name: 'WyrmGrade', fragShader: FRAG });
  }

  onPreRender(): void {
    const g = this.grade;
    this.set2f('uResolution', this.renderer.width, this.renderer.height);
    this.set3f('uWarm', g.warm[0], g.warm[1], g.warm[2]);
    this.set3f('uCool', g.cool[0], g.cool[1], g.cool[2]);
    this.set3f('uTone', g.tone[0], g.tone[1], g.tone[2]);
    this.set1f('uSat', g.sat);
    this.set1f('uGreenTame', g.greenTame);
    this.set1f('uContrast', g.contrast);
    this.set1f('uVignette', g.vignette);
  }
}
