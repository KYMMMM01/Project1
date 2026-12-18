/**
 * Knock It Off!, the frost queen's scene (docs/design_skills_v2.md 3.8): the queen stares straight at us, pushes a glass off the edge with one
 * paw, it breaks where the chilled enemies are thickest and a shard flies into every chilled enemy within reach: a slowed one cracks, a frozen one
 * shatters out of its ice, and the chill is gone from them.
 *
 * THE SIMULATION IS EARLY. It does the whole of a cast in the tick of the `spCast`: it announces the cast FIRST (while the scene hears it the shard
 * enemies are still on the field and still chilled: the scene reads them in that window, a test pins the order), then the damage is dealt, the `hit`s are
 * sent and the chill is spent (an enemy that survived has `slow` 0 and `frozen` false) before the picture has got anywhere. So the picture keeps up the
 * pretence for the half second the glass needs:
 *   - every shard's enemy keeps wearing its ice (a block for a frozen one, a frost coat and the snowflake sticker for a slowed one) from the cast
 *     tick until its shard lands (`Ice`; the enemy's own tint and sticker are gone at once, so this is what the player sees);
 *   - its damage number waits for the shard (`numberHold.ts`: the combat director asks before it shows any number, the scene releases them);
 *   - an enemy the shard kills was killed by the simulation in that same tick, and its ordinary death staging (the director's puff, the fish
 *     flying to the counter, the field's shrinking body) cannot be held back: so the frame after the cast its ice takes the enemy's own picture
 *     (tinted pale) as a frozen STATUE, which stands until the shard shatters it. The reward and the puff come early; the number and the break
 *     come with the shard. (In the common case, ordinary enemies against a queen's 3 to 5 D, this is what the player sees.)
 *
 * Moment by moment (1x; one clock `T` for the throw, the battle's clock with a floor in real seconds, `span.ts`):
 *   0.00  a pair of deadpan half-lidded eyes in a bubble over the queen's head (she stares at us) and the glass appears on the edge of her tile,
 *         on the side of the impact;
 *   0.10  one paw reaches out from the tile ... 0.18 TOCK: it pushes, the glass tips (a small tap), the paw withdraws;
 *   0.20  the glass tumbles through the air to the impact in a high arc (0.24 to 0.42 s by the distance), its shadow growing on the ground there;
 *   +F    it breaks: a cold burst, a crack star on the floor, a ring that runs out to the reach of the shards, a nudge; the glass's pieces fly:
 *   +0.03 per enemy, nearest first, a painted ice shard flies from the impact to each shard's enemy (0.14 to 0.26 s), homing on where it is;
 *         each shard LANDS: the ice breaks (a frozen enemy: a big flat star, crystals and a ring; a slowed one: a small star and a few chips),
 *         the sticker goes, and the number the enemy was holding is shown.
 *
 * THE FORM, Tap, Tap, Fridge Drop! (`data.part`): the queen does not throw here. A CUP is a small single glass that drops straight down on its one
 * enemy in 0.2 s and breaks into a few chips; the chill stays, so there is no ice to keep, only the enemy's number waits for the landing.
 * The last beat ('cupboard' in the data, drawn as a FRIDGE) is the strongest moment, so it is ONE big fridge that BURSTS (owner, 2026-12-16): it
 * appears high above the landing the sim chose (`impactX`, `impactY`), winds up and wobbles, then plunges stretched long with its shadow growing
 * and darkening on the floor and chunks of frost torn off it. At the landing: a hit-stop of a few frames, a white flash, a hard shake, and the
 * fridge is gone: six torn, jagged pieces of its own picture (freezer door with the cat magnet, main door with the fish, a side panel, the snowy top,
 * a foot, a small chunk), each outlined in the art's dark ink, fly mostly sideways and a little up at their own speeds and spins, land once, bounce
 * a little and fade; a frost shockwave and a dotted ring run out to `data.radius` (the sim's reach, read from the event), ice crystals (the painted
 * `shot_ice`, standing upright) pop up in three uneven clumps inside it, the painted frost zone lies on the floor for about the freeze time,
 * snow hangs in the air, and every enemy inside the radius is frozen the way the floor shows it (owner, 2026-12-16): frost creeps up its own body
 * from the feet (a copy of its own picture laid exactly over it, deep icy blue, revealed upward in about a quarter second) with a few tiny white
 * glints at uneven moments, then a flat ice sheet spreads out under its feet on the floor layer (an uneven blob wider than the body, a couple of
 * chips at its rim). It holds for the freeze (1.5 s, an elite's half), then thaws: the blue drains off the body from the top down and the sheet
 * cracks and melts. No cage standing over it. At the landing a shard still flies from it to every chilled enemy of the path at uneven gaps (a few
 * together, a few straggling) so far ones are hit too.
 *
 * Pictures are painted in code (`knockArt.ts`) or the game's own (`shot_ice`, the flat star, the atlas's crystals). The pieces are pooled (3
 * throws, 22 shards with their ice, 3 crack stars, 12 fridge pieces, 12 spikes, 3 frost patches, 22 frozen enemies with their body overlay, ice sheet and crack); the sparks and chips are the particle pool's (priority 1), the quality tier thins them
 * and caps the shards (8, 14, 22); reduced motion: the glass appears where it breaks, the shards do not fly, nothing shakes or tumbles (the fridge stands a moment, then a white star, the frost patch, the blue bodies and the ice sheets appear whole and fade).
 * A defeat or a victory cuts everything off, shows the numbers it was holding and leaves nothing on the field.
 */
import { CanvasSource, ColorMatrixFilter, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { hasTex, tex } from '@/core/assets';
import { TAU, lighten, mixColor } from '@/core/math';
import { Ease } from '@/core/tween';
import { Trauma, fxTex, screenFx, type EmitDef } from '@/fx';
import { Hue } from '@/fx/palette';
import { Color } from '@/ui/theme';
import { paint } from '@/fx/paint';
import { SP_ROWS, type EnemyState, type SpKnockShard } from '@/game';
import { FIELD_H, FIELD_W } from '@/game/geometry';
import { bodyX, barWidth } from '../../field/policy';
import { enemyTextureKey } from '../../field/enemyView';
import { fieldArt } from '../../field/art';
import { BLOCK_SIZE, knockArt, type KnockArt } from '../../knockArt';
import { Gate, enemyInfo } from '../stage';
import { numberHoldsOf, type NumberHolds } from './numberHold';
import { Piece, Pieces, SpritePiece } from './runPieces';
import { NIGHT_LABEL, type SpCastOf, type SpEnv, type SpScene, type SpSceneFactory } from './types';

/** The throw's moments, in seconds of its own clock `T` (battle seconds at 1x). */
const STARE_END = 0.26;
const PAW_OUT = 0.1;
const PAW_TAP = 0.18;
const PAW_BACK = 0.3;
const LAUNCH = 0.2;
/** The glass's flight: by the distance, between these (seconds), and how high its arc goes (px, by the distance). */
const FLIGHT_MIN = 0.24;
const FLIGHT_MAX = 0.42;
const FLIGHT_SPEED = 1000;
/** The throw's real floor in seconds (the whole of it): at 3x it is not shorter than this. */
const THROW_FLOOR = 0.42;
/** A shard's flight by the distance (seconds), the gap between two shards' starts, and the longest the last one waits. */
const SHARD_MIN = 0.14;
const SHARD_MAX = 0.26;
const SHARD_SPEED = 1100;
const SHARD_GAP = 0.03;
const SHARD_WAIT_MAX = 0.18;
/** A shard's real floor is this share of its own battle life, so that at 3x it is at most twice as fast as at 1x. */
const SHARD_FLOOR = 0.5;
/** The crack star on the floor: battle seconds and real floor. */
const CRACK_LIFE: readonly [number, number] = [0.8, 0.5];
/** Shards (each with its ice) by quality tier (low, mid, high), and throws and cracks alive at once. */
const SHARDS_MAX = [8, 14, 22] as const;
const SHARD_POOL = 22;
const THROWS = 3;
/** The form's cups: a cup falls from this high (px) in this long (battle seconds, real floor). */
const CUP_RISE = 120;
const CUP_FLIGHT = 0.2;
const CUP_FLOOR = 0.14;
const CUP_SIZE = 0.8;
/**
 * The form's fridge (beat 3), a heavy drop that BURSTS (owner, 2026-12-16): it appears high above its landing (off the queen's side by FRIDGE_DX
 * px, FRIDGE_RISE px up), hangs and wobbles for FRIDGE_WAIT s (a little wind-up rising), then plunges for FRIDGE_PLUNGE s (an ease of power
 * FRIDGE_POW: slow at first, hard at the end, so the last frames still show it) stretched long, its shadow growing and darkening on the ground
 * where it will land and a few chunks of frost torn off it. On the landing it does not stay: it bursts into pieces and an ice blast. The real
 * floor keeps the fall readable at 3x.
 */
const FRIDGE_RISE = 640;
const FRIDGE_DX = 70;
const FRIDGE_WAIT = 0.14;
/** The sim freezes the blast `form.land` s after the beat: the fridge hits exactly then. */
const FRIDGE_PLUNGE = SP_ROWS.knock.form.land - FRIDGE_WAIT;
const FRIDGE_POW = 2.2;
const FRIDGE_WIND = 14;
/** Seconds between the trail's puffs on the way down: a few, at uneven gaps (never a neat line). */
const FRIDGE_TRAIL_GAPS = [0.04, 0.075, 0.05, 0.085, 0.045] as const;
/**
 * Drawn height of the fridge in px, whatever the picture: its scale comes from the picture's height, so a new fridge image of another aspect
 * fits. Large on purpose: the owner asked that the last, strongest beat look strong, so it stands well over the enemies.
 */
const FRIDGE_HEIGHT = 190;
const FRIDGE_FLOOR = 0.45;
/** Reduced motion: the fridge simply stands this long (battle seconds) where it lands, then the frost burst. */
const FRIDGE_CALM = 0.2;
/** The hit-stop at the burst (ms, about three frames at 60 fps). */
const BURST_STOP_MS = 50;
const CRACKS = 3;
/** Pools of the burst: the fridge's pieces, the ice spikes, the frost patches on the floor, the frozen enemies of the blast. */
const CHUNK_POOL = 12;
const SPIKE_POOL = 12;
const PATCHES = 3;
const RIME_POOL = 22;
/** By quality tier (low, mid, high): pieces of the fridge, spikes per clump (3 clumps), and enemies of the blast frozen. */
const CHUNKS_MAX = [3, 5, 6] as const;
const SPIKES_PER = [2, 3, 4] as const;
// Each frozen body is one filtered sprite (a filter pass each on a phone): at most 12 even on the high tier.
const RIME_MAX = [6, 10, 12] as const;
const CHUNK_GRAVITY = 1500;
/** How long the frost patch lies on the floor (the freeze lasts 1.5 s), and how long a spike stands before it melts away. */
const PATCH_LIFE = 1.5;
const PATCH_ALPHA = 0.9;
const SPIKE_HOLD = 0.45;
const SPIKE_MELT = 0.35;
/**
 * What the freeze does to an enemy of the blast (timeline from the landing, battle seconds, hand-tuned): after its own small delay the frost
 * creeps up the body from the feet over RIME_REVEAL, tiny white glints pop on it at uneven moments (RIME_GLINTS by quality tier), the ice sheet
 * spreads under its feet over SHEET_GROW (starting as the frost is nearly up), it holds for the freeze, then thaws over THAW.
 */
const RIME_REVEAL = 0.26;
const SHEET_GROW = 0.15;
const THAW = 0.3;
/** How strongly the blue copy covers the body: the enemy stays readable under it but is plainly blue. */
// Half see-through: the enemy's own face and lines (the field tints it icy itself) must show through the frost.
const RIME_ALPHA = 0.7;
const SHEET_ALPHA = 0.95;
/** Width of the ice sheet in bodies (varies a little by enemy), its height share of its width, and how far below the body's middle its middle lies (share of the body). */
const SHEET_WIDE = 1.3;
const SHEET_FLAT = 0.5;
const SHEET_DROP = 0.36;
const RIME_GLINTS = [2, 3, 4] as const;
/**
 * Hand-tuned glints on a body: x and y (shares of the body size from its middle), the moment each pops after the frost starts (s, uneven on purpose)
 * and how big it is (share of the body).
 */
const GLINT_AT = [
  [-0.18, -0.26, 0.06, 0.2],
  [0.24, 0.02, 0.15, 0.15],
  [-0.06, 0.16, 0.22, 0.12],
  [0.3, -0.22, 0.31, 0.1],
] as const;
const GLINT_POP = 0.12;
/**
 * The blue the frost turns a body: a matrix over the copy's own picture that keeps its light and dark (so it stays readable and inked) and recolours
 * it deep icy blue, lit parts a lighter blue. One filter shared by every copy.
 */
// Brightness L (0.3 R + 0.59 G + 0.11 B) to ice: R 0.05 + 0.75 L, G 0.25 + 0.7 L, B 0.45 + 0.55 L. Ink stays a dark blue, the body a pale frosted
// blue: the first matrix (a saturated mid blue) turned bumpy bodies into a noisy blob in the real frames (2026-12-16).
const RIME_MATRIX = [
  0.225, 0.4425, 0.0825, 0, 0.05, //
  0.21, 0.413, 0.077, 0, 0.25,
  0.165, 0.3245, 0.0605, 0, 0.45,
  0, 0, 0, 1, 0,
];

/**
 * The pieces the fridge bursts into: a torn, jagged polygon of its own picture (points as fractions x, y of the picture), the way it flies (px/s sideways
 * and up, radians/s of spin) and how long it lives (s). Different in size and speed on purpose, mostly out to the sides and only a little up; the first
 * three are the big ones (freezer door with the cat magnet, main door with the fish, a side panel), then the snowy top, a foot and a small chunk.
 */
interface Bit {
  poly: ReadonlyArray<readonly [number, number]>;
  vx: number;
  vy: number;
  vr: number;
  life: number;
}
const BITS: readonly Bit[] = [
  { poly: [[0.04, 0.12], [0.22, 0.09], [0.4, 0.13], [0.62, 0.08], [0.84, 0.11], [0.79, 0.26], [0.86, 0.37], [0.62, 0.45], [0.44, 0.4], [0.2, 0.46], [0.08, 0.3]], vx: -250, vy: -250, vr: -4.5, life: 1.0 },
  { poly: [[0.05, 0.5], [0.2, 0.44], [0.38, 0.49], [0.6, 0.43], [0.83, 0.48], [0.8, 0.65], [0.86, 0.79], [0.7, 0.9], [0.5, 0.86], [0.3, 0.92], [0.1, 0.85], [0.07, 0.68]], vx: 200, vy: -420, vr: 3, life: 1.05 },
  { poly: [[0.8, 0.06], [0.93, 0.02], [1, 0.1], [0.96, 0.3], [1, 0.5], [0.95, 0.72], [0.99, 0.9], [0.86, 0.95], [0.82, 0.7], [0.86, 0.45], [0.81, 0.25]], vx: 340, vy: -330, vr: 7, life: 0.95 },
  { poly: [[0, 0.08], [0.14, 0], [0.3, 0.05], [0.47, 0], [0.66, 0.06], [0.82, 0], [1, 0.07], [0.92, 0.14], [0.72, 0.11], [0.5, 0.16], [0.28, 0.11], [0.1, 0.15]], vx: -130, vy: 0, vr: -2.5, life: 0.85 },
  { poly: [[0.1, 0.88], [0.18, 0.86], [0.27, 0.84], [0.35, 0.9], [0.33, 0.97], [0.27, 1], [0.15, 0.99], [0.09, 0.95]], vx: 400, vy: -520, vr: 12, life: 1.1 },
  { poly: [[0.1, 0.15], [0.2, 0.13], [0.3, 0.18], [0.27, 0.3], [0.31, 0.38], [0.2, 0.4], [0.1, 0.33], [0.07, 0.24]], vx: -380, vy: -380, vr: -10, life: 0.9 },
];
/** Each piece's box in fractions of the picture (x0, y0, x1, y1), worked out once. */
const BOX: ReadonlyArray<readonly [number, number, number, number]> = BITS.map((b) => [
  Math.min(...b.poly.map((p) => p[0])),
  Math.min(...b.poly.map((p) => p[1])),
  Math.max(...b.poly.map((p) => p[0])),
  Math.max(...b.poly.map((p) => p[1])),
]);
/** A piece's canvas: pixels per drawn px, the dark ink outline (drawn px) and the room round the polygon for it. */
const PIECE_PX = 2;
const PIECE_INK = 3.5;
const PIECE_PAD = 3;
/** A piece never rises higher than this above where it lands, nor above the field's top; it bounces to this share of its landing speed once. */
const PIECE_MAX_UP = 160;
const PIECE_BOUNCE = 0.28;
/** The ice crystals' three clumps: where (an angle from the impact, and a share of the radius), how big, and the uneven offsets and heights (px) of the crystals in each. */
const CLUMPS = [
  { a: 0.6, d: 0.3, s: 0.95 },
  { a: 2.7, d: 0.62, s: 1 },
  { a: 4.5, d: 0.86, s: 1.1 },
] as const;
const SPIKE_AT = [
  [0, 0, 62],
  [-15, 7, 46],
  [13, -5, 54],
  [4, 13, 42],
] as const;
/** How big the glass is drawn and how far from the queen's middle it sits (on the side of the impact). */
const GLASS_SIZE = 1.25;
const EDGE = { x: 40, y: 22 } as const;

const CHILL_CRYSTAL: EmitDef = {
  tex: 'crystal', prio: 1, count: 5, life: [0.5, 0.8], speed: [140, 340], gravity: 760, drag: 1.1, size: [18, 30], sizeEnd: [10, 18], spin: [-6, 6],
  rot: [0, TAU], colors: [Hue.cream, Hue.iceLight, Hue.ice], alpha: 0.95, fadeIn: 0, fadeOut: 0.4,
};
const CHILL_SHARD: EmitDef = {
  tex: 'shard', prio: 1, count: 7, life: [0.4, 0.7], speed: [160, 420], gravity: 820, drag: 0.8, size: [10, 18], sizeEnd: [5, 9], spin: [-10, 10],
  rot: [0, TAU], colors: [Hue.cream, Hue.iceLight, Hue.ice], fadeIn: 0, fadeOut: 0.4,
};
const CRACK_CHIPS: EmitDef = {
  tex: 'shard', prio: 1, count: 3, life: [0.3, 0.5], speed: [70, 170], gravity: 520, drag: 1, size: [9, 14], sizeEnd: [4, 7], spin: [-8, 8], rot: [0, TAU],
  colors: [Hue.cream, Hue.iceLight], fadeIn: 0, fadeOut: 0.4,
};
const LAND_RING: EmitDef = {
  tex: 'ring', prio: 1, count: 1, life: 0.26, size: 14, sizeEnd: 74, sizeEase: Ease.cubicOut, colors: [Hue.cream, Hue.ice], alpha: 0.85, fadeIn: 0, fadeOut: 0.7,
};
const GLASS_GLINT: EmitDef = {
  tex: 'sparkle', prio: 1, count: 6, life: [0.35, 0.6], speed: [60, 200], drag: 2.4, size: [14, 24], sizeEnd: [4, 8], spin: [-3, 3], rot: [0, TAU],
  colors: [Hue.cream, Hue.iceLight], fadeIn: 0.1, fadeOut: 0.5,
};
/** The landing's dust and frost: a few lumps of very different size and speed, low and mostly sideways, never an even ring. */
const FRIDGE_DUST: EmitDef = {
  tex: 'smoke', prio: 1, count: 5, life: [0.35, 0.7], shape: { type: 'rect', w: 56, h: 6 }, speed: [40, 190], dir: -Math.PI / 2, spread: 1.5, drag: 3.2, gravity: -10,
  size: [22, 52], sizeEnd: [50, 110], rot: [0, TAU], spin: [-1.2, 1.2], colors: [lighten(Hue.ice, 0.7), Hue.ice], alpha: 0.75, fadeIn: 0.05, fadeOut: 0.6,
};
/** The heavy second layer of the landing: a few fat frost lumps that roll out low and slow, hugging the ground. */
const FRIDGE_HEAVY: EmitDef = {
  tex: 'smoke', prio: 1, count: 3, life: [0.5, 0.9], shape: { type: 'rect', w: 90, h: 8 }, speed: [20, 90], dir: -Math.PI / 2, spread: 1.55, drag: 3, gravity: 0,
  size: [40, 70], sizeEnd: [90, 150], rot: [0, TAU], spin: [-0.6, 0.6], colors: [Hue.cream, Hue.iceLight], alpha: 0.7, fadeIn: 0.05, fadeOut: 0.7,
};
/** Ice chips thrown up from under the slab: few, very different in size and speed, up and out more than sideways. */
const FRIDGE_CHIPS: EmitDef = {
  tex: 'shard', prio: 1, count: 6, life: [0.35, 0.8], shape: { type: 'rect', w: 80, h: 4 }, speed: [120, 460], dir: -Math.PI / 2, spread: 1.0, gravity: 900, drag: 0.7,
  size: [10, 30], sizeEnd: [5, 14], spin: [-9, 9], rot: [0, TAU], colors: [Hue.cream, Hue.iceLight, Hue.ice], fadeIn: 0, fadeOut: 0.4,
};
/** The meteor's trail: a lump or two of frost left behind at each puff, drifting back up the way it came and growing as it thins. */
const FRIDGE_TRAIL: EmitDef = {
  tex: 'smoke', prio: 1, count: 2, life: [0.25, 0.5], speed: [20, 90], dir: -Math.PI / 2, spread: 0.9, drag: 2.4, size: [18, 40], sizeEnd: [34, 70],
  rot: [0, TAU], spin: [-1, 1], colors: [Hue.cream, Hue.iceLight, Hue.ice], alpha: 0.7, fadeIn: 0.05, fadeOut: 0.6,
};
/** A streak or two of ice flung off the trail, each its own size and speed. */
const FRIDGE_STREAK: EmitDef = {
  tex: 'shard', prio: 1, count: 2, life: [0.2, 0.4], speed: [60, 220], dir: -Math.PI / 2, spread: 0.7, drag: 1.6, size: [12, 26], sizeEnd: [3, 8],
  spin: [-6, 6], rot: [0, TAU], colors: [Hue.cream, Hue.iceLight], fadeIn: 0, fadeOut: 0.5,
};
/** A chunk of ice torn off the falling fridge: one bigger lump that trails behind and drops. */
const FRIDGE_TORN: EmitDef = {
  tex: 'shard', prio: 1, count: 1, life: [0.3, 0.55], speed: [30, 120], dir: -Math.PI / 2, spread: 0.8, drag: 1.2, gravity: 520, size: [18, 32], sizeEnd: [8, 14],
  spin: [-7, 7], rot: [0, TAU], colors: [Hue.cream, Hue.iceLight, Hue.ice], fadeIn: 0, fadeOut: 0.5,
};
/** The sparkle snow the blast throws up: a few motes of very different size that hang and sink. */
const BLAST_SNOW: EmitDef = {
  tex: 'sparkle', prio: 1, count: 5, life: [0.6, 1.1], shape: { type: 'circle', r: 60 }, speed: [30, 150], dir: -Math.PI / 2, spread: 1.4, drag: 2, gravity: 60,
  size: [10, 26], sizeEnd: [3, 8], spin: [-3, 3], rot: [0, TAU], colors: [Hue.cream, Hue.iceLight], fadeIn: 0.05, fadeOut: 0.6,
};
/** Two small lumps of frost mist at the feet as an enemy thaws: low and wide, rising a little. */
const THAW_MIST: EmitDef = {
  tex: 'smoke', prio: 1, count: 2, life: [0.4, 0.7], shape: { type: 'rect', w: 40, h: 6 }, speed: [15, 70], dir: -Math.PI / 2, spread: 1.4, drag: 2.6, gravity: -14,
  size: [22, 40], sizeEnd: [44, 76], rot: [0, TAU], spin: [-0.8, 0.8], colors: [Hue.cream, Hue.iceLight], alpha: 0.65, fadeIn: 0.05, fadeOut: 0.6,
};
/** A few tiny ice chips thrown off the rim of the sheet as it spreads: clumped on one side, each its own size and speed. */
const SHEET_CHIPS: EmitDef = {
  tex: 'shard', prio: 1, count: 3, life: [0.25, 0.5], shape: { type: 'rect', w: 14, h: 6 }, speed: [30, 150], dir: -Math.PI / 2, spread: 1.2, drag: 1, gravity: 620,
  size: [5, 15], sizeEnd: [2, 6], spin: [-9, 9], rot: [0, TAU], colors: [Hue.cream, Hue.iceLight, Hue.ice], fadeIn: 0, fadeOut: 0.45,
};
/** The ring that runs out from the impact to the reach of the shards (faint: it says why a far enemy was hit too). */
const REACH_RING: EmitDef = {
  tex: 'auraReach', prio: 1, count: 1, life: 0.4, size: 40, sizeEnd: 200, sizeEase: Ease.cubicOut, rot: [0, TAU], colors: [Hue.ice], alpha: 0.85, fadeIn: 0, fadeOut: 0.7,
};
/** The dotted ring's circle is 240 of its 256 px: a burst scaled by this reaches `radius` px from the impact. */
const reachScale = (radius: number): number => (radius * 2 * 256) / 240 / 200;

interface Spot {
  x: number;
  y: number;
}

/** The ice an enemy wears from the cast to its shard: a block or a frost coat, and the sticker of its chill. */
class Ice extends Piece {
  readonly root = new Container();
  /** The enemy itself, frozen in its ice: shown only when the enemy has died in the cast's own tick (its ordinary death is already over). */
  readonly statue = new Sprite();
  readonly crust: Sprite;
  readonly sticker: Sprite;
  enemy: EnemyState | null = null;
  frozen = false;
  statued = false;
  /** Drawn place and size (QA and tests). */
  x = 0;
  y = 0;
  size = 56;
  constructor(parent: Container, art: KnockArt, under: (n: Container) => void) {
    super();
    this.crust = new Sprite(art.block);
    this.crust.anchor.set(0.5);
    this.sticker = new Sprite(fieldArt().status.freeze);
    this.sticker.anchor.set(0.5);
    this.statue.anchor.set(0.5);
    this.statue.visible = false;
    this.root.addChild(this.statue, this.crust, this.sticker);
    this.root.eventMode = 'none';
    this.root.visible = false;
    parent.addChild(this.root);
    under(this.root);
  }
  hide(): void {
    this.on = false;
    this.root.visible = false;
    this.statue.visible = false;
    this.statued = false;
    this.enemy = null;
  }
  destroy(): void {
    this.root.destroy({ children: true });
  }
}

/** A shard on its way: a painted ice crystal from the impact to an enemy, and the ice it will break. */
class Shard extends SpritePiece {
  uid = 0;
  frozen = false;
  /** Flown from the fridge's burst: its landing draws no ring on the enemy (the frost and the sheet are its ice). */
  slab = false;
  enemy: EnemyState | null = null;
  ice: Ice | null = null;
  fromX = 0;
  fromY = 0;
  /** Battle seconds before it starts to fly, and how long it flies. */
  delay = 0;
  flight = 0.2;
  landed = false;
  /** Where it is drawn (QA and tests). */
  x = 0;
  y = 0;
  seq = 0;
}

/** The crack star the glass leaves on the floor. */
class Crack extends SpritePiece {}

/** One piece of the burst fridge: a torn piece of its picture flying out on its own path (closed form, no integration), landing at `gy`, bouncing once and fading. */
class Chunk extends SpritePiece {
  x0 = 0;
  y0 = 0;
  gy = 0;
  vx = 0;
  vy = 0;
  vr = 0;
  rot0 = 0;
  /** Seconds in the air (until it reaches `gy`), the speed it leaves the floor again (px/s) and how long that bounce lasts (s). */
  air = 0;
  vb = 0;
  bt = 0;
  /** Half its width (px), to keep it inside the field. */
  hw = 0;
}

/** One crystal of ice bursting up out of the floor (the painted `shot_ice`, turned to point up, its foot at the sprite's anchor), after `delay` s and for `hold` s before it melts away. `h` is how tall it stands, `w` how thick. */
class Spike extends SpritePiece {
  delay = 0;
  hold = 0;
  w = 30;
  h = 60;
}

/** The frost the blast leaves on the floor: the painted frost zone as wide as its reach, for about as long as the freeze. */
class Patch extends SpritePiece {
  r = 0;
}

/**
 * A frozen enemy of the blast: a copy of its own picture laid exactly over it (same place, size and facing as the field's body), recoloured blue by
 * a shared filter and revealed from the feet up by cropping its own texture's frame (one pooled crop texture sharing the enemy's source: nothing
 * is painted per cast), a few white glints on it, and the ice sheet and its crack on the floor layer under its feet.
 */
class Rime extends Piece {
  readonly body = new Sprite();
  /** The body's crop texture (pooled with it): shares the enemy's picture's source, its frame is the part revealed. */
  readonly crop: Texture;
  readonly glints: Sprite[] = [];
  readonly sheet: Sprite;
  readonly crack: Sprite;
  en: EnemyState | null = null;
  /** The uid the frost was laid on: enemy states are pooled, a reused one is someone else. */
  uid = -1;
  /** The enemy's own picture (the crop's frame is cut from its frame), the scale it is drawn at, and which way it faces (1 or -1). */
  base: Texture | null = null;
  scale = 1;
  flip = 1;
  size = 56;
  /** Seconds (from the landing) before the frost starts, and how long the freeze holds: the freeze's own share (an elite's is shorter). */
  delay = 0;
  hold = 0;
  /** Which way the sheet bulges (1 or -1), a number that varies the sheet and glints from one enemy to the next, and how many glints this one has. */
  side = 1;
  mix = 0;
  glintCount = 3;
  /** How much of the body is blue now (0..1, from the feet), QA and tests. */
  shown = 0;
  chipped = false;
  thawed = false;
  constructor(front: Container, back: Container, art: KnockArt, filter: ColorMatrixFilter, under: (n: Container) => void) {
    super();
    this.crop = new Texture({ source: Texture.EMPTY.source, label: 'sp_knock_rime', frame: new Rectangle(0, 0, 1, 1), dynamic: true });
    this.body.texture = this.crop;
    this.body.anchor.set(0.5, 1);
    this.body.filters = [filter];
    this.sheet = new Sprite(art.sheet);
    this.sheet.anchor.set(0.5);
    this.crack = new Sprite(art.crack);
    this.crack.anchor.set(0.5);
    for (const n of [this.sheet, this.crack]) {
      n.eventMode = 'none';
      n.visible = false;
      back.addChild(n);
    }
    // The glints are put in first so the body ends up under them (each picture goes in just above the night, under the last).
    for (let i = 0; i < GLINT_AT.length; i++) {
      const g = new Sprite(paint('burst_glint'));
      g.anchor.set(0.5);
      g.eventMode = 'none';
      g.visible = false;
      front.addChild(g);
      under(g);
      this.glints.push(g);
    }
    this.body.eventMode = 'none';
    this.body.visible = false;
    front.addChild(this.body);
    under(this.body);
  }
  hide(): void {
    this.on = false;
    this.en = null;
    this.base = null;
    this.body.visible = false;
    this.sheet.visible = false;
    this.crack.visible = false;
    for (const g of this.glints) g.visible = false;
  }
  destroy(): void {
    this.body.destroy();
    this.crop.destroy(false);
    this.sheet.destroy();
    this.crack.destroy();
    for (const g of this.glints) g.destroy();
  }
}

/** One glass: its throw. */
class Throw extends Piece {
  readonly glass: Sprite;
  readonly paw: Sprite;
  readonly stare: Sprite;
  readonly shadow: Sprite;
  /** The queen's tile, the glass's start on its edge, and the impact. */
  qx = 0;
  qy = 0;
  gx = 0;
  gy = 0;
  ix = 0;
  iy = 0;
  /** Which way the glass tips and the angle from the queen to the impact. */
  dir = 1;
  ang = 0;
  /** Length of the throw (battle seconds on `T`): LAUNCH + the flight. */
  len = 0.5;
  flight = 0.3;
  arc = 80;
  radius = 260;
  /** The form's drop: null for the queen's own throw, else which drop ('cupboard' is the fridge) and the size it is drawn at. */
  part: 'cup' | 'cupboard' | null = null;
  size = GLASS_SIZE;
  /** Which way the fridge came from (1 from the left). */
  from = 1;
  /** Seconds of `T` of the next trail puff and how many have been made. */
  trailAt = 0;
  trails = 0;
  /** The fridge's drawn centre x and y while it falls (QA and tests). */
  fx = 0;
  fy = 0;
  plan: Array<{ shard: SpKnockShard; en: EnemyState | null; ice: Ice | null }> = [];
  broken = false;
  /** The throw clock `T` this frame (QA and tests). */
  t = 0;

  constructor(parent: Container, art: KnockArt, under: (n: Container) => void) {
    super();
    this.glass = new Sprite(art.glass);
    this.paw = new Sprite(art.paw);
    this.stare = new Sprite(art.stare);
    this.shadow = new Sprite(fxTex('disc').texture);
    this.glass.anchor.set(0.5);
    this.paw.anchor.set(0.7, 0.5);
    this.stare.anchor.set(0.5, 1);
    this.shadow.anchor.set(0.5);
    this.shadow.tint = Hue.shadow;
    for (const s of [this.shadow, this.glass, this.paw, this.stare]) {
      s.eventMode = 'none';
      s.visible = false;
      parent.addChild(s);
      under(s);
    }
  }

  hide(): void {
    this.on = false;
    for (const s of [this.shadow, this.glass, this.paw, this.stare]) s.visible = false;
    for (const p of this.plan) p.ice = null;
    this.plan.length = 0;
  }

  destroy(): void {
    for (const s of [this.shadow, this.glass, this.paw, this.stare]) s.destroy();
  }
}

class KnockScene implements SpScene<'knock'> {
  private readonly front: Container;
  private readonly back: Container;
  private readonly holds: NumberHolds;
  private art: KnockArt | null = null;
  private readonly throws: Pieces<Throw>;
  private readonly shards: Pieces<Shard>;
  private readonly ices: Pieces<Ice>;
  private readonly cracks: Pieces<Crack>;
  private readonly chunkPool: Pieces<Chunk>;
  private readonly spikes: Pieces<Spike>;
  private readonly patches: Pieces<Patch>;
  private readonly rimes: Pieces<Rime>;
  /** The blue every frozen body copy shares (made with the first one, freed with the scene). */
  private rimeFilter: ColorMatrixFilter | null = null;
  /** The pieces of the fridge, painted once from the picture `bitsOf` (never per cast); `bitsOwn`: they are canvases of ours (else plain crops of its picture). */
  private bits: Texture[] = [];
  private bitsOf: Texture | null = null;
  private bitsOwn = false;
  /** The enemies a blast freezes (scratch), and how many blasts have gone (it varies the pieces). */
  private readonly near: Array<{ en: EnemyState; dist: number }> = [];
  private blasts = 0;
  private seq = 0;
  private readonly spot: Spot = { x: 0, y: 0 };

  constructor(private readonly env: SpEnv) {
    this.front = env.ctx.layers.fxFront;
    this.back = env.ctx.layers.fxBack;
    this.holds = numberHoldsOf(env.battle);
    this.throws = new Pieces<Throw>(() => new Throw(this.front, this.artOf(), (n) => this.under(n)), THROWS);
    this.shards = new Pieces<Shard>(() => {
      const s = new Shard(this.front, paint('shot_ice'));
      this.under(s.sprite);
      return s;
    }, SHARD_POOL);
    this.ices = new Pieces<Ice>(() => new Ice(this.front, this.artOf(), (n) => this.under(n)), SHARD_POOL);
    this.cracks = new Pieces<Crack>(() => {
      const c = new Crack(this.back, this.artOf().crack);
      return c;
    }, CRACKS);
    this.chunkPool = new Pieces<Chunk>(() => this.make(new Chunk(this.front, Texture.EMPTY)), CHUNK_POOL);
    this.spikes = new Pieces<Spike>(() => {
      return this.make(new Spike(this.front, paint('shot_ice'), 0.04, 0.5));
    }, SPIKE_POOL);
    this.patches = new Pieces<Patch>(() => {
      return new Patch(this.back, paint('zone_frost'));
    }, PATCHES);
    this.rimes = new Pieces<Rime>(() => {
      this.rimeFilter ??= new ColorMatrixFilter();
      this.rimeFilter.matrix = RIME_MATRIX as ColorMatrixFilter['matrix'];
      return new Rime(this.front, this.back, this.artOf(), this.rimeFilter, (n) => this.under(n));
    }, RIME_POOL);
  }

  /** Put a piece's picture just above the star archer's night, under the particles and numbers. */
  private make<T extends SpritePiece>(piece: T): T {
    this.under(piece.sprite);
    return piece;
  }

  private artOf(): KnockArt {
    this.art ??= knockArt();
    return this.art;
  }

  /** THE one place that picks the fridge's picture: swap it here for a new design (its scale comes from its height, so any aspect fits). */
  /**
   * The fridge's picture: the painted one the owner chose (`fx_fridge`, mockup C in blue, 2026-12-16), loaded with the battle images; the
   * drawn stand-in of knockArt only where that image is not loaded (the node tests).
   */
  private fridgeTex(): Texture {
    return hasTex('fx_fridge') ? tex('fx_fridge') : this.artOf().fridge;
  }

  /** Put a picture of this scene just above the star archer's night (when it is there) and under the particles, numbers and everything else of the front layer. */
  private under(node: Container | Sprite): void {
    const night = this.front.getChildByLabel(NIGHT_LABEL);
    this.front.addChildAt(node, night ? this.front.getChildIndex(night) + 1 : 0);
  }

  // ── the cast ──

  /** A free throw: every glass in the air has ice and held numbers waiting for it, so when all the throws are busy the oldest breaks now instead of being dropped. */
  private freeThrow(): Throw {
    if (this.throws.live >= THROWS) {
      let oldest: Throw | null = null;
      for (const o of this.throws.list) if (o.on && (!oldest || o.age.real > oldest.age.real)) oldest = o;
      if (oldest) {
        if (!oldest.broken) this.breakGlass(oldest);
        oldest.hide();
      }
    }
    const t = this.throws.take();
    t.broken = false;
    t.part = null;
    t.trails = 0;
    t.size = GLASS_SIZE;
    return t;
  }

  /** Which of the cast's shards keep their ice (and their held number) at the tier's limit: the frozen ones first (they shatter, the dramatic half), then the rest in the cast's order. */
  private keepSet(shards: readonly SpKnockShard[]): Set<number> {
    const max = SHARDS_MAX[this.env.stage.detail];
    const keep = new Set<number>();
    if (shards.length <= max) for (let i = 0; i < shards.length; i++) keep.add(i);
    else {
      const order = shards.map((_, i) => i).sort((a, b) => Number((shards[b] as SpKnockShard).frozen) - Number((shards[a] as SpKnockShard).frozen) || a - b);
      for (let i = 0; i < max; i++) keep.add(order[i] as number);
    }
    return keep;
  }

  /**
   * The form's beats. A cup: one small glass on its enemy, nothing worn (the chill stays), its number held for the landing. The cupboard
   * (beat 3) is ONE fridge: it falls on the landing the cast chose (`impactX`, `impactY`: where the crowd is thickest), bursts there into an ice
   * blast of the cast's `radius`, and every chilled enemy of the path wears its ice until a shard from the impact reaches it.
   */
  private castDrop(e: SpCastOf<'knock'>, part: 'cup' | 'cupboard'): void {
    const { stage, battle } = this.env;
    const d = e.data;
    const calm = stage.reduced;
    const keep = this.keepSet(d.shards);
    const fridge = part === 'cupboard';
    const t = this.freeThrow();
    t.part = part;
    t.qx = e.x;
    t.qy = e.y;
    // A cup drops on its one enemy; the fridge on the landing point the sim chose.
    t.ix = fridge ? d.impactX : (d.shards[0] as SpKnockShard).x;
    t.iy = fridge ? d.impactY : (d.shards[0] as SpKnockShard).y;
    t.radius = fridge ? d.radius : 0;
    t.ang = 0;
    t.dir = t.ix < FIELD_W / 2 ? 1 : -1;
    t.plan.length = 0;
    t.from = e.x <= t.ix ? 1 : -1;
    t.size = fridge ? FRIDGE_HEIGHT / this.fridgeTex().height : CUP_SIZE;
    t.flight = fridge ? (calm ? FRIDGE_CALM : FRIDGE_WAIT + FRIDGE_PLUNGE) : calm ? 0.1 : CUP_FLIGHT;
    t.trailAt = FRIDGE_WAIT + 0.02;
    t.len = t.flight;
    t.start(t.len, fridge ? FRIDGE_FLOOR : CUP_FLOOR);
    for (let i = 0; i < d.shards.length; i++) {
      const shard = d.shards[i] as SpKnockShard;
      const en = keep.has(i) ? this.find(shard.uid) : null;
      // A cup keeps the chill, so there is no ice to wear: only the number waits.
      const ice = en && fridge ? this.wear(en, shard.frozen, true) : null;
      if (en && (ice || !fridge)) this.holds.hold(en.uid, battle.time);
      t.plan.push({ shard, en, ice });
    }
    this.dress(t);
    this.pose(t, 0);
    if (!fridge) stage.play(stage.rules.skill, 'sp_glass_tap', 0.7, 1.3, 0.03, stage.panOf(t.ix));
  }

  cast(e: SpCastOf<'knock'>): void {
    const { stage, battle } = this.env;
    const d = e.data;
    if (d.part) {
      this.castDrop(e, d.part);
      return;
    }
    const calm = stage.reduced;
    const t = this.freeThrow();
    t.qx = e.x;
    t.qy = e.y;
    t.ix = d.impactX;
    t.iy = d.impactY;
    t.radius = d.radius;
    t.ang = Math.atan2(t.iy - t.qy, t.ix - t.qx);
    t.dir = Math.cos(t.ang) >= 0 ? 1 : -1;
    // The glass sits on the edge of the tile on the side of the impact.
    t.gx = t.qx + Math.cos(t.ang) * EDGE.x;
    t.gy = t.qy - 8 + Math.sin(t.ang) * EDGE.y;
    const dist = Math.hypot(t.ix - t.gx, t.iy - t.gy);
    t.flight = calm ? 0.1 : Math.min(FLIGHT_MAX, Math.max(FLIGHT_MIN, dist / FLIGHT_SPEED));
    t.arc = Math.min(110, Math.max(50, dist * 0.25));
    t.len = (calm ? STARE_END : LAUNCH) + t.flight;
    t.start(t.len, THROW_FLOOR);

    // The ice and the held numbers: from this tick (the enemies' own chill is already gone) until each shard lands.
    t.plan.length = 0;
    const keep = this.keepSet(d.shards);
    for (let i = 0; i < d.shards.length; i++) {
      const shard = d.shards[i] as SpKnockShard;
      const en = keep.has(i) ? this.find(shard.uid) : null;
      const ice = en ? this.wear(en, shard.frozen) : null;
      if (en && ice) this.holds.hold(en.uid, battle.time);
      t.plan.push({ shard, en, ice });
    }

    this.dress(t);
    this.pose(t, 0);
    stage.play(stage.rules.skill, 'sp_glass_tap', 0.9, 1, 0.03, stage.panOf(t.gx));
  }

  /** Put ice on `en`: the picture of the chill it had. */
  private wear(en: EnemyState, frozen: boolean, slab = false): Ice | null {
    // No ice is ever taken over (its enemy is holding a number for it): at the tier's limit the rest of the shards simply have none.
    if (this.ices.live >= SHARDS_MAX[this.env.stage.detail]) return null;
    const ice = this.ices.take();
    ice.start(10, 10);
    ice.enemy = en;
    ice.frozen = frozen;
    ice.statue.visible = false;
    ice.statued = false;
    const art = this.artOf();
    const info = enemyInfo(en.id);
    ice.size = info.size;
    ice.crust.texture = frozen ? art.block : art.frost;
    // A block is narrower than it is tall (a packed row of them must not run into a tube); the frost coat is round.
    const w = info.size * (frozen ? 0.96 : 1.1);
    const hgt = info.size * (frozen ? 1.2 : 1.1);
    ice.crust.scale.set(w / BLOCK_SIZE, hgt / BLOCK_SIZE);
    ice.crust.alpha = frozen ? 0.8 : 0.95;
    ice.sticker.texture = frozen ? fieldArt().status.freeze : fieldArt().status.slow;
    ice.sticker.position.set(barWidth(info.size) / 2 + 8, -info.size * 0.56 - 12);
    // The fridge's enemies get their frost (and the field's own icy look), never a flat box or a coat: only a statue (a dead one) and the sticker are kept.
    ice.crust.visible = !slab;
    ice.root.visible = true;
    this.follow(ice);
    return ice;
  }

  /** The ice rides its enemy: the enemy's drawn place (a dead enemy's last place), the way its own picture is drawn. */
  private follow(ice: Ice): void {
    const en = ice.enemy;
    if (!en) return;
    ice.x = bodyX(en.x, ice.size);
    ice.y = en.y;
    ice.root.position.set(ice.x, ice.y);
    // The simulation kills in the cast's own tick, a half second before the shard: the enemy's own picture is on its way out (and the
    // director has shown its death), so the ice keeps the enemy as a frozen statue until the shard shatters it.
    if (!ice.statued && en.hp <= 0) this.statue(ice, en);
  }

  private statue(ice: Ice, en: EnemyState): void {
    ice.statued = true;
    const texture = tex(enemyTextureKey(en.id));
    const st = ice.statue;
    st.texture = texture;
    const k = ice.size / Math.max(texture.width, texture.height, 1);
    st.scale.set(k * (Math.cos(en.angle) < 0 ? -1 : 1), k);
    st.tint = mixColor(0xffffff, Hue.ice, 0.5);
    st.visible = true;
  }

  /** Give the throw's pictures their textures and hide what is not yet there. */
  private dress(t: Throw): void {
    const art = this.artOf();
    t.glass.texture = t.part === 'cupboard' ? this.fridgeTex() : art.glass;
    t.glass.scale.set(GLASS_SIZE);
    t.glass.rotation = 0;
    t.glass.alpha = 1;
    // A fridge stands on its feet (anchor at the bottom): a pooled throw a fridge used must hold a glass by its middle again.
    t.glass.anchor.set(0.5);
    t.glass.position.set(t.gx, t.gy);
    t.paw.rotation = t.ang;
    t.paw.scale.set(1.1);
    t.stare.position.set(Math.max(34, Math.min(FIELD_W - 34, t.qx - 34 * t.dir)), t.qy - 54);
    t.stare.scale.set(0);
    t.shadow.visible = false;
    t.glass.visible = false;
    t.paw.visible = false;
    t.stare.visible = false;
  }

  // ── the frame ──

  update(dt: number, battleDt: number): void {
    const { stage, battle } = this.env;
    this.holds.sweep(battle.time);
    const calm = stage.reduced;
    for (const t of this.throws.list) {
      if (!t.on) continue;
      t.age.tick(battleDt, dt);
      const k = t.k();
      t.t = k * t.len;
      if (t.t >= t.len - 1e-9 || k >= 1) {
        if (!t.broken) this.breakGlass(t);
        t.hide();
        continue;
      }
      this.pose(t, t.t);
    }
    for (const s of this.shards.list) {
      if (!s.on) continue;
      s.age.tick(battleDt, dt);
      const k = s.k();
      const t = k * s.life;
      if (t < s.delay) {
        s.sprite.visible = false;
        if (s.ice) this.follow(s.ice);
        continue;
      }
      const f = (t - s.delay) / s.flight;
      if (f >= 1 || k >= 1) {
        this.land(s);
        continue;
      }
      this.fly(s, f, calm);
    }
    for (const ice of this.ices.list) if (ice.on) this.follow(ice);
    this.cracks.update(battleDt, dt, this.paintCrack);
    this.chunkPool.update(battleDt, dt, this.paintChunk);
    this.spikes.update(battleDt, dt, this.paintSpike);
    this.patches.update(battleDt, dt, this.paintPatch);
    this.rimes.update(battleDt, dt, this.paintRime);
  }

  private readonly paintChunk = (c: Chunk, k: number): void => {
    // Out on its own path, spinning while it is in the air; it lands, bounces once a little and lies still, then fades over the last of its life.
    const T = k * c.life;
    const a = Math.min(T, c.air);
    const u = Math.max(0, Math.min(T - c.air, c.bt));
    const sp = c.sprite;
    const x = c.x0 + c.vx * a + c.vx * 0.3 * u;
    const y = T < c.air ? c.y0 + c.vy * T + 0.5 * CHUNK_GRAVITY * T * T : c.gy - (c.vb * u - 0.5 * CHUNK_GRAVITY * u * u);
    sp.position.set(Math.max(c.hw, Math.min(FIELD_W - c.hw, x)), y);
    sp.rotation = c.rot0 + c.vr * a + c.vr * 0.15 * u;
    sp.alpha = 1 - Math.max(0, Math.min(1, (k - 0.6) / 0.4));
  };

  private readonly paintSpike = (s: Spike, k: number): void => {
    const u = k * (s.delay + s.hold + SPIKE_MELT) - s.delay;
    const sp = s.sprite;
    sp.visible = u >= 0;
    if (u < 0) return;
    // The painted crystal lies along its width (it points right): it stands up by the sprite's rotation, so its width is how tall it is.
    const grow = Ease.backOut(Math.min(1, u / 0.1));
    const melt = Math.max(0, Math.min(1, (u - s.hold) / SPIKE_MELT));
    sp.width = s.h * grow * (1 - 0.3 * melt);
    sp.height = s.w * grow;
    sp.alpha = 1 - melt;
  };

  private readonly paintPatch = (p: Patch, k: number): void => {
    const grow = this.env.stage.reduced ? 1 : Ease.cubicOut(Math.min(1, (k * PATCH_LIFE) / 0.15));
    p.sprite.width = p.r * 2 * grow;
    p.sprite.height = p.r * 2 * grow;
    p.sprite.alpha = PATCH_ALPHA * Math.min(1, (k * PATCH_LIFE) / 0.1) * (1 - Math.max(0, Math.min(1, (k - 0.3) / 0.7)));
  };

  /**
   * A frozen enemy at `k` of its life: the blue climbs its body from the feet (a crop of its own picture, drawn where and as large as the field draws
   * it), glints pop on it, the ice sheet spreads on the floor under it; after the hold the blue drains from the top down and the sheet cracks and melts.
   * An enemy that died while frozen lets all of it go at once. Reduced motion: no creeping, no spreading, no glints: all of it whole, then a plain fade.
   */
  private readonly paintRime = (e: Rime, k: number): void => {
    const en = e.en;
    const base = e.base;
    if (!en || !base || en.hp <= 0 || en.uid !== e.uid) {
      e.hide();
      return;
    }
    const { stage } = this.env;
    const calm = stage.reduced;
    const T = k * (e.hold + THAW);
    const x = bodyX(en.x, e.size);
    const y = en.y;
    const up = (v: number): number => Math.max(0, Math.min(1, v));
    const thaw = up((T - e.hold) / THAW);
    // The blue body: the frost climbs from the feet (the crop's top edge rises), and on the thaw it drains from the top (it falls back down).
    const climb = calm ? Number(T >= e.delay) : Ease.cubicOut(up((T - e.delay) / RIME_REVEAL));
    const shown = calm ? climb : climb * (1 - thaw);
    const f = base.frame;
    const body = e.body;
    body.visible = shown > 0.001;
    if (body.visible) {
      if (shown !== e.shown) {
        e.shown = shown;
        const h = f.height * shown;
        e.crop.frame.set(f.x, f.y + f.height - h, f.width, h);
        e.crop.update();
      }
      body.position.set(x, y + (f.height * e.scale) / 2);
      body.scale.set(e.scale * e.flip, e.scale);
      body.alpha = RIME_ALPHA * (calm ? 1 - thaw : 1);
    }
    // The glints: each pops at its own moment (and swells a little as it does), stays small on the body, goes with the thaw.
    for (let i = 0; i < e.glintCount; i++) {
      const at = GLINT_AT[i] as (typeof GLINT_AT)[number];
      const g = e.glints[i] as Sprite;
      const u = (T - e.delay - at[2]) / GLINT_POP;
      g.visible = !calm && u >= 0 && thaw < 1 && shown >= 0.5 - at[1];
      if (!g.visible) continue;
      const pop = Ease.backOut(up(u));
      g.position.set(x + at[0] * e.size * e.side, y + at[1] * e.size);
      g.width = g.height = e.size * at[3] * 2 * pop;
      g.rotation = e.mix * 0.7 + i;
      g.alpha = 1 - thaw;
    }
    // The ice sheet on the floor, under the feet and wider than the body: it spreads out from the feet just as the frost is nearly up.
    const sheetAt = e.delay + RIME_REVEAL * 0.7;
    const grow = calm ? Number(T >= e.delay) : Ease.cubicOut(up((T - sheetAt) / SHEET_GROW));
    const sheet = e.sheet;
    sheet.visible = grow > 0.001;
    if (sheet.visible) {
      const w = e.size * SHEET_WIDE * (0.92 + 0.05 * (e.mix % 4)) * grow * (1 - 0.1 * thaw);
      sheet.width = w;
      sheet.height = w * SHEET_FLAT;
      // Mirrored by side, so a crowd of sheets does not repeat one picture.
      sheet.scale.x *= e.side;
      sheet.position.set(x + e.side * e.size * 0.05, y + e.size * SHEET_DROP);
      sheet.rotation = ((e.mix % 5) - 2) * 0.04;
      sheet.alpha = SHEET_ALPHA * Math.min(1, grow * 3) * (1 - Ease.cubicIn(thaw));
      if (!e.chipped && !calm) {
        e.chipped = true;
        stage.fx.ps.burst(SHEET_CHIPS, x + e.side * e.size * SHEET_WIDE * 0.42, y + e.size * (SHEET_DROP + 0.08), { scale: Math.max(0.7, e.size / 56), count: stage.detail === 0 ? 0.5 : 1 });
      }
    }
    // The thaw: the sheet gets a crack (the scene's own crack star, flat) and melts, a little mist rises.
    const crack = e.crack;
    crack.visible = thaw > 0 && thaw < 1;
    if (crack.visible) {
      crack.position.set(x, y + e.size * SHEET_DROP);
      crack.rotation = e.mix;
      crack.width = e.size * SHEET_WIDE * 0.8;
      crack.height = crack.width * SHEET_FLAT;
      crack.alpha = 0.9 * (1 - Ease.cubicIn(thaw));
      if (!e.thawed && !calm) {
        e.thawed = true;
        stage.fx.ps.burst(THAW_MIST, x, y + e.size * 0.4, { scale: Math.max(0.7, e.size / 56), count: stage.detail === 0 ? 0.5 : 1 });
      }
    }
  };

  private readonly paintCrack = (c: Crack, k: number): void => {
    c.sprite.alpha = 0.9 * (1 - Ease.cubicIn(k));
  };

  /** The glass's pictures at throw time `T`. */
  private pose(t: Throw, T: number): void {
    const calm = this.env.stage.reduced;
    if (t.part === 'cupboard') {
      this.poseFridge(t, T, calm);
      return;
    }
    if (t.part) {
      this.poseDrop(t, T, calm);
      return;
    }
    // The stare: a bubble that pops over the queen's head, holds and goes.
    const stare = T < STARE_END;
    t.stare.visible = stare;
    if (stare) {
      const pop = calm ? 1 : Ease.backOut(Math.min(1, T / 0.07));
      const out = Math.max(0, (T - (STARE_END - 0.07)) / 0.07);
      t.stare.scale.set(1.0 * pop * (1 - 0.3 * out));
      t.stare.alpha = 1 - out;
    }
    if (calm) {
      // Reduced motion: no paw, no flight; the glass is simply there where it breaks.
      t.glass.visible = T >= STARE_END;
      t.glass.position.set(t.ix, t.iy - 6);
      t.glass.alpha = Math.min(1, (T - STARE_END) / 0.05);
      return;
    }
    if (T < LAUNCH) {
      // On the edge: it pops in, the paw comes out, TOCK, it tips.
      const pop = Ease.backOut(Math.min(1, T / 0.1));
      t.glass.visible = true;
      t.glass.scale.set(GLASS_SIZE * Math.max(0.01, pop));
      t.glass.position.set(t.gx, t.gy);
      const tip = Ease.cubicOut(Math.max(0, Math.min(1, (T - PAW_TAP) / 0.04)));
      t.glass.rotation = t.dir * 0.5 * tip + (T > PAW_OUT && T < PAW_TAP ? 0.05 * Math.sin(T * 120) : 0);
      t.glass.anchor.set(0.5, 0.9);
      t.paw.visible = T >= PAW_OUT && T < PAW_BACK;
      if (t.paw.visible) {
        const reach = T < PAW_TAP ? Ease.cubicIn((T - PAW_OUT) / (PAW_TAP - PAW_OUT)) : 1 - Ease.cubicOut((T - PAW_TAP) / (PAW_BACK - PAW_TAP));
        const back = 38 - 22 * Math.max(0, Math.min(1, reach));
        t.paw.position.set(t.gx - Math.cos(t.ang) * back, t.gy - Math.sin(t.ang) * back * 0.6 + 4);
        t.paw.rotation = t.ang * 0.7;
        t.paw.scale.set(1.1, 1.1 * (t.dir === 1 ? 1 : -1));
      }
      t.shadow.visible = false;
      return;
    }
    // In the air: a high arc to the impact, tumbling, bigger at the top (nearer the camera), its shadow growing where it will land.
    const u = Math.min(1, (T - LAUNCH) / t.flight);
    t.paw.visible = T < PAW_BACK;
    if (t.paw.visible) {
      const reach = 1 - Ease.cubicOut(Math.max(0, Math.min(1, (T - PAW_TAP) / (PAW_BACK - PAW_TAP))));
      const back = 38 - 22 * reach;
      t.paw.position.set(t.gx - Math.cos(t.ang) * back, t.gy - Math.sin(t.ang) * back * 0.6 + 4);
    }
    t.glass.visible = true;
    t.glass.anchor.set(0.5);
    const x = t.gx + (t.ix - t.gx) * u;
    const y = t.gy + (t.iy - 6 - t.gy) * u - t.arc * 4 * u * (1 - u);
    t.glass.position.set(x, y);
    t.glass.rotation = t.dir * (0.5 + 8.2 * Ease.sineIn(u) + 2 * u);
    t.glass.scale.set(GLASS_SIZE * (1 + 0.35 * Math.sin(Math.PI * u)));
    t.shadow.visible = true;
    t.shadow.position.set(t.ix, t.iy + 10);
    t.shadow.width = 26 + 38 * u;
    t.shadow.height = (26 + 38 * u) * 0.4;
    t.shadow.alpha = 0.08 + 0.24 * u;
  }

  /** A cup of the form at its own time `T`: straight down from above onto its enemy, tumbling, its shadow growing under it. */
  private poseDrop(t: Throw, T: number, calm: boolean): void {
    t.stare.visible = false;
    t.paw.visible = false;
    t.glass.visible = true;
    t.glass.anchor.set(0.5);
    if (calm) {
      t.glass.position.set(t.ix, t.iy - 6);
      t.glass.rotation = 0;
      t.glass.scale.set(t.size);
      t.shadow.visible = false;
      return;
    }
    const u = Math.min(1, T / t.flight);
    t.glass.position.set(t.ix + t.dir * (1 - u) * 14, t.iy - 6 - CUP_RISE * (1 - Ease.quadIn(u)));
    t.glass.rotation = t.dir * (0.6 + 2.4 * u);
    t.glass.scale.set(t.size);
    t.shadow.visible = true;
    t.shadow.position.set(t.ix, t.iy + 10);
    const w = 20 * (0.4 + 0.6 * u);
    t.shadow.width = w;
    t.shadow.height = w * 0.4;
    t.shadow.alpha = 0.06 + 0.26 * u;
  }

  /**
   * The fridge at its time `T`, before it bursts. Wait (T < FRIDGE_WAIT): it fades in high above its landing, off to the queen's side, winds up
   * (rises a little) and wobbles. Plunge: it falls hard along a steep slight diagonal (ease of power FRIDGE_POW), stretching long, leaning
   * upright as it goes, a few uneven chunks and puffs of frost torn off behind it, and its shadow grows and darkens where it will land. At the
   * landing (T = flight) it is gone: `breakGlass` bursts it. Reduced motion: it simply stands there where it lands for a moment, then the burst.
   */
  private poseFridge(t: Throw, T: number, calm: boolean): void {
    const g = t.glass;
    const w = g.texture.width * t.size;
    const h = g.texture.height * t.size;
    t.stare.visible = false;
    t.paw.visible = false;
    const L = T - t.flight;
    g.visible = L < 0;
    t.shadow.visible = L < 0;
    if (L >= 0) return;
    // Its feet a little below the enemies' feet line, so it sits ON them and covers them, not on top of their heads (in-game frames, 2026-12-16).
    const base = t.iy + 26;
    g.anchor.set(0.5);
    if (calm) {
      g.position.set(t.ix, base - h / 2);
      g.rotation = 0;
      g.scale.set(t.size);
      g.alpha = Math.min(1, T / 0.06);
      t.shadow.visible = false;
      return;
    }
    const endY = base - h / 2;
    const sx = t.ix - t.from * FRIDGE_DX;
    const topY = endY - FRIDGE_RISE;
    t.shadow.position.set(t.ix, t.iy + 10);
    if (T < FRIDGE_WAIT) {
      const wu = T / FRIDGE_WAIT;
      t.fx = sx;
      t.fy = topY - FRIDGE_WIND * Ease.cubicOut(wu);
      g.position.set(t.fx, t.fy + 3 * Math.sin(T * 70));
      g.rotation = -t.from * 0.2 + 0.08 * (1 - wu) * Math.sin(T * 60);
      g.scale.set(t.size * (0.7 + 0.3 * Ease.backOut(Math.min(1, T / 0.07))));
      g.alpha = Math.min(1, T / 0.05);
      t.shadow.width = 26 + w * 0.2 * wu;
      t.shadow.alpha = 0.05 + 0.07 * wu;
    } else {
      const u = Math.min(1, (T - FRIDGE_WAIT) / (t.flight - FRIDGE_WAIT));
      const e = u ** FRIDGE_POW;
      const y0 = topY - FRIDGE_WIND;
      t.fx = sx + (t.ix - sx) * e;
      t.fy = y0 + (endY - y0) * e;
      g.position.set(t.fx, t.fy);
      // Leaning into its path, standing upright by the landing, stretched long on the way down (a whistle).
      g.rotation = -t.from * 0.2 * (1 - e);
      g.scale.set(t.size * (1 - 0.12 * u), t.size * (1 + 0.2 * u));
      g.alpha = 1;
      this.trail(t, T);
      t.shadow.width = 26 + w * 0.2 + w * 0.85 * e;
      t.shadow.alpha = 0.12 + 0.45 * e;
    }
    t.shadow.height = t.shadow.width * 0.4;
  }

  /** The fall's trail: at uneven gaps a puff or two of frost, a streak of ice and now and then a lump torn off the fridge, drifting back up the way it came. */
  private trail(t: Throw, T: number): void {
    if (T < t.trailAt || t.trails >= FRIDGE_TRAIL_GAPS.length * 2) return;
    t.trailAt = T + (FRIDGE_TRAIL_GAPS[t.trails % FRIDGE_TRAIL_GAPS.length] as number);
    t.trails++;
    const ps = this.env.stage.fx.ps;
    const half = this.env.stage.detail === 0 ? 0.5 : 1;
    const back = Math.atan2(-FRIDGE_RISE, -t.from * FRIDGE_DX);
    ps.burst(FRIDGE_TRAIL, t.fx, t.fy, { dir: back, count: half * (t.trails % 2 ? 1 : 0.5) });
    if (t.trails % 3 === 1) ps.burst(FRIDGE_STREAK, t.fx, t.fy, { dir: back, count: half });
    if (t.trails % 2 === 0) ps.burst(FRIDGE_TORN, t.fx, t.fy + 20, { dir: back, count: half });
  }

  /** The glass breaks at the impact: a cold burst, the crack, the ring to the reach, a nudge, and the shards go. */
  private breakGlass(t: Throw): void {
    const { stage } = this.env;
    const calm = stage.reduced;
    const detail = stage.detail;
    t.broken = true;
    const fx = stage.fx;
    if (t.part === 'cup') {
      // A cup: a few chips and a small glint on its enemy, then its number (nothing else: the chill is still on it).
      fx.ps.burst(CRACK_CHIPS, t.ix, t.iy - 4, { count: detail === 0 ? 0.5 : 1 });
      fx.ps.burst(GLASS_GLINT, t.ix, t.iy - 4, { count: detail === 0 ? 0.25 : 0.5 });
      stage.play(stage.rules.skill, 'sp_glass_shatter', 0.55, 1.35, 0.02, stage.panOf(t.ix));
      for (const p of t.plan) this.holds.release(p.shard.uid);
      return;
    }
    const slab = t.part === 'cupboard';
    // The ground shadow is over at the impact (the throw's own hide comes a frame later).
    t.shadow.visible = false;
    fx.iceShatter(t.ix, t.iy, { scale: slab ? 1.3 : 0.85 });
    fx.ps.burst(GLASS_GLINT, t.ix, t.iy - 4, { count: detail === 0 ? 0.5 : 1 });
    // The fridge bursts: its pieces fly, the ice blast goes off and every enemy inside it is frozen.
    if (slab) this.explode(t, calm, detail);
    fx.fleck(paint('burst_star'), t.ix, t.iy, { life: 0.24, size: slab ? 90 : 56, sizeEnd: slab ? 190 : 120, rot: t.ang, color: lighten(Hue.ice, 0.5), fadeAt: 0.35 });
    if (detail > 0 && !calm && t.radius > 0) fx.ps.burst(REACH_RING, t.ix, t.iy, { scale: reachScale(t.radius) });
    this.crack(t);
    if (!calm) stage.shake(slab ? Trauma.t5 : Trauma.t1, Gate.spShake, slab ? 0.6 : 0.3);
    stage.play(stage.rules.skill, 'sp_glass_shatter', slab ? 1.1 : 1, slab ? 0.7 : 1, 0.02, stage.panOf(t.ix));

    // The shards: nearest first, a beat apart, each to its enemy (a plan entry with no enemy found, or beyond the tier's limit, has none).
    const order = t.plan.map((p, i) => ({ p, i, d: p.en ? Math.hypot(p.en.x - t.ix, p.en.y - t.iy) : 0 })).sort((a, b) => a.d - b.d || a.i - b.i);
    let rank = 0;
    for (const { p } of order) {
      if (!p.en || !p.ice) continue;
      const s = this.shards.take();
      const dist = Math.hypot(p.en.x - t.ix, p.en.y - t.iy);
      s.start(1, 1);
      s.uid = p.en.uid;
      s.frozen = p.shard.frozen;
      s.slab = slab;
      s.enemy = p.en;
      s.ice = p.ice;
      s.landed = false;
      s.seq = ++this.seq;
      s.fromX = t.ix;
      s.fromY = t.iy;
      // The cupboard's shards leave at uneven gaps (a few go together, a few straggle), the queen's own glass's at an even beat.
      s.delay = calm ? 0 : slab ? Math.min(SHARD_WAIT_MAX, rank * SHARD_GAP + ((s.seq * 7) % 4) * 0.02) : Math.min(SHARD_WAIT_MAX, rank * SHARD_GAP);
      s.flight = calm ? 0.06 : Math.min(SHARD_MAX, Math.max(SHARD_MIN, dist / SHARD_SPEED));
      s.life = s.delay + s.flight;
      s.floor = Math.max(0.1, s.life * SHARD_FLOOR);
      s.x = t.ix;
      s.y = t.iy;
      const big = s.frozen ? 40 : 30;
      s.sprite.texture = paint('shot_ice');
      s.sprite.scale.set(big / Math.max(1, s.sprite.texture.width));
      s.sprite.tint = 0xffffff;
      s.sprite.alpha = 1;
      s.sprite.position.set(t.ix, t.iy);
      s.sprite.visible = false;
      p.ice = null;
      rank++;
    }
  }

  /**
   * The fridge bursts at its landing. Calm: a white star and the frost patch, the enemies of the blast frozen at once. Otherwise: a hit-stop of a few
   * frames, a white flash, the fridge's pieces flying (sub-pictures of its own picture), a clumped dust and snow, a frost shockwave and the dotted
   * ring that run out to `radius` (the sim's reach, read from the event), ice spikes bursting up in three uneven clumps, the frost patch on the floor.
   */
  private explode(t: Throw, calm: boolean, detail: 0 | 1 | 2): void {
    const { stage } = this.env;
    const fx = stage.fx;
    const n = this.blasts++;
    this.patch(t);
    this.freeze(t, calm, detail);
    fx.fleck(paint('burst_star'), t.ix, t.iy - 40, { life: calm ? 0.3 : 0.14, size: calm ? 120 : 190, sizeEnd: calm ? 200 : 400, color: 0xffffff, fadeAt: 0.2 });
    if (calm) return;
    stage.stop(BURST_STOP_MS);
    screenFx.flash(0xffffff, 0.4, 130);
    this.scatter(t, n, detail);
    const half = detail === 0 ? 0.5 : 1;
    fx.ps.burst(FRIDGE_DUST, t.ix, t.iy + 4, { count: half * 1.4 });
    fx.ps.burst(FRIDGE_HEAVY, t.ix, t.iy + 6, { count: half });
    fx.ps.burst(FRIDGE_CHIPS, t.ix, t.iy + 2, { count: half });
    fx.ps.burst(BLAST_SNOW, t.ix, t.iy - 10, { count: half });
    if (t.radius > 0) {
      fx.shockwave(t.ix, t.iy + 6, { color: Hue.ice, radius: t.radius });
      this.spike(t, n, detail);
    }
  }

  /**
   * The fridge's pieces, made once for a picture, never per cast. Where a canvas can be made (and the picture can be drawn from), each is a torn
   * polygon: the picture drawn through the polygon as a clip, then the polygon stroked in the art's dark ink, so it has an outline like the rest of the
   * art (a canvas of ours, freed with the scene). Otherwise (the node tests, a picture with no drawable source) a plain crop of the picture's box.
   */
  private bitTextures(base: Texture): Texture[] {
    if (this.bitsOf === base) return this.bits;
    // A new picture (the images finished loading between two casts): no flying piece may keep a texture freed here.
    if (this.bitsOf !== null) this.chunkPool.clear();
    this.freeBits();
    const img: unknown = base.source.resource;
    const f = base.frame;
    const crops = (): Texture[] =>
      BOX.map(
        (box, i) =>
          new Texture({
            source: base.source,
            label: `sp_knock_bit${i}`,
            frame: new Rectangle(f.x + box[0] * f.width, f.y + box[1] * f.height, (box[2] - box[0]) * f.width, (box[3] - box[1]) * f.height),
          }),
      );
    let own = Boolean(img) && typeof document !== 'undefined';
    let bits: Texture[] = [];
    if (own) {
      // Built into a local list: a browser that refuses a canvas midway gets the plain crops, never half a set.
      try {
        for (let i = 0; i < BITS.length; i++) bits.push(this.paintPiece(base, img as CanvasImageSource, i));
      } catch (err) {
        console.warn('[knock] fridge pieces fall back to plain crops', err);
        for (const b of bits) b.destroy(true);
        bits = [];
        own = false;
      }
    }
    this.bits = own ? bits : crops();
    this.bitsOwn = own;
    this.bitsOf = base;
    return this.bits;
  }

  /** One torn piece of the fridge on its own canvas: the picture through the piece's outline, the outline inked. Throws when no canvas can be made. */
  private paintPiece(base: Texture, img: CanvasImageSource, i: number): Texture {
    const b = BITS[i] as (typeof BITS)[number];
    const box = BOX[i] as (typeof BOX)[number];
    const f = base.frame;
    const W = f.width * (FRIDGE_HEIGHT / f.height);
    const H = FRIDGE_HEIGHT;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(((box[2] - box[0]) * W + 2 * PIECE_PAD) * PIECE_PX);
    canvas.height = Math.ceil(((box[3] - box[1]) * H + 2 * PIECE_PAD) * PIECE_PX);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('knock: 2D canvas unavailable');
    ctx.scale(PIECE_PX, PIECE_PX);
    ctx.translate(PIECE_PAD - box[0] * W, PIECE_PAD - box[1] * H);
    const outline = (): void => {
      ctx.beginPath();
      b.poly.forEach(([px, py], j) => (j === 0 ? ctx.moveTo(px * W, py * H) : ctx.lineTo(px * W, py * H)));
      ctx.closePath();
    };
    ctx.save();
    outline();
    ctx.clip();
    const res = base.source.resolution;
    ctx.drawImage(img, f.x * res, f.y * res, f.width * res, f.height * res, 0, 0, W, H);
    ctx.restore();
    outline();
    ctx.lineJoin = 'round';
    ctx.lineWidth = PIECE_INK;
    ctx.strokeStyle = `#${Color.inkDeep.toString(16).padStart(6, '0')}`;
    ctx.stroke();
    return new Texture({ source: new CanvasSource({ resource: canvas, resolution: PIECE_PX, autoGarbageCollect: false }), label: `sp_knock_piece${i}` });
  }

  /** Free the pieces' pictures: our canvases with their sources, plain crops only themselves (they share the fridge's source). */
  private freeBits(): void {
    for (const b of this.bits) b.destroy(this.bitsOwn);
    this.bits = [];
    this.bitsOf = null;
    this.bitsOwn = false;
  }

  /**
   * The fridge flies apart: each piece from where it sat in the picture, its own size, speed and spin, mostly out to the sides and a little up, kept
   * inside the field and never higher than PIECE_MAX_UP above where it lands, then down, one small bounce, and gone.
   */
  private scatter(t: Throw, n: number, detail: 0 | 1 | 2): void {
    const base = this.fridgeTex();
    const bits = this.bitTextures(base);
    const w = base.width * t.size;
    const h = base.height * t.size;
    const cy = t.iy + 26 - h / 2;
    const count = CHUNKS_MAX[detail];
    for (let i = 0; i < count; i++) {
      const b = BITS[i] as Bit;
      const box = BOX[i] as (typeof BOX)[number];
      const c = this.chunkPool.take();
      const pic = bits[i] as Texture;
      // Each cast flies a little differently (0.85 to 1.15 of the speeds), never the same twice in a row.
      const v = 0.85 + 0.3 * ((n * 0.618 + i * 0.37) % 1);
      c.start(b.life, 0.4);
      c.sprite.texture = pic;
      c.sprite.scale.set(this.bitsOwn ? 1 : t.size);
      c.hw = (pic.width * (this.bitsOwn ? 1 : t.size)) / 2;
      const half = (pic.height * (this.bitsOwn ? 1 : t.size)) / 2;
      c.gy = t.iy + 18 + ((i * 13) % 3) * 7;
      c.x0 = t.ix + ((box[0] + box[2]) / 2 - 0.5) * w;
      // Never above the field's top (a landing on the top road has little room: its pieces only slide and hop there).
      const top = Math.min(half, c.gy - 6);
      c.y0 = Math.max(top, c.gy - PIECE_MAX_UP, cy + ((box[1] + box[3]) / 2 - 0.5) * h);
      c.vx = b.vx * v;
      c.vr = b.vr * v;
      const room = Math.max(0, Math.min(PIECE_MAX_UP - (c.gy - c.y0), c.y0 - top));
      c.vy = -Math.min(-b.vy * v, Math.sqrt(2 * CHUNK_GRAVITY * room));
      c.rot0 = 0;
      c.air = (-c.vy + Math.sqrt(c.vy * c.vy + 2 * CHUNK_GRAVITY * Math.max(0, c.gy - c.y0))) / CHUNK_GRAVITY;
      c.vb = PIECE_BOUNCE * (c.vy + CHUNK_GRAVITY * c.air);
      c.bt = (2 * c.vb) / CHUNK_GRAVITY;
      c.sprite.position.set(c.x0, c.y0);
      c.sprite.rotation = 0;
      c.sprite.alpha = 1;
      c.sprite.visible = true;
    }
  }

  /** Spikes of ice burst up out of the floor in three uneven clumps inside the radius, the far ones a beat after the near (the blast's front). */
  private spike(t: Throw, n: number, detail: 0 | 1 | 2): void {
    const per = SPIKES_PER[detail];
    for (let c = 0; c < CLUMPS.length; c++) {
      const cl = CLUMPS[c] as (typeof CLUMPS)[number];
      const a = cl.a + n * 1.7;
      // Kept on the field: a landing near an edge does not grow spikes off it.
      const cx = Math.max(0, Math.min(FIELD_W, t.ix + Math.cos(a) * t.radius * cl.d));
      const cy = Math.max(0, Math.min(FIELD_H, t.iy + Math.sin(a) * t.radius * cl.d));
      for (let i = 0; i < per; i++) {
        const at = SPIKE_AT[i] as (typeof SPIKE_AT)[number];
        const s = this.spikes.take();
        s.delay = cl.d * 0.16 + i * 0.015 + ((n + c + i) % 3) * 0.01;
        s.hold = SPIKE_HOLD + (i % 2) * 0.12;
        s.h = at[2] * cl.s;
        s.w = s.h * (0.45 + 0.08 * (i % 2));
        s.start(s.delay + s.hold + SPIKE_MELT, 0.5);
        const sp = s.sprite;
        sp.position.set(cx + at[0] * cl.s, cy + at[1] * cl.s);
        // The painted crystal points right: turned a quarter turn it points up, leaning a little to its own side.
        sp.rotation = -Math.PI / 2 + Math.sign(at[0] || 1) * 0.22 + Math.cos(a) * 0.2;
        sp.alpha = 0;
        sp.visible = false;
      }
    }
  }

  /** The frost patch the blast leaves on the floor, as wide as its reach. */
  private patch(t: Throw): void {
    if (t.radius <= 0) return;
    const p = this.patches.take();
    p.start(PATCH_LIFE, 1);
    p.r = t.radius;
    p.sprite.position.set(t.ix, t.iy + 8);
    p.sprite.visible = true;
  }

  /**
   * Every enemy the sim's freeze reaches (within `radius` of the landing, no boss) gets its frost a beat after the landing, the nearest ones first
   * (and under the tier's cap the nearest only), none exactly together. It holds for the freeze, an elite's half of it, then thaws.
   */
  private freeze(t: Throw, calm: boolean, detail: 0 | 1 | 2): void {
    if (t.radius <= 0) return;
    const near = this.near;
    near.length = 0;
    for (const en of this.env.battle.enemies) {
      const dist = Math.hypot(en.x - t.ix, en.y - t.iy);
      if (en.hp <= 0 || dist > t.radius || enemyInfo(en.id).boss) continue;
      near.push({ en, dist });
    }
    near.sort((a, b) => a.dist - b.dist);
    const n = Math.min(near.length, RIME_MAX[detail]);
    for (let i = 0; i < n; i++) {
      const { en, dist } = near[i] as (typeof near)[number];
      const e = this.rimes.take();
      const info = enemyInfo(en.id);
      const base = tex(enemyTextureKey(en.id));
      e.en = en;
      e.uid = en.uid;
      e.base = base;
      // The field draws the body centred on (bodyX, y) at `size / its longest side`, facing its heading; the crop shares the picture's source.
      e.size = info.size;
      e.scale = info.size / Math.max(base.width, base.height, 1);
      e.flip = Math.cos(en.angle) < 0 ? -1 : 1;
      if (e.crop.source !== base.source) e.crop.source = base.source;
      e.crop.frame.copyFrom(base.frame);
      e.crop.update();
      e.shown = 1;
      e.hold = SP_ROWS.knock.form.freeze * (info.elite ? 0.5 : 1);
      e.delay = calm ? 0 : (dist / t.radius) * 0.1 + ((en.uid * 37) % 7) * 0.01;
      e.glintCount = RIME_GLINTS[detail];
      e.side = en.uid % 2 === 0 ? 1 : -1;
      e.mix = en.uid;
      e.chipped = false;
      e.thawed = false;
      e.start(e.hold + THAW, 0.6);
      e.body.visible = false;
      e.sheet.visible = false;
      e.crack.visible = false;
      for (const g of e.glints) g.visible = false;
    }
    near.length = 0;
  }

  private crack(t: Throw): void {
    const c = this.cracks.take();
    c.start(CRACK_LIFE[0], CRACK_LIFE[1]);
    const s = c.sprite;
    s.texture = this.artOf().crack;
    s.position.set(t.ix, t.iy + 6);
    s.rotation = t.ang;
    s.scale.set(0.9);
    s.alpha = 0.9;
    s.visible = true;
    // The cracks lie on the floor under the enemies.
    if (s.parent !== this.back) this.back.addChild(s);
  }

  /** A shard in the air: from the impact toward the enemy where it is NOW, a small arc, stretched along its way. */
  private fly(s: Shard, f: number, calm: boolean): void {
    const en = s.enemy;
    const to = this.spot;
    if (en) {
      to.x = bodyX(en.x, enemyInfo(en.id).size);
      to.y = en.y;
    } else {
      to.x = s.x;
      to.y = s.y;
    }
    const e = calm ? f : Ease.quadIn(f) * 0.6 + f * 0.4;
    const x = s.fromX + (to.x - s.fromX) * e;
    const y = s.fromY + (to.y - s.fromY) * e - (calm ? 0 : 14 * Math.sin(Math.PI * f));
    const ang = Math.atan2(to.y - s.fromY, to.x - s.fromX);
    s.x = x;
    s.y = y;
    const sp = s.sprite;
    sp.position.set(x, y);
    sp.rotation = ang + (calm ? 0 : f * 2.4);
    sp.visible = true;
    if (s.ice) this.follow(s.ice);
  }

  /** A shard lands: its ice breaks, its enemy's numbers are shown. */
  private land(s: Shard): void {
    const { stage } = this.env;
    if (s.landed) return;
    s.landed = true;
    const detail = stage.detail;
    const fx = stage.fx;
    const en = s.enemy;
    const info = en ? enemyInfo(en.id) : null;
    const size = info ? info.size : 56;
    const x = en ? bodyX(en.x, size) : s.x;
    const y = en ? en.y : s.y;
    const count = detail === 0 ? 0.5 : 1;
    if (s.frozen) {
      fx.fleck(paint('burst_star'), x, y, { life: 0.22, size: size * 0.9, sizeEnd: size * 1.7, rot: s.seq, color: lighten(Hue.ice, 0.6), fadeAt: 0.35 });
      fx.ps.burst(CHILL_CRYSTAL, x, y, { scale: Math.max(0.7, size / 56), count });
      fx.ps.burst(CHILL_SHARD, x, y, { scale: Math.max(0.7, size / 56), count });
      if (detail > 0 && !s.slab) fx.ps.burst(LAND_RING, x, y, { scale: Math.max(0.8, size / 56) });
      stage.play(stage.rules.skill, 'sp_shard_hit', 1, 0.9, 0.05, stage.panOf(x), stage.stagger('shard', 0.05));
    } else {
      fx.fleck(paint('burst_star'), x, y, { life: 0.18, size: size * 0.5, sizeEnd: size * 1.0, rot: s.seq, color: lighten(Hue.ice, 0.6), fadeAt: 0.35 });
      fx.ps.burst(CRACK_CHIPS, x, y, { scale: Math.max(0.7, size / 56), count });
      stage.play(stage.rules.skill, 'sp_shard_hit', 0.7, 1.15, 0.05, stage.panOf(x), stage.stagger('shard', 0.05));
    }
    if (s.ice) s.ice.hide();
    s.hide();
    // The numbers it held are shown now.
    this.holds.release(s.uid);
  }

  // ── lookups, clean-up ──

  private find(uid: number): EnemyState | null {
    for (const en of this.env.battle.enemies) if (en.uid === uid) return en;
    return null;
  }

  clear(): void {
    this.throws.clear();
    for (const s of this.shards.list) {
      s.ice = null;
      s.hide();
    }
    this.ices.clear();
    this.cracks.clear();
    this.chunkPool.clear();
    this.spikes.clear();
    this.patches.clear();
    this.rimes.clear();
    // The numbers the scene was holding are shown (a victory or a defeat does not eat a hit).
    this.holds.flush();
  }

  destroy(): void {
    this.clear();
    this.throws.destroy();
    this.shards.destroy();
    this.ices.destroy();
    this.cracks.destroy();
    this.chunkPool.destroy();
    this.spikes.destroy();
    this.patches.destroy();
    this.rimes.destroy();
    this.rimeFilter?.destroy();
    this.rimeFilter = null;
    this.freeBits();
  }

  /** The pieces alive right now (QA and tests). */
  live(): {
    throws: number;
    shards: number;
    ices: number;
    cracks: number;
    chunks: number;
    spikes: number;
    patches: number;
    rimes: number;
    held: number;
    waiting: number;
    list: Array<{ uid: number; frozen: boolean; x: number; y: number; statue: boolean }>;
  } {
    return {
      throws: this.throws.live,
      shards: this.shards.list.filter((s) => s.on && s.sprite.visible).length,
      ices: this.ices.live,
      cracks: this.cracks.live,
      chunks: this.chunkPool.live,
      spikes: this.spikes.live,
      patches: this.patches.live,
      rimes: this.rimes.live,
      held: this.holds.size,
      waiting: this.holds.waiting,
      list: this.ices.list.filter((i) => i.on).map((i) => ({ uid: i.enemy ? i.enemy.uid : 0, frozen: i.frozen, x: i.x, y: i.y, statue: i.statued })),
    };
  }
}

export const makeKnock: SpSceneFactory<'knock'> = (env) => new KnockScene(env);
