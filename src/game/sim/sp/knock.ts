/**
 * Knock It Off! (frost queen, King; docs/design_skills_v2.md 3.8, 4.4, design rule 5): the queen stares at us, knocks the glass off the
 * table, it breaks where the slowed and frozen enemies are thickest and a shard flies into every chilled enemy near the impact. The chill
 * is not added to, it is SPENT: control turned into damage.
 *
 *  - Chilled = slowed (`ST_SLOW`) or frozen (`ST_FREEZE`). A frozen enemy counts as frozen even if it is also slowed. Ready when at least
 *    `minChilled` chilled enemies stand inside the queen's own range.
 *  - The impact is the chilled enemy in her range that has the most chilled enemies of its own kind (frozen with frozen, slowed with slowed)
 *    within `knot` px (centre distance, itself counted), counted among the chilled enemies in her range. The enemy the laser's dot covers
 *    comes first when the laser is on (any of them: only those are candidates, the best knot among them wins); ties go to skill order. The
 *    glass lands on that enemy where it stands.
 *  - Shards go to every chilled enemy whose body touches the circle of `radius` round the impact (the impact's own enemy and enemies
 *    outside the queen's range included), in skill order. Which kind each is (frozen 5 D, slowed 3 D) is fixed before any damage is dealt.
 *  - Each shard hurts through `damageEnemy` (armour or ward, the vulnerability cap, the electric blanket's "slowed" bonus, the elite / boss
 *    allowance; no crit; D = the queen's `stats.damage` at the cast) and THEN the chill is spent, so an enemy the shard kills still counts
 *    as chilled for the mages' burst (`killEnemy` looks at the status mask) and the blanket's bonus is in the number. A survivor loses its
 *    slow, and a frozen one its freeze and, like a normal thaw, can not be frozen again for `CC_IMMUNE_AFTER` (4 s). A slowed enemy gets no
 *    window: the blizzard may slow it again at once. Nothing new is applied: no slow, freeze or stun.
 *  - Elites and bosses are shattered like the rest: they lose the slow their cap allowed (a boss never freezes, so it never takes the 5 D);
 *    a frozen elite takes 5 D. Their allowance caps the damage as always.
 *  - Instant: everything happens in the cast's tick. The glass's fall in the picture (0.5 s) is only the view's time.
 *  - Tap, Tap, Fridge Drop! (was "Cupboard Crash"; the rules are the same, the owner asked for a falling fridge as the big last beat; `part` stays 'cupboard') (`ROW.form`, the mages' class quest done, sim/quests.ts `hasForm`, decided at the cast): a combo of three beats,
 *    the first at the cast and the others `gap` s apart on the delayed list, each its own `spCast` (`fall` 1 to 3). Ready with `form.minChilled`
 *    chilled enemy in reach. Beats 1 and 2 are CUPS: a small cup drops on ONE chilled enemy in the queen's reach, the one with the least health
 *    (ties to skill order), a different one from the first cup's when another stands there, for `cup` x D of the cast, and the chill is KEPT.
 *    Beat 3 is the FRIDGE (`part` 'cupboard'): it lands on the enemy with the most enemies within `blast` px; a shard hits EVERY chilled
 *    enemy on the whole path (no reach limit), each for `crash` x the plain damage of its kind (slowed `slowed` D, frozen `frozen` D); then
 *    it bursts into ice `land` s later (when it hits in the picture) and every enemy within `blast` px of the landing then freezes for `freeze` s. A chilled survivor out of the blast has its chill spent as
 *    the plain skill does, one in it keeps it. A beat that finds nobody does nothing; a queen that left the board drops no more. The plain skill never hits
 *    a chilled enemy out of its reach, never twice and never keeps the chill: the form is the plain cast plus two cups, over the whole path.
 */
import type { SpKnockShard } from '../../api';
import { CC_IMMUNE_AFTER } from '../../data/balance';
import { SP_ROWS } from '../../data/spSkills';
import { applyStatus, damageEnemy } from '../enemies';
import type { Sim } from '../sim';
import { ST_FREEZE, ST_SLOW, type SimEnemy, type SimUnit } from '../types';
import { hasForm } from '../quests';
import { announceCast, castListened } from './cast';
import { later, registerLater, type LaterItem } from './later';
import { enemiesAround } from './near';
import { collectInReach, sortSkillOrder } from './target';
import type { SpHandler } from './types';

const ROW = SP_ROWS.knock;

const reach: SimEnemy[] = [];
const candidates: SimEnemy[] = [];
const shards: SimEnemy[] = [];
const wasFrozen: boolean[] = [];
/** The enemies the fridge's burst reaches (beat 3 of the form), found before its damage. */
const blasted: SimEnemy[] = [];

/** Slowed or frozen. */
export function isChilled(e: SimEnemy): boolean {
  return (e.mask & (ST_SLOW | ST_FREEZE)) !== 0;
}

/** Frozen (5 D) as against only slowed (3 D). */
function isFrozenKind(e: SimEnemy): boolean {
  return (e.mask & ST_FREEZE) !== 0;
}

/**
 * Spends the chill of an enemy: its slow goes, and its freeze goes with the same 4 s window of immunity a normal thaw starts
 * (`statusStep`). Applies nothing. Exported for the tests.
 */
export function consumeChill(s: Sim, e: SimEnemy): void {
  let m = e.mask;
  if ((m & ST_SLOW) !== 0) {
    e.slow = 0;
    e.slowUntil = 0;
    m &= ~ST_SLOW;
  }
  if ((m & ST_FREEZE) !== 0) {
    e.frozen = false;
    e.freezeUntil = 0;
    e.ccImmuneUntil = s.time + CC_IMMUNE_AFTER;
    m &= ~ST_FREEZE;
  }
  e.mask = m;
}

/**
 * The chilled enemies inside the queen's range, in skill order, into `candidates`. Returns how many. `reach` is scratch.
 */
function collectCandidates(s: Sim, u: SimUnit): number {
  collectInReach(s, u, reach);
  candidates.length = 0;
  for (const e of reach) if (isChilled(e)) candidates.push(e);
  return candidates.length;
}

/** The chilled enemy the glass lands on, or null when fewer than `min` are in reach (`collectCandidates` ran first). */
function chooseImpact(min: number): SimEnemy | null {
  const n = candidates.length;
  if (n < min) return null;
  const r2 = ROW.knot * ROW.knot;
  // Skill order puts the laser's enemies first, so when the first candidate is under the dot only the ones under it can win.
  const laser = (candidates[0] as SimEnemy).focused;
  let best: SimEnemy | null = null;
  let bestN = -1;
  for (let i = 0; i < n; i++) {
    const a = candidates[i] as SimEnemy;
    if (laser && !a.focused) break;
    const kind = isFrozenKind(a);
    let count = 0;
    for (let j = 0; j < n; j++) {
      const b = candidates[j] as SimEnemy;
      if (isFrozenKind(b) !== kind) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (dx * dx + dy * dy <= r2) count++;
    }
    if (count > bestN) {
      best = a;
      bestN = count;
    }
  }
  return best;
}

/**
 * The plain cast: impact, shards, damage (`d` = the queen's damage at the cast) and the chill spent. Returns false when there was no impact.
 */
function drop(s: Sim, u: SimUnit, min: number, d: number): boolean {
  collectCandidates(s, u);
  const impact = chooseImpact(min);
  if (impact === null) return false;
  const ix = impact.x;
  const iy = impact.y;
  // The shards: every chilled enemy the circle touches. Their kinds are fixed now, before any damage changes anything.
  enemiesAround(s, ix, iy, ROW.radius, shards);
  let n = 0;
  for (let i = 0; i < shards.length; i++) {
    const e = shards[i] as SimEnemy;
    if (!isChilled(e)) continue;
    shards[n] = e;
    wasFrozen[n] = isFrozenKind(e);
    n++;
  }
  shards.length = n;
  wasFrozen.length = n;
  if (castListened(s)) {
    const list: SpKnockShard[] = [];
    for (let i = 0; i < n; i++) {
      const e = shards[i] as SimEnemy;
      list.push({ uid: e.uid, x: e.x, y: e.y, frozen: wasFrozen[i] as boolean });
    }
    announceCast(s, u, { skill: 'knock', data: { impactX: ix, impactY: iy, radius: ROW.radius, shards: list, fall: 0 } });
  }
  const type = u.spec.damageType;
  for (let i = 0; i < n; i++) {
    const e = shards[i] as SimEnemy;
    if (e.dead) continue;
    // Damage first, then the chill goes: a fallen enemy leaves with its status on (the mages' burst), a survivor with none.
    if (!damageEnemy(s, e, (wasFrozen[i] ? ROW.frozen : ROW.slowed) * d, type, u, false, null)) consumeChill(s, e);
  }
  shards.length = 0;
  wasFrozen.length = 0;
  return true;
}

/** The cup's target: the chilled enemy in the queen's reach with the least health, not `not` (a uid) unless it is the only one. `collectCandidates` ran first. */
function cupTarget(not: number): SimEnemy | null {
  let best: SimEnemy | null = null;
  for (const e of candidates) if (e.uid !== not && (best === null || e.hp < best.hp)) best = e;
  return best ?? (candidates[0] ?? null);
}

/** Beat 1 and 2: a cup on one chilled enemy, the chill kept. Returns its uid, or -1 when nobody was there. */
function cup(s: Sim, u: SimUnit, d: number, fall: number, not: number): number {
  collectCandidates(s, u);
  const e = cupTarget(not);
  if (e === null) return -1;
  if (castListened(s)) {
    const list: SpKnockShard[] = [{ uid: e.uid, x: e.x, y: e.y, frozen: isFrozenKind(e) }];
    announceCast(s, u, { skill: 'knock', data: { impactX: e.x, impactY: e.y, radius: 0, shards: list, fall, part: 'cup' } });
  }
  const uid = e.uid;
  damageEnemy(s, e, ROW.form.cup * d, u.spec.damageType, u, false, null);
  return uid;
}

/** Where the fridge lands: the live enemy with the most live enemies within `blast` px (ties to the first in the list), or null. */
function landing(s: Sim): SimEnemy | null {
  const r2 = ROW.form.blast * ROW.form.blast;
  let best: SimEnemy | null = null;
  let bestN = -1;
  for (const a of s.enemies) {
    if (a.dead) continue;
    let count = 0;
    for (const b of s.enemies) {
      if (b.dead) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (dx * dx + dy * dy <= r2) count++;
    }
    if (count > bestN) {
      best = a;
      bestN = count;
    }
  }
  return best;
}

/**
 * Beat 3: the fridge. It lands on the biggest crowd (`landing`); every chilled enemy of the path takes `crash` x its kind's plain damage;
 * then the fridge bursts into ice and every enemy within `blast` px freezes for `freeze` s. The chill of a survivor out of the blast is
 * spent as the plain skill does; one in the blast keeps it (the blast's freeze takes its place, a spent freeze's 4 s window would stop it).
 */
function cupboard(s: Sim, u: SimUnit, d: number, fall: number): void {
  const land = landing(s);
  if (land === null) return;
  const lx = land.x;
  const ly = land.y;
  // The burst's enemies, by the same body test as every circle of the skills, fixed before the crash changes anything.
  enemiesAround(s, lx, ly, ROW.form.blast, blasted);
  shards.length = 0;
  for (const e of s.enemies) if (!e.dead && isChilled(e)) shards.push(e);
  const n = shards.length;
  sortSkillOrder(shards);
  for (let i = 0; i < n; i++) wasFrozen[i] = isFrozenKind(shards[i] as SimEnemy);
  wasFrozen.length = n;
  if (castListened(s)) {
    const list: SpKnockShard[] = [];
    for (let i = 0; i < n; i++) {
      const e = shards[i] as SimEnemy;
      list.push({ uid: e.uid, x: e.x, y: e.y, frozen: wasFrozen[i] as boolean });
    }
    announceCast(s, u, { skill: 'knock', data: { impactX: lx, impactY: ly, radius: ROW.form.blast, shards: list, fall, part: 'cupboard' } });
  }
  const type = u.spec.damageType;
  for (let i = 0; i < n; i++) {
    const e = shards[i] as SimEnemy;
    if (e.dead) continue;
    if (!damageEnemy(s, e, (wasFrozen[i] ? ROW.frozen : ROW.slowed) * ROW.form.crash * d, type, u, false, null) && !blasted.includes(e)) consumeChill(s, e);
  }
  shards.length = 0;
  wasFrozen.length = 0;
  blasted.length = 0;
  later(s, ROW.form.land, 'knock', { unit: u, a: 4, x: lx, y: ly });
}

/** The fridge's burst, `land` s after beat 3 (when it hits in the picture): every enemy within `blast` px of where it landed freezes. */
function burst(s: Sim, u: SimUnit, x: number, y: number): void {
  enemiesAround(s, x, y, ROW.form.blast, blasted);
  for (const e of blasted) applyStatus(s, e, 'freeze', 1, ROW.form.freeze, u);
  blasted.length = 0;
}

// The later beats of the form: `a` is the beat's number, `b` the queen's damage at the cast, `x` the uid of the first cup's enemy. Not the first cast of the skill.
// `a` 4 is the fridge's burst, at (`x`, `y`).
registerLater('knock', (s: Sim, item: LaterItem) => {
  const u = item.unit;
  if (!u) return;
  // The burst of a fridge already falling: it lands even if the queen left the board meanwhile.
  if (item.a >= 4) return burst(s, u, item.x, item.y);
  if (u.removed) return;
  s.spFirst = false;
  if (item.a >= 3) cupboard(s, u, item.b, item.a);
  else cup(s, u, item.b, item.a, item.x);
});

export const knock: SpHandler = {
  ready(s, u) {
    return collectCandidates(s, u) >= (hasForm(s, u) ? ROW.form.minChilled : ROW.minChilled);
  },

  cast(s, u) {
    const d = u.stats.damage;
    if (!hasForm(s, u)) return drop(s, u, ROW.minChilled, d);
    const first = cup(s, u, d, 1, -1);
    if (first < 0) return false;
    later(s, ROW.form.gap, 'knock', { unit: u, a: 2, b: d, x: first });
    later(s, 2 * ROW.form.gap, 'knock', { unit: u, a: 3, b: d });
    return true;
  },
};
