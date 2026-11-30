/**
 * The show of a cosmetic summon theme, on top of the rarity's own reveal: what plays in a battle and what the shop previews. The
 * pieces keep off the cat's body or are gone as it appears, so the sticker is never covered for long.
 */
import { Ease } from '@/fx/curves';
import type { EmitDef, ParticleSystem } from '@/fx';
import { Hue } from '@/fx/palette';
import { fxSettings } from '@/fx/settings';
import { mixColor } from '@/core/math';
import { Color, TapeColors } from '@/ui/theme';
import { themeOf, type FxThemeSpec } from './palette';

const TAU = Math.PI * 2;

interface Part {
  def: EmitDef;
  /** Where it starts, from the cat's centre. */
  dx?: number;
  dy?: number;
  /** More pieces on a higher rank, half as many while the player taps fast. The others are the show itself and always play whole. */
  grows?: true;
  /** Left out while the player taps fast and on the low tier. */
  rich?: boolean;
}

/** A flower opens round the cat, and its petals drift down. */
function petals(): Part[] {
  const colors = themeOf('fx_gem1').colors;
  const loose = { tex: 'petal', prio: 1, colors: [Hue.cream], palette: colors, rot: [0, TAU], fadeIn: 0.04, fadeOut: 0.3 } as const;
  const flower = Array.from({ length: 8 }, (_, i): Part => {
    const a = (i / 8) * TAU;
    return {
      dx: Math.cos(a) * 44,
      dy: Math.sin(a) * 44,
      def: {
        tex: 'petal', prio: 2, count: 1, life: 0.62, dir: a, spread: 0, speed: 150, drag: 4.2, size: 16, sizeEnd: 40, sizeEase: Ease.cubicOut,
        rot: a + Math.PI / 2, colors: [colors[i % 2] as number], alpha: 0.95, fadeIn: 0.04, fadeOut: 0.35,
      },
    };
  });
  return [
    ...flower,
    {
      dy: -150,
      grows: true,
      def: {
        ...loose, count: 12, life: [1, 1.7], delay: [0.1, 0.45], shape: { type: 'rect', w: 210, h: 40 }, speed: [40, 90], dir: Math.PI / 2, spread: 0.5,
        gravity: 70, drag: 0.6, size: [16, 28], sizeEnd: [12, 18], spin: [-2.5, 2.5], sway: { amp: [12, 26], freq: [0.7, 1.4] },
      },
    },
    {
      grows: true,
      def: {
        ...loose, count: 8, life: [0.6, 1], shape: { type: 'ring', r: 48, width: 8 }, speed: [200, 380], drag: 2.4, gravity: 130, size: [14, 26],
        sizeEnd: [9, 14], spin: [-5, 5],
      },
    },
  ];
}

/** Seconds a shooting star is in the air, and where it comes from. */
const FALL = 0.2;
const FROM = { x: -200, y: -330 };

/** A star with a tail dives onto the cell and breaks into stars. */
function stars(): Part[] {
  const colors = themeOf('fx_gem2').colors;
  const gold = colors[0] as number;
  const a = Math.atan2(-FROM.y, -FROM.x);
  const flight = { prio: 2, count: 1, life: FALL, dir: a, spread: 0, speed: Math.hypot(FROM.x, FROM.y) / FALL, fadeIn: 0 } as const;
  const tail = (length: number, width: number, color: number): Part => ({
    dx: FROM.x,
    dy: FROM.y,
    def: { ...flight, tex: 'tail', size: length, sizeEnd: length, sizeY: width, sizeYEnd: width, rot: a, colors: [color], alpha: 0.9, fadeOut: 0.1 },
  });
  return [
    tail(300, 40, gold),
    tail(230, 20, Hue.cream),
    { dx: FROM.x, dy: FROM.y, def: { ...flight, tex: 'star', size: 62, sizeEnd: 76, spin: 9, colors: [gold], fadeOut: 0.02 } },
    {
      def: {
        tex: 'starburst', prio: 2, count: 1, life: 0.18, delay: FALL, size: 60, sizeEnd: 190, sizeEase: Ease.cubicOut, rot: [0, TAU], colors: [Hue.cream, gold],
        alpha: 0.5, fadeIn: 0, fadeOut: 0.8,
      },
    },
    {
      grows: true,
      def: {
        tex: 'star', prio: 1, count: 14, life: [0.6, 1.1], delay: FALL, shape: { type: 'ring', r: 48, width: 8 }, speed: [200, 480], drag: 2.6, gravity: 140,
        size: [24, 46], sizeEnd: [12, 18], rot: [0, TAU], spin: [-6, 6], colors: [Hue.cream], palette: colors, fadeIn: 0.04, fadeOut: 0.3,
      },
    },
    {
      dx: -90,
      dy: -150,
      grows: true,
      def: {
        tex: 'sparkle', prio: 1, count: 8, life: [0.5, 0.9], delay: [0.04, FALL], shape: { type: 'rect', w: 60, h: 120 }, speed: [10, 60], gravity: 90,
        size: [18, 32], sizeEnd: [4, 8], rot: [0, TAU], colors: [Hue.cream], palette: colors, fadeIn: 0.04, fadeOut: 0.4,
      },
    },
  ];
}

/** The foam has boiled this long when the cat lands; a bubble then swells out of it and pops. */
const BOIL = 0.3;
const SWELL = BOIL + 0.06;
const POP = SWELL + 0.54;
const UP = -Math.PI / 2;
/** `soap` and `foam` carry their own colours. */
const AS_PAINTED = [Hue.cream];

/** [dx, dy, size, seconds until it starts, seconds it lives, 1 = rich]: one heap of foam, uneven as foam is. It covers the empty cell, its middle dies down as the cat appears, and what lies at the sides and the feet pops one by one. */
const FOAM: ReadonlyArray<readonly [number, number, number, number, number, 0 | 1]> = [
  // The middle.
  [-14, -22, 48, 0.06, 0.36, 0], [20, -16, 54, 0.1, 0.34, 0], [-20, -44, 26, 0.16, 0.24, 1], [12, -46, 20, 0.2, 0.22, 1],
  [-2, 10, 60, 0.02, 0.4, 0], [-36, 4, 42, 0.12, 0.36, 1], [38, 8, 46, 0.06, 0.36, 1], [6, 34, 46, 0, 0.44, 1],
  // Left: a big puff with smaller ones grown on it.
  [-60, 26, 58, 0.04, 1.0, 0], [-84, 40, 40, 0.1, 0.82, 1], [-44, 42, 34, 0.08, 1.14, 1], [-70, 4, 26, 0.18, 0.62, 1],
  [-66, 52, 46, 0.12, 0.94, 0], [-96, 56, 22, 0.2, 0.58, 1], [-44, 62, 24, 0.16, 0.86, 1], [-82, 64, 18, 0.26, 0.74, 1],
  // Right: another shape, lower and wider.
  [62, 34, 48, 0.06, 0.92, 0], [86, 46, 50, 0.08, 1.1, 0], [48, 52, 38, 0.1, 0.8, 1], [78, 18, 22, 0.22, 0.5, 1],
  [68, 60, 34, 0.14, 1.04, 1], [104, 60, 24, 0.18, 0.7, 1], [90, 68, 20, 0.22, 0.88, 1], [44, 66, 18, 0.2, 0.66, 1],
  // Low in front, small, with gaps.
  [-22, 64, 26, 0.14, 0.72, 1], [-4, 68, 16, 0.24, 0.6, 1], [20, 66, 22, 0.18, 0.84, 1],
  // Bubbling on top of the sides while they last.
  [-58, 0, 16, 0.42, 0.26, 1], [66, 12, 18, 0.5, 0.28, 1], [-74, 16, 18, 0.62, 0.28, 1], [88, 20, 14, 0.7, 0.26, 1], [-52, 20, 14, 0.8, 0.24, 1],
];
/** [dx, dy, size, delay, seconds, px/s up, sway px, sway Hz]: the small bubbles that bob up out of the pop, each in its own way. */
const DRIFT: ReadonlyArray<readonly [number, number, number, number, number, number, number, number]> = [
  [-64, -24, 76, 0, 1.25, 112, 20, 0.95],
  [66, -14, 58, 0.08, 1.5, 84, 27, 1.2],
  [-16, -60, 46, 0.2, 1.05, 165, 16, 1.6],
  [34, -74, 66, 0.14, 1.35, 138, 30, 0.75],
];

/** Bath foam boils up, a soap bubble swells out of it round the cat and pops, and four small ones bob away. */
function bubbles(): Part[] {
  const foam = FOAM.map(([dx, dy, size, delay, life, rich], i): Part => ({
    dx, dy, rich: rich === 1,
    def: {
      tex: 'foam', prio: 1, count: 1, life, delay, dir: UP, spread: 0, speed: dy < 0 ? 30 : 10, drag: 2, size: size * 0.15, sizeEnd: size, colors: AS_PAINTED, fadeIn: 0.04,
      fadeOut: 0.1,
      // Springs up, trembles, and shrinks away at the end; no two in step.
      sizeEase: (k) => (k < 0.24 ? Ease.backOut(k / 0.24) : 1 + 0.07 * Math.sin((k - 0.24) * (14 + life * 14) + i * 1.7) - Math.max(0, k - 0.8) * 2.2),
    },
  }));
  // The puffs further down lie over the ones behind.
  foam.sort((a, b) => (a.dy ?? 0) - (b.dy ?? 0));
  const popY = -26;
  const rays = Array.from({ length: 8 }, (_, i): Part => {
    const a = (i / 8) * TAU + UP;
    return {
      dx: Math.cos(a) * 78, dy: popY + Math.sin(a) * 78, rich: true,
      def: {
        tex: 'spark', prio: 1, count: 1, life: 0.3, delay: POP, dir: a, spread: 0, speed: 420, drag: 5.5, size: 46, sizeEnd: 14, sizeY: 13, sizeYEnd: 6, rot: a,
        colors: [mixColor(Color.teal, Color.tealDark, 0.35)], fadeIn: 0, fadeOut: 0.4,
      },
    };
  });
  const drift = DRIFT.map(([dx, dy, size, delay, life, speed, amp, freq], i): Part => ({
    dx, dy, rich: i > 1,
    def: {
      tex: 'soap', prio: 2, count: 1, life, delay: POP + delay, dir: UP, spread: 0, speed, drag: 0.5, size: size * 0.2, sizeEnd: size * 1.28, sway: { amp, freq }, colors: AS_PAINTED,
      fadeIn: 0.05, fadeOut: 0.06,
      // Swells, stays, and snaps open in the last moment: it pops wherever it has drifted to.
      sizeEase: (k) => (k < 0.18 ? 0.78 * Ease.backOut(k / 0.18) : 0.78 + 0.22 * Math.max(0, (k - 0.94) / 0.06)),
    },
  }));
  return [
    ...foam,
    {
      dy: 18,
      def: {
        tex: 'soap', prio: 2, count: 1, life: POP - SWELL, delay: SWELL, dir: UP, spread: 0, speed: 92, drag: 1.2, size: 8, sizeEnd: 160, colors: AS_PAINTED, fadeIn: 0.02, fadeOut: 0.03,
        sizeEase: (k) => Ease.cubicOut(Math.min(1, k / 0.72)),
      },
    },
    {
      dy: popY,
      def: {
        tex: 'ring', prio: 2, count: 1, life: 0.34, delay: POP, size: 150, sizeEnd: 270, sizeEase: Ease.cubicOut, colors: [TapeColors.pink.base], alpha: 0.9, fadeIn: 0, fadeOut: 0.75,
      },
    },
    ...rays,
    ...drift,
  ];
}

/** Built on first use and kept: nothing is made per summon. */
const built: Partial<Record<FxThemeSpec['index'], Part[]>> = {};

function partsOf(theme: FxThemeSpec): Part[] {
  switch (theme.index) {
    case 1: return (built[1] ??= petals());
    case 2: return (built[2] ??= stars());
    case 3: return (built[3] ??= bubbles());
    default: return [];
  }
}

/** Seconds before the cat's landing that the theme's show begins. */
export function themeLead(theme: FxThemeSpec): number {
  return theme.index === 2 ? FALL : theme.index === 3 ? BOIL : 0;
}

/**
 * `tier` 0..4 of the cat; `lite` while the player taps fast; `late` seconds of the lead are already gone (a merge, a free cat): the foam starts
 * that far in, so it still clears as the cat appears. (A star that set off late has its whole way to fly.)
 */
export function playTheme(ps: ParticleSystem, theme: FxThemeSpec, x: number, y: number, tier: number, lite = false, scale = 1, late = 0): void {
  const s = scale * (1 + tier * 0.08);
  // The low tier's budget (120 pieces) keeps the rarity's own reveal whole: only the loose pieces give way.
  const low = fxSettings.tier === 'low';
  const count = (lite ? 0.5 : 1) * (1 + tier * 0.18) * (low ? 0.35 : 1);
  for (const p of partsOf(theme)) {
    if (p.rich && (lite || low)) continue;
    ps.burst(p.def, x + (p.dx ?? 0) * s, y + (p.dy ?? 0) * s, { scale: s, count: p.grows ? count : 1, delay: theme.index === 3 ? -late : 0 });
  }
}
