/**
 * "Duel, Meow!", the gunner's class quest form, as a picture that lasts the whole duel (sim/sp/wanted.ts; docs/명세_전투규칙.md §13): a wanted
 * poster is pasted on the duel enemy and stays on it, a thin wavy tether (a red thread, as in a detective's board) runs from the gunner's
 * muzzle to the poster, a pair of crossed pistols hangs over the gunner, and every normal shot the gunner fires is a quick pop at the muzzle
 * and a paper jolt of the poster when it lands. When the duel ends (time, the enemy gone, the wave over, the cat sold) the thread slackens
 * and fades, the poster peels off and falls as the plain skill's does.
 *
 * Moment by moment (every time is the battle's clock with a floor in real seconds, `span.ts`):
 *   0.00  the poster slaps on, big and tilted, and settles over 0.2 s; the thread draws itself from the muzzle to the poster;
 *   duel  the thread waves (a slow wave runs along it), the pistols rock; at every `attack` of the duel gunner a puff and two or three sparks
 *         leave the muzzle (the size changes from shot to shot), and when the shot has flown (distance over its speed) the poster jolts and
 *         a scrap or two of paper flies off it;
 *   end   0.3 s: the thread goes slack and fades, the pistols drop, the poster peels off.
 * Nothing is drawn with words. One look per gunner (at most `MAX`, the oldest is cut off), pooled; the puffs and sparks are the particle pool's
 * (priority 1), and the quality tier thins them; under reduced motion the thread is straight, nothing rocks or jolts and no scraps fly.
 */
import { Container, Graphics, Sprite } from 'pixi.js';
import { tex } from '@/core/assets';
import { TAU } from '@/core/math';
import { Ease } from '@/core/tween';
import type { EmitDef } from '@/fx';
import { Hue } from '@/fx/palette';
import { Color } from '@/ui/theme';
import type { BattleEvents, EnemyState, UnitState } from '@/game';
import { bodyX } from '../../field/policy';
import { enemyTextureKey } from '../../field/enemyView';
import { PAPER_OLD, PORTRAIT_AT, SEPIA, STAMP_RED, wantedArt, type WantedArt } from '../../wantedArt';
import { enemyInfo } from '../stage';
import { Age } from './span';
import type { SpCastOf, SpEnv } from './types';

/** The most duels drawn at once (a board seldom holds more than two or three gunners). */
const MAX = 3;
/** How far above the tile's centre the muzzle is, and how high the pistols hang over it. */
const MUZZLE_RISE = 8;
const PISTOLS_RISE = 40;
/** The poster's size on the enemy, as a share of its body (kept between these), the slap-in's extra size and its length: [battle s, real floor]. */
const FIT = [0.5, 0.8] as const;
const SLAP = 0.7;
const SLAP_LIFE: readonly [number, number] = [0.2, 0.14];
/** The end: the thread fades and the poster falls over this long. */
const LEAVE: readonly [number, number] = [0.3, 0.2];
/** The speed of the cork the shots are timed by (design px/s: data/units.ts `r_gunner.proj`). */
const SHOT_SPEED = 1400;
/** The thread: how many points it is drawn with, its width, how high the wave runs and how fast it moves. */
const POINTS = 16;
const THREAD_W = 2.2;
const WAVE = 6;
const WAVE_SPEED = 5;
const THREAD = STAMP_RED;
/** Shots in the air that are waiting to land (the ring is read in order). */
const FLIGHTS = 6;

const MUZZLE_PUFF: EmitDef = {
  tex: 'smoke', prio: 1, count: 2, life: [0.2, 0.36], shape: { type: 'circle', r: 4 }, speed: [30, 80], drag: 3, gravity: -14, size: [12, 18],
  sizeEnd: [26, 42], rot: [0, TAU], spin: [-1, 1], colors: [Hue.dust, Hue.smoke], alpha: 0.55, fadeIn: 0.05, fadeOut: 0.6,
};
const MUZZLE_SPARK: EmitDef = {
  tex: 'spark', prio: 1, count: 3, life: [0.1, 0.2], speed: [180, 360], drag: 3, alignVel: true, stretch: 0.002, size: [14, 24],
  sizeEnd: [4, 8], colors: [Hue.spark, Hue.cream], fadeIn: 0, fadeOut: 0.6,
};
const SCRAP: EmitDef = {
  tex: 'confetti', prio: 1, count: 2, life: [0.4, 0.7], shape: { type: 'circle', r: 5 }, speed: [60, 160], drag: 2.2, gravity: 260,
  size: [8, 12], sizeEnd: [6, 9], rot: [0, TAU], spin: [-8, 8], flip: [3, 9], colors: [Color.paperLight], palette: [Color.paperLight, PAPER_OLD, Color.kraft],
  alpha: 1, fadeIn: 0, fadeOut: 0.45,
};

/** One duel's pictures, and where it is in its life. */
class Look {
  readonly root = new Container();
  readonly poster = new Sprite();
  readonly portrait = new Sprite();
  readonly thread = new Graphics();
  readonly pistols = new Graphics();
  readonly slap = new Age();
  readonly leave = new Age();
  on = false;
  /** The duel is over and the look is going. */
  leaving = false;
  unit: UnitState | null = null;
  enemy: EnemyState | null = null;
  enemyUid = 0;
  until = 0;
  seq = 0;
  /** The gunner's muzzle, the poster's centre and its size and tilt. */
  fromX = 0;
  fromY = 0;
  aimX = 0;
  aimY = 0;
  bodyHalf = 0;
  size = 1;
  tilt = 0;
  /** The poster's jolt (0 none .. 1 just hit) and the clock the wave runs on. */
  jolt = 0;
  wave = 0;
  /** The battle times at which the shots in the air land, in a ring. */
  readonly landAt = new Float64Array(FLIGHTS);
  landHead = 0;
  landTail = 0;
  shots = 0;

  constructor() {
    this.poster.anchor.set(0.5);
    this.portrait.anchor.set(0.5);
    this.root.addChild(this.poster, this.portrait);
    this.root.eventMode = 'none';
    this.thread.eventMode = 'none';
    this.pistols.eventMode = 'none';
    this.root.visible = false;
    this.thread.visible = false;
    this.pistols.visible = false;
  }
}

export class DuelLooks {
  private readonly looks: Look[] = [];
  private readonly art: WantedArt;
  private readonly offs: Array<() => void>;
  private seq = 0;

  /** `place` puts a new look's pieces in the front layer (under the particle layer, over the star archer's night). */
  constructor(private readonly env: SpEnv, private readonly place: (...pieces: Container[]) => void) {
    this.art = wantedArt();
    const ev = env.battle.events;
    this.offs = [ev.on('attack', (e) => this.onAttack(e)), ev.on('duelEnd', (e) => this.onEnd(e))];
  }

  /** A form cast: the gunner and the enemy it duels with, for `e.data.duel` seconds. */
  start(e: SpCastOf<'wanted'>): void {
    const { battle } = this.env;
    const d = e.data;
    const l = this.take(e.unit.uid);
    l.on = true;
    l.leaving = false;
    l.unit = e.unit;
    l.enemyUid = d.targetUid;
    l.enemy = null;
    for (const en of battle.enemies) {
      if (en.uid === d.targetUid) {
        l.enemy = en;
        break;
      }
    }
    l.until = battle.time + d.duel;
    l.seq = ++this.seq;
    l.slap.reset();
    l.leave.reset();
    l.fromX = e.x;
    l.fromY = e.y - MUZZLE_RISE;
    l.jolt = 0;
    l.wave = 0;
    l.landHead = 0;
    l.landTail = 0;
    l.shots = 0;
    const info = l.enemy ? enemyInfo(l.enemy.id) : null;
    const body = info ? info.size : 56;
    l.bodyHalf = body / 2;
    l.size = Math.min(FIT[1], Math.max(FIT[0], body / 120));
    l.tilt = (d.targetUid % 2 === 0 ? 1 : -1) * (0.08 + 0.03 * (d.targetUid % 3));
    l.poster.texture = this.art.poster;
    l.portrait.tint = SEPIA;
    l.portrait.alpha = 0.92;
    l.portrait.position.set(PORTRAIT_AT.x - 50, PORTRAIT_AT.y - 66);
    l.portrait.visible = false;
    if (l.enemy) {
      const texture = tex(enemyTextureKey(l.enemy.id));
      l.portrait.texture = texture;
      l.portrait.scale.set(PORTRAIT_AT.side / Math.max(texture.width, texture.height, 1));
      l.portrait.visible = true;
    }
    l.root.alpha = 1;
    l.root.visible = true;
    l.thread.visible = true;
    l.pistols.visible = true;
    this.follow(l);
    this.pose(l, 0, 1);
  }

  private take(uid: number): Look {
    let oldest: Look | null = null;
    for (const l of this.looks) {
      // The same gunner casting again: its look is reused (a duel it was in has ended, or is ended now).
      if (l.on && l.unit?.uid === uid) return l;
      if (!l.on) return l;
      if (!oldest || l.seq < oldest.seq) oldest = l;
    }
    if (this.looks.length < MAX || !oldest) {
      const l = new Look();
      this.place(l.thread, l.pistols, l.root);
      this.looks.push(l);
      return l;
    }
    this.off(oldest);
    return oldest;
  }

  /** A normal shot of a gunner that is in a duel: the muzzle pops and the poster is due a jolt when the shot lands. */
  private onAttack(e: BattleEvents['attack']): void {
    const l = this.of(e.unit.uid);
    if (!l || l.leaving || e.targetUid !== l.enemyUid) return;
    const { stage, battle } = this.env;
    const n = l.shots++;
    // The size changes from shot to shot, not in a rhythm: three sizes in an order that does not repeat at once.
    const k = 0.6 + 0.22 * ((n * 2 + 1) % 3) + 0.1 * (n % 2);
    const detail = stage.detail;
    stage.fx.ps.burst(MUZZLE_PUFF, l.fromX, l.fromY, { scale: k, count: detail === 0 ? 0.5 : 1 });
    if (detail > 0) stage.fx.ps.burst(MUZZLE_SPARK, l.fromX, l.fromY, { scale: k, count: detail === 1 ? 0.7 : 1 });
    const dist = Math.hypot(l.aimX - l.fromX, l.aimY - l.fromY);
    if (l.landHead - l.landTail >= FLIGHTS) l.landTail++;
    l.landAt[l.landHead++ % FLIGHTS] = battle.time + dist / SHOT_SPEED;
  }

  /** The sim ended a duel: its look starts to leave. */
  private onEnd(e: BattleEvents['duelEnd']): void {
    const l = this.of(e.unit.uid);
    if (l && l.enemyUid === e.enemyUid) this.leaveNow(l);
  }

  private of(uid: number): Look | null {
    for (const l of this.looks) if (l.on && l.unit?.uid === uid) return l;
    return null;
  }

  private leaveNow(l: Look): void {
    if (l.leaving) return;
    l.leaving = true;
    l.leave.reset();
  }

  /** The poster rides its enemy: the body's own place, the way the enemy's picture is drawn. */
  private follow(l: Look): void {
    const en = l.enemy;
    if (en && en.hp > 0) {
      l.aimX = bodyX(en.x, l.bodyHalf * 2);
      l.aimY = en.y;
    }
  }

  /** The poster's place, size and tilt: slapped on big, then settled, and jolted when a shot lands. `k` 0..1 through the slap-in. */
  private pose(l: Look, k: number, fade: number): void {
    const calm = this.env.stage.reduced;
    const slap = calm ? 1 : 1 + SLAP * (1 - Ease.backOut(Math.min(1, k)));
    const jolt = calm ? 1 : 1 + 0.12 * l.jolt;
    l.root.scale.set(l.size * slap * jolt);
    l.root.position.set(l.aimX, l.aimY);
    l.root.rotation = l.tilt + (calm ? 0 : 0.1 * l.jolt * (l.tilt > 0 ? 1 : -1));
    l.root.alpha = Math.min(1, k / 0.08) * fade;
  }

  /** The thread from the muzzle to the poster's edge, with a slow wave along it; `grow` 0..1 is how much of it is drawn, `slack` 0..1 how much it has gone loose. */
  private drawThread(l: Look, grow: number, slack: number, alpha: number): void {
    const { stage } = this.env;
    const g = l.thread;
    g.clear();
    const dx = l.aimX - l.fromX;
    const dy = l.aimY - l.fromY;
    const len = Math.hypot(dx, dy);
    if (len < 4) return;
    const nx = -dy / len;
    const ny = dx / len;
    const n = stage.detail === 0 ? 8 : POINTS;
    const calm = stage.reduced;
    const amp = calm ? 0 : WAVE * (1 - 0.6 * slack);
    // The line ends at the poster's rim, not in its middle, so the thread reads as pinned to the paper.
    const end = Math.max(0, len - l.bodyHalf * 0.6) / len;
    const top = Math.min(1, grow) * end;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * top;
      // The wave is bigger toward the middle and dies at both ends; it runs from the gun to the poster; a sag pulls the slack thread down.
      const w = Math.sin(Math.PI * t) * Math.sin(t * TAU * 1.5 - l.wave * WAVE_SPEED) * amp;
      const sag = Math.sin(Math.PI * t) * 22 * slack;
      const x = l.fromX + dx * t + nx * w;
      const y = l.fromY + dy * t + ny * w + sag;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke({ width: THREAD_W, color: THREAD, alpha: 0.8 * alpha, cap: 'round', join: 'round' });
  }

  /** Two small pistols crossed over the gunner, rocking; they drop and fade when the duel is over. */
  private drawPistols(l: Look, drop: number, alpha: number): void {
    const g = l.pistols;
    g.clear();
    const calm = this.env.stage.reduced;
    const rock = calm ? 0 : Math.sin(l.wave * 7) * 0.12;
    const cx = l.fromX;
    const cy = l.fromY + MUZZLE_RISE - PISTOLS_RISE + drop * 18;
    for (const side of [-1, 1]) {
      const a = side * 0.7 + rock;
      const c = Math.cos(a);
      const s = Math.sin(a);
      // The barrel is a thick line from the grip to the muzzle; the grip is a short bar across it.
      const bx = cx - side * 10 * c;
      const by = cy + 10 * s * side;
      const mx = cx + side * 12 * c;
      const my = cy - 12 * s * side;
      g.moveTo(bx, by).lineTo(mx, my).stroke({ width: 5, color: Color.ink, alpha: 0.9 * alpha, cap: 'round' });
      g.moveTo(bx, by).lineTo(bx - side * 2, by + 7).stroke({ width: 5, color: Color.bronze, alpha: 0.9 * alpha, cap: 'round' });
    }
    g.circle(cx, cy, 2.6).fill({ color: Color.coral, alpha });
  }

  update(dt: number, battleDt: number): void {
    const { battle } = this.env;
    const now = battle.time;
    for (const l of this.looks) {
      if (!l.on) continue;
      l.wave += battleDt;
      if (!l.leaving) {
        // The sim's `duelEnd` is the usual end; these are the ones it cannot send (a gunner sold or merged away) or that came a tick late.
        const unit = l.unit;
        if (now >= l.until + 0.1 || !unit || battle.units[unit.cell]?.uid !== unit.uid) this.leaveNow(l);
      }
      this.follow(l);
      // Shots that have flown: the poster jolts and a scrap of paper or two comes off it.
      while (l.landTail < l.landHead && (l.landAt[l.landTail % FLIGHTS] as number) <= now) {
        l.landTail++;
        if (!l.leaving) this.land(l);
      }
      l.jolt = Math.max(0, l.jolt - dt * 6);
      if (l.leaving) {
        l.leave.tick(battleDt, dt);
        const k = l.leave.k(LEAVE[0], LEAVE[1]);
        if (k >= 1) {
          this.off(l);
          continue;
        }
        const e = Ease.cubicOut(k);
        l.root.position.set(l.aimX + (l.tilt > 0 ? 1 : -1) * 12 * k, l.aimY + 40 * k * k);
        l.root.rotation = l.tilt + (l.tilt > 0 ? 1 : -1) * 0.5 * k * k;
        l.root.alpha = 1 - e;
        this.drawThread(l, 1, k, 1 - e);
        this.drawPistols(l, k, 1 - e);
      } else {
        l.slap.tick(battleDt, dt);
        const k = l.slap.k(SLAP_LIFE[0], SLAP_LIFE[1]);
        this.pose(l, k, 1);
        this.drawThread(l, Math.min(1, k * 1.6), 0, 1);
        this.drawPistols(l, 0, 1);
      }
    }
  }

  /** A shot lands on the poster: it jumps and a scrap or two of paper comes off, a different amount each time. */
  private land(l: Look): void {
    const { stage } = this.env;
    l.jolt = 1;
    if (stage.reduced || stage.detail === 0) return;
    const k = 0.7 + 0.3 * (l.shots % 3);
    stage.fx.ps.burst(SCRAP, l.aimX, l.aimY, { scale: k, count: l.shots % 2 === 0 ? 1 : 0.5 });
  }

  private off(l: Look): void {
    l.on = false;
    l.leaving = false;
    l.root.visible = false;
    l.thread.visible = false;
    l.pistols.visible = false;
    l.thread.clear();
    l.pistols.clear();
    l.unit = null;
    l.enemy = null;
  }

  clear(): void {
    for (const l of this.looks) this.off(l);
  }

  destroy(): void {
    for (const o of this.offs) o();
    this.clear();
    for (const l of this.looks) {
      l.root.destroy({ children: true });
      l.thread.destroy();
      l.pistols.destroy();
    }
    this.looks.length = 0;
  }

  /** The duels alive right now, and how many are leaving (QA and tests). */
  live(): { duels: number; leaving: number } {
    return { duels: this.looks.filter((l) => l.on).length, leaving: this.looks.filter((l) => l.on && l.leaving).length };
  }
}
