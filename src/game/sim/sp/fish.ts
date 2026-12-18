/**
 * Turn Into Fish! (alchemist, King; docs/design_skills_v2.md 3.11 and 4.4.1, section 7 questions 5, 11 and 12): five flasks fly. One big flask
 * turns an elite or a boss into a fish for a moment; the small ones turn the weakest ordinary enemies into fish for good.
 *
 *  - The big flask goes to the first elite or boss, in skill order (`skillBefore`: the laser's dot, then the one that has travelled farthest),
 *    that is inside the alchemist's range, is neither a fish nor locked, and that at least `reachMin` (3) cats can hit right now (the cats
 *    whose range holds it, not blocked, the alchemist among them: `reachCount`). It walks at `fishSpeed` (a quarter) of its speed for
 *    `fishTime` (boss 4 s, elite 2.5 s) and then cannot be turned again for `fishLock` (boss 8 s, elite 5 s). The status is `transmuteSpecial`
 *    (`enemies.ts`), outside `applyStatus` on purpose: it goes past the slow cap of elites and bosses, the enemy's resistance, the pills'
 *    and the vaccine's immunity and the butler level, and it is not a slow (`slow` stays 0), so nothing that asks "is it slowed" sees it.
 *    Everything else about the enemy runs on: its abilities, its rage, its damage allowance, the damage it takes.
 *  - The small flasks (4 when there is a big one, else 5) go to the ordinary enemies inside the alchemist's range whose CURRENT health is at
 *    most `maxHp` (60%) of one cucumber of the wave they were born in (`SimEnemy.baseHp`): the lowest current health first, ties in skill
 *    order. Elites, bosses and a wave's target are never taken. Each is removed by `transmuteEnemy` (`enemies.ts`): not a kill in the
 *    passive's sense (no split, no burst, no harvest, no shatter, no `hit`), but it counts in `Sim.kills`, pays its fish twice (`bounty`)
 *    through `earnFish` and says `enemyDie` with `transmuted`.
 *  - Ready (asked every 0.2 s while the gauge is full): there is an elite or boss the big flask can take, OR at least `minTargets` (2) enemies
 *    for small flasks. With a big flask the small ones are thrown too, even if there is none; without one the cast waits for two. "First
 *    the elite or boss" means "if there is one", it is not a reason to wait.
 *  - Reach is the alchemist's own range for everything (`inReachOnly`; false would mean the whole field). No damage, no crit, no random draw.
 *  - Popcorn Flasks (`ROW.form`, the tricksters' class quest done, sim/quests.ts `hasForm`, decided at the cast; recast on kill, as Sylas in
 *    TFT): `form.flasks` small flasks fly instead of the base count (the big one is the base's). A plain enemy such a flask turns into a fish
 *    is NOT taken off at once: it walks on as a fish (`fishPlain`) and POPS `form.pop` seconds later on the delayed list (kind 'pop'). The
 *    pop is the same removal as the base's (`transmuteEnemy`: counts as a kill of the alchemist, no split or burst) paying `form.bounty` times
 *    its fish; and at that moment a new small flask springs from it to the NEAREST weak plain enemy (the same health test as the base, anywhere
 *    on the field, not a fish yet) and turns it into a fish in its turn. Each of the first fish carries an equal share of `form.chain` pops
 *    (the share is kept on the item, so there is no shared counter and nothing to save); a chain ends when no weak enemy is left. A
 *    sold alchemist's fish still pop, but nobody is credited. `fishPop` says each pop before its `enemyDie`.
 */
import type { SpFishData, SpFishTarget } from '../../api';
import { SP_ROWS } from '../../data/spSkills';
import { CELL_COUNT } from '../../geometry';
import { fishPlain, transmuteEnemy, transmuteSpecial } from '../enemies';
import type { Sim } from '../sim';
import type { SimEnemy, SimUnit } from '../types';
import { hasForm } from '../quests';
import { announceCast, castListened } from './cast';
import { later, registerLater, type LaterItem } from './later';
import { inRangeOf } from './near';
import { collectInReach, sortSkillOrder } from './target';
import type { SpHandler } from './types';

const ROW = SP_ROWS.fish;

/** Module scratch: the enemies in reach in skill order, and the small flasks' targets (lowest health first). */
const found: SimEnemy[] = [];
const weak: SimEnemy[] = [];
/** How many cats can hit the big flask's target (set by `pickBig`). */
let bigCats = 0;

/** How many cats can hit the enemy right now: the cats whose range holds it and that no hazard has stopped. */
export function reachCount(s: Sim, e: SimEnemy): number {
  let n = 0;
  for (let c = 0; c < CELL_COUNT; c++) {
    const u = s.units[c];
    if (u && !u.blocked && inRangeOf(c, u.stats.range, e)) n++;
  }
  return n;
}

/** The enemies the flasks may go to, in skill order. */
function gather(s: Sim, u: SimUnit): void {
  if (ROW.inReachOnly) {
    collectInReach(s, u, found);
    return;
  }
  found.length = 0;
  for (const e of s.enemies) if (!e.dead) found.push(e);
  sortSkillOrder(found);
}

/** Can the big flask turn this one into a fish now: an elite or a boss, no fish yet, not locked, and `reachMin` cats can hit it. */
function pickBig(s: Sim): SimEnemy | null {
  for (const e of found) {
    if ((!e.isBoss && !e.isElite) || s.time < e.fishLockUntil) continue;
    const cats = reachCount(s, e);
    if (cats < ROW.reachMin) continue;
    bigCats = cats;
    return e;
  }
  return null;
}

/** A small flask may take this enemy: an ordinary one, not a fish yet, whose current health is at most `maxHp` of its wave's cucumber. */
function isWeak(e: SimEnemy): boolean {
  if (e.dead || e.isBoss || e.isElite || e.target || e.fish) return false;
  // A hair of slack: a coin is exactly 60% of a cucumber, and the two products must not disagree in the last bit.
  return e.hp <= ROW.maxHp * e.baseHp * (1 + 1e-9);
}

/** Fills `weak` with up to `n` small-flask targets, the lowest current health first (an equal health keeps skill order). */
function pickWeak(n: number): void {
  weak.length = 0;
  if (n <= 0) return;
  for (const e of found) {
    if (!isWeak(e)) continue;
    let at = weak.length;
    if (at < n) weak.push(e);
    else if (e.hp < (weak[n - 1] as SimEnemy).hp) at = n - 1;
    else continue;
    while (at > 0 && e.hp < (weak[at - 1] as SimEnemy).hp) {
      weak[at] = weak[at - 1] as SimEnemy;
      at--;
    }
    weak[at] = e;
  }
}

/** Plans one cast: who gets the big flask (or null) and fills `weak`. Changes nothing in the battle. */
function plan(s: Sim, u: SimUnit): SimEnemy | null {
  gather(s, u);
  const big = pickBig(s);
  pickWeak(hasForm(s, u) ? ROW.form.flasks : big ? ROW.smallTargets.withBig : ROW.smallTargets.withoutBig);
  return big;
}

export const fish: SpHandler = {
  ready(s, u) {
    const big = plan(s, u);
    return big !== null || weak.length >= ROW.minTargets;
  },

  cast(s, u) {
    const big = plan(s, u);
    if (big === null && weak.length < ROW.minTargets) return false;
    const form = hasForm(s, u);
    const seconds = big ? (big.isBoss ? ROW.fishTime.boss : ROW.fishTime.elite) : 0;
    const lock = big ? (big.isBoss ? ROW.fishLock.boss : ROW.fishLock.elite) : 0;
    // Where the enemies stand NOW is what the flasks fly to; the payload is built only if somebody listens.
    let bigShot: SpFishData['big'] = null;
    let small: SpFishTarget[] = [];
    if (big !== null && castListened(s)) bigShot = { uid: big.uid, x: big.x, y: big.y, boss: big.isBoss, seconds, lock, cats: bigCats };
    let pop: SpFishTarget[] = [];
    if (castListened(s)) {
      const shots = weak.map((e) => ({ uid: e.uid, x: e.x, y: e.y }));
      if (form) pop = shots;
      else small = shots;
    }
    announceCast(s, u, { skill: 'fish', data: { big: bigShot, small, pop, popSeconds: form ? ROW.form.pop : 0 } });
    if (big) transmuteSpecial(s, big, seconds, lock);
    if (!form) {
      for (const e of weak) transmuteEnemy(s, e, u, ROW.bounty);
      return true;
    }
    const share = Math.max(1, Math.floor(ROW.form.chain / weak.length));
    for (const e of weak) startPop(s, u, e, share);
    return true;
  },
};

/** Turns `e` into a popcorn fish that pops in `form.pop` s; `left` pops (this one included) remain on its chain. */
function startPop(s: Sim, u: SimUnit, e: SimEnemy, left: number): void {
  if (fishPlain(s, e, ROW.form.pop)) later(s, ROW.form.pop, 'pop', { unit: u, enemy: e, a: left });
}

/** The nearest weak plain enemy to (`x`, `y`) that is not a fish yet; the first in field order wins a tie. */
function nearestWeak(s: Sim, x: number, y: number): SimEnemy | null {
  let best: SimEnemy | null = null;
  let bestD = Infinity;
  for (const e of s.enemies) {
    if (!isWeak(e)) continue;
    const d = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

/**
 * A popcorn fish pops: the flask springs to the next one first (so the picture can throw it), then the fish is removed and pays. A fish the
 * cats knocked out before its pop (it walks slowly in their reach) has paid its kill already, but the chain still goes on from where it fell:
 * otherwise the cats' own hits would end most chains at the first pop.
 */
function pop(s: Sim, item: LaterItem): void {
  const e = item.enemy;
  if (!e) return;
  const killer = item.unit && !item.unit.removed ? item.unit : null;
  const next = item.a > 1 ? nearestWeak(s, e.x, e.y) : null;
  if (s.ev.has('fishPop')) s.ev.emit('fishPop', { x: e.x, y: e.y, next: next && { uid: next.uid, x: next.x, y: next.y }, seconds: ROW.form.pop });
  if (!e.dead) transmuteEnemy(s, e, killer, ROW.form.bounty);
  if (next && item.unit) startPop(s, item.unit, next, item.a - 1);
}

registerLater('pop', pop);
