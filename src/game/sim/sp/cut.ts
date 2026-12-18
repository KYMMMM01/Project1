/**
 * Already Cut (samurai, King; docs/design_skills_v2.md 3.2, 4.4, 4.5): a white afterimage crosses a stretch of road, thin lines are drawn on
 * up to `max` enemies in it, and `fuse` seconds later every line opens at once and cuts `power` x D. Nothing happens at the cast but the
 * marking (no bleed: bleeding is the passive's); everything happens when the lines open.
 *
 *  - Reach: the anchor is the first enemy in skill order (the laser's dot, elites and bosses, the farthest along, the lower `uid`) among
 *    the enemies inside the samurai's own range (rank 4). The stretch is measured along the road, `half` px either side of the anchor
 *    (`pathGap`, the same measure the passive's line uses), and takes in every enemy of it, in reach or not.
 *  - Marks: up to `max` of the stretch's enemies, the closest to the anchor first (the anchor first of all; equal gaps in skill order).
 *    Two samurai (or one that casts again inside the fuse) may mark the same enemy: each cast is its own, each line cuts.
 *  - Ready: at least `minEnemies` enemies in the stretch, or an elite or a boss inside the samurai's range.
 *  - Opening, all at the same instant: a line whose enemy is alive cuts it. A line whose enemy died meanwhile moves to the nearest living
 *    enemy whose body is within `reaim` px of the dead one's last place and that carries no line (of any cast still waiting) and was not
 *    cut by another line at this same instant; with no such enemy the line goes out. Every line is settled first, then the event goes out,
 *    then the cuts are dealt in the order of the marks, so a cut that kills does not change which lines moved.
 *  - Damage: `power` x D (D = the samurai's `stats.damage` at the CAST), through `damageEnemy` (armour, ward, the vulnerability cap, the
 *    elite / boss allowance), no crit, no random numbers. The cut belongs to the cast, not to the cat: it opens even if the samurai was
 *    sold, merged, molted or awakened meanwhile (the damage is credited to it all the same).
 *  - It rides the delayed list (`later.ts`), so it stands still with a choice popup, goes at 2x and 3x speed with the simulation, runs
 *    through a wave or stage change, and, since nothing runs in `prep`, a cut that falls due there opens in the first tick of the next
 *    wave. Nothing is saved.
 *  - Already Cut. For Real! (`ROW.form`, the warriors' class quest done, sim/quests.ts `hasForm`, decided at the cast): same stretch, same
 *    number of lines, but they are given to the MOST WOUNDED enemies of the stretch first (health / maximum, the lowest first; equal ratios
 *    keep the order of the plain cut: the closest to the anchor). At the cast, every PLAIN enemy (no elite, boss or wave target) that got a
 *    line and has `execute` of its maximum health or less is cut on the spot: it takes all its shield and health at once through
 *    `dealDamage`, so the kill, the fish, the splits and the quest count go the normal way and the samurai is credited. Its line is used up
 *    and is not among the marks; the cast announces them as `executed`. The lines left do not open once: each wound BURSTS `form.bursts`
 *    times, the first as the fuse ends (the usual opening, `cutOpen`) and then every `form.burstGap` s (`cutBurst`, on the delayed list), each
 *    for `form.burstPower` D on the enemy the line landed on at the first burst (a moved line's new host). A burst on an enemy that died
 *    or left is skipped. 3 x 0.6 = 1.8 D in all against the plain single 1.4 D (a hand estimate, not measured).
 */
import { SP_ROWS } from '../../data/spSkills';
import { pathGap, wrapPath } from '../../geometry';
import type { EnemyId, SpCutLine, SpCutMark } from '../../api';
import { damageEnemy, dealDamage } from '../enemies';
import { hasForm } from '../quests';
import type { Sim } from '../sim';
import type { SimEnemy, SimUnit } from '../types';
import { announceCast, castListened } from './cast';
import { later, registerLater, type LaterItem } from './later';
import { nearestEnemyAround } from './near';
import { collectInReach, skillBefore } from './target';
import type { SpHandler } from './types';

const ROW = SP_ROWS.cut;

/** A cast waiting for its lines to open. */
interface Waiting {
  id: number;
  unit: SimUnit;
  at: number;
  marks: SimEnemy[];
  /** Damage of one cut (one burst, with the form), worked out at the cast. */
  damage: number;
  /** How many times each line bursts (1 without the form). */
  bursts: number;
  /** The enemies the lines landed on at the first burst (the later bursts go to these, the dead skipped). */
  hosts: SimEnemy[];
}

/** What is waiting in one battle (the simulation holds no field for it; nothing is saved). */
interface Book {
  seq: number;
  waiting: Waiting[];
  /** The enemies cut so far at the instant `openedAt` (a moved line must not pile onto one of them). */
  opened: SimEnemy[];
  openedAt: number;
  /** Casts whose lines have opened and still have bursts to come (the form). */
  bursting: Waiting[];
}

const books = new WeakMap<Sim, Book>();

function bookOf(s: Sim): Book {
  let b = books.get(s);
  if (!b) {
    b = { seq: 0, waiting: [], opened: [], openedAt: -1, bursting: [] };
    books.set(s, b);
  }
  return b;
}

const reach: SimEnemy[] = [];
/** The stretch the plan found (before `max`), the anchor's index in `reach` is always 0. */
const stretch: SimEnemy[] = [];

/** True when the enemy carries a line of a cast that has not opened yet. */
function carriesLine(book: Book, e: SimEnemy): boolean {
  for (const w of book.waiting) if (w.marks.includes(e)) return true;
  return false;
}

/**
 * Works out the cast for cat `u` into `reach` (the enemies inside its range, in skill order) and `stretch` (the enemies of the stretch,
 * the closest to the anchor first). Returns the anchor, or null when the skill has nothing to do now. Changes nothing in the battle.
 */
function plan(s: Sim, u: SimUnit, half: number): SimEnemy | null {
  collectInReach(s, u, reach);
  const anchor = reach[0];
  if (!anchor) return null;
  stretch.length = 0;
  for (const e of s.enemies) if (!e.dead && pathGap(e.travelled, anchor.travelled) <= half) stretch.push(e);
  // Closest to the anchor first, a tie in skill order (insertion sort: a stretch holds a few dozen enemies at most).
  for (let i = 1; i < stretch.length; i++) {
    const e = stretch[i] as SimEnemy;
    const g = pathGap(e.travelled, anchor.travelled);
    let j = i - 1;
    while (j >= 0) {
      const o = stretch[j] as SimEnemy;
      const og = pathGap(o.travelled, anchor.travelled);
      if (og < g || (og === g && skillBefore(o, e))) break;
      stretch[j + 1] = o;
      j--;
    }
    stretch[j + 1] = e;
  }
  if (stretch.length >= ROW.minEnemies) return anchor;
  for (const e of reach) if (e.isElite || e.isBoss) return anchor;
  return null;
}

/** The enemies the lines of the cast being opened cut (in the order of the marks), and the lines for the event. */
const targets: SimEnemy[] = [];
const lines: SpCutLine[] = [];

/** The lines of one cast open. */
function open(s: Sim, book: Book, w: Waiting): void {
  if (book.openedAt !== s.time) {
    book.opened.length = 0;
    book.openedAt = s.time;
  }
  const listened = s.ev.has('cutOpen');
  lines.length = 0;
  targets.length = 0;
  // 1. Settle every line against the field as it is now (nobody is hurt yet).
  const skip = (e: SimEnemy): boolean => carriesLine(book, e) || book.opened.includes(e) || targets.includes(e);
  for (const host of w.marks) {
    let to: SimEnemy | null = null;
    if (!host.dead) to = host;
    else to = nearestEnemyAround(s, host.x, host.y, ROW.reaim, skip);
    if (to) targets.push(to);
    if (listened) {
      lines.push({
        uid: host.uid, kind: to === null ? 'lost' : to === host ? 'cut' : 'moved', to: to ? to.uid : 0,
        x: host.x, y: host.y, toX: to ? to.x : host.x, toY: to ? to.y : host.y,
      });
    }
  }
  const i = book.waiting.indexOf(w);
  if (i >= 0) book.waiting.splice(i, 1);
  for (const e of targets) book.opened.push(e);
  // 2. The event, then 3. the cuts in the order of the marks.
  if (listened) s.ev.emit('cutOpen', { cutId: w.id, unit: w.unit, at: w.at, bursts: w.bursts, lines: lines.slice() });
  const cuts = targets.slice();
  // The form: the wounds burst again `burstGap` apart on the enemies the lines landed on (the list is on the delayed list, so it stands still with a popup).
  if (w.bursts > 1) {
    w.hosts = cuts;
    book.bursting.push(w);
    for (let n = 1; n < w.bursts; n++) later(s, n * ROW.form.burstGap, 'cut', { unit: w.unit, a: w.id, b: n });
  }
  for (const e of cuts) if (!e.dead) damageEnemy(s, e, w.damage, w.unit.spec.damageType, w.unit, false, null);
}

/** One later burst of a cast's wounds (`n` counts from 1; the first burst was the opening). A burst on an enemy that died or left is skipped. */
function burst(s: Sim, book: Book, w: Waiting, n: number): void {
  const last = n >= w.bursts - 1;
  if (last) book.bursting.splice(book.bursting.indexOf(w), 1);
  const hits: SpCutMark[] = [];
  for (const e of w.hosts) if (!e.dead) hits.push({ uid: e.uid, x: e.x, y: e.y });
  if (s.ev.has('cutBurst')) s.ev.emit('cutBurst', { cutId: w.id, unit: w.unit, burst: n + 1, bursts: w.bursts, hits });
  const cuts = w.hosts.slice();
  for (const e of cuts) if (!e.dead) damageEnemy(s, e, w.damage, w.unit.spec.damageType, w.unit, false, null);
}

/** Puts `stretch` in the order of the form: the lowest health share first (stable, so a tie keeps the closest to the anchor first). */
function woundedFirst(): void {
  for (let i = 1; i < stretch.length; i++) {
    const e = stretch[i] as SimEnemy;
    const r = e.hp / e.maxHp;
    let j = i - 1;
    while (j >= 0 && (stretch[j] as SimEnemy).hp / (stretch[j] as SimEnemy).maxHp > r) {
      stretch[j + 1] = stretch[j] as SimEnemy;
      j--;
    }
    stretch[j + 1] = e;
  }
}

/** The enemies a form cast executes, and where they stood (for the event). */
const doomed: SimEnemy[] = [];

registerLater('cut', (s: Sim, item: LaterItem) => {
  const book = books.get(s);
  if (!book) return;
  if (item.b > 0) {
    const w = book.bursting.find((x) => x.id === item.a);
    if (w) burst(s, book, w, item.b);
    return;
  }
  const w = book.waiting.find((x) => x.id === item.a);
  if (w) open(s, book, w);
});

export const cut: SpHandler = {
  ready(s, u) {
    return plan(s, u, ROW.half) !== null;
  },

  cast(s, u) {
    const anchor = plan(s, u, ROW.half);
    if (!anchor) return false;
    const form = hasForm(s, u);
    if (form) woundedFirst();
    let marks = stretch.slice(0, ROW.max);
    const done: Array<SpCutMark & { id: EnemyId; path: number }> = [];
    if (form) {
      // The executions: decided on the field as it is at the cast, dealt after the list is taken (a kill may split and so change `s.enemies`).
      doomed.length = 0;
      for (const e of marks) if (!e.isElite && !e.isBoss && !e.target && e.hp <= e.maxHp * ROW.form.execute) doomed.push(e);
      for (const e of doomed) done.push({ uid: e.uid, id: e.id, x: e.x, y: e.y, path: wrapPath(e.travelled) });
      if (doomed.length > 0) marks = marks.filter((e) => !doomed.includes(e));
      for (const e of doomed) dealDamage(s, e, e.hp + e.shield, u.spec.damageType, u, false, null, true);
      doomed.length = 0;
    }
    const book = bookOf(s);
    const w: Waiting = {
      id: ++book.seq, unit: u, at: s.time, marks, damage: (form ? ROW.form.burstPower : ROW.power) * u.stats.damage,
      bursts: form ? ROW.form.bursts : 1, hosts: [],
    };
    // Every line may have been used up by an execution: then nothing is left to open.
    if (marks.length > 0) {
      book.waiting.push(w);
      later(s, ROW.fuse, 'cut', { unit: u, a: w.id });
    }
    if (castListened(s)) {
      const list: SpCutMark[] = [];
      for (const e of marks) list.push({ uid: e.uid, x: e.x, y: e.y });
      announceCast(s, u, {
        skill: 'cut',
        data: {
          cutId: w.id, anchorUid: anchor.uid, anchorPath: wrapPath(anchor.travelled), fromPath: wrapPath(anchor.travelled - ROW.half),
          toPath: wrapPath(anchor.travelled + ROW.half), at: s.time, fuse: ROW.fuse, marks: list, form, bursts: w.bursts, executed: done,
        },
      });
    }
    return true;
  },
};
