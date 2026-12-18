/** Enemies: spawning, walking, statuses, damage, death and the auras of clocks and pills. */
import type { DamageType, EnemyId, StatusKind } from '../api';
import { pathPoint, type PathPoint } from '../geometry';
import {
  AURA_TICK, BOSS_CAP_BURST, BOSS_FISH, BOSS_PURR, CC_IMMUNE_AFTER, DOT_TICK, ELITE_FISH, ELITE_PURR, ENRAGE_HP_FRACTION,
  HASTE_CAP, LASER_VULNERABLE, PULL_BOSS_FACTOR, PULL_ELITE_FACTOR, PULL_IMMUNE_AFTER, SLOW_CAP, TICK, VULNERABLE_CAP,
} from '../data/balance';
import { BOSS_SPECS, enemySpec } from '../data/enemies';
import { SP_ROWS } from '../data/spSkills';
import { addPurr, chefHarvest, earnFish } from './economy';
import { noteQuestKill } from './quests';
import { pulseEnemy } from './hazards';
import type { Sim } from './sim';
import { queueShatter } from './specials';
import {
  ST_BLEED, ST_BREAK, ST_BURN, ST_DOT, ST_FISH, ST_FREEZE, ST_HASTE, ST_MAGIC, ST_POISON, ST_SLOW, ST_STUN, ST_VULN,
  type SimEnemy, type SimUnit, type SimZone,
} from './types';

const point: PathPoint = { x: 0, y: 0, angle: 0 };
/** Index of the mage class (the mages' third synergy step bursts the fallen). */
const MAGE = 2;
const AURA_EVERY = Math.round(AURA_TICK / TICK);

export function spawnEnemy(s: Sim, id: EnemyId, travelled: number, baseHp: number, target: boolean, hpOverride = 0): SimEnemy {
  const spec = enemySpec(id);
  const hp = hpOverride > 0 ? hpOverride : baseHp * spec.hpMult;
  const shield = spec.shield ? hp * spec.shield : 0;
  const e: SimEnemy = {
    uid: ++s.uidEnemy, id, travelled, x: 0, y: 0, angle: 0, hp, maxHp: hp, shield, maxShield: shield, slow: 0,
    stunned: false, frozen: false, burning: false, poisoned: false, bleeding: false, armorBroken: false,
    vulnerable: false, hasted: false, focused: false, enraged: false, fish: false, age: 0,
    spec, index: s.enemies.length, baseHp, speed: spec.speed, target, dead: false, mark: 0,
    isBoss: spec.traits.includes('boss'), isElite: spec.traits.includes('elite'),
    mask: 0, slowUntil: 0, stunUntil: 0, freezeUntil: 0, ccImmuneUntil: 0, slowImmuneUntil: 0, pullUid: 0, pullImmuneUntil: 0,
    shoveLeft: 0, shoveStep: 0, shoveImmuneUntil: 0, bountyTaken: 0, fishUntil: 0, fishLockUntil: 0,
    burnDps: 0, burnUntil: 0, burnSrc: null, poisonDps: 0, poisonUntil: 0, poisonSrc: null,
    bleedDps: 0, bleedUntil: 0, bleedSrc: null, breakAmount: 0, breakUntil: 0, vulnAmount: 0, vulnUntil: 0,
    hasteAmount: 0, hasteUntil: 0, dotAt: 0,
    pulseAt: spec.hazardPulse ? s.time + spec.hazardPulse.every : spec.weakenPulse ? s.time + spec.weakenPulse.every : 0,
    healAcc: 0, capTokens: 0, capRate: 0,
  };
  pathPoint(travelled, point);
  e.x = point.x;
  e.y = point.y;
  e.angle = point.angle;
  s.enemies.push(e);
  if (spec.aura) s.auraCount++;
  s.wakeUnits();
  if (s.ev.has('enemySpawn')) s.ev.emit('enemySpawn', { enemy: e });
  return e;
}

/** Takes an enemy off the field (no rewards, no events). */
export function removeEnemy(s: Sim, e: SimEnemy): void {
  const list = s.enemies;
  const last = list.pop() as SimEnemy;
  if (last !== e) {
    list[e.index] = last;
    last.index = e.index;
  }
  if (e.spec.aura) s.auraCount--;
  e.dead = true;
}

// ───────────────────────────── statuses ─────────────────────────────

function announce(s: Sim, e: SimEnemy, kind: StatusKind, duration: number): void {
  if (s.ev.has('status')) s.ev.emit('status', { enemy: e, kind, duration });
}

function isMagicStatus(kind: StatusKind): boolean {
  return kind === 'slow' || kind === 'burn' || kind === 'poison' || kind === 'freeze' || kind === 'vulnerable';
}

/**
 * Applies a status following the stacking rules of §9. `amount` is the slow / break / vulnerable
 * fraction, or damage per second for burn, poison and bleed.
 */
export function applyStatus(s: Sim, e: SimEnemy, kind: StatusKind, amount: number, duration: number, src: SimUnit | null): void {
  if (e.dead || duration <= 0) return;
  const now = s.time;
  const length = src && isMagicStatus(kind) ? duration * src.statusMult : duration;
  switch (kind) {
    case 'slow': {
      if (e.slowImmuneUntil > now || s.vaccinateUntil > now) return;
      // Elites and bosses use the run's cap (SLOW_CAP_BOSS at butler level 0, lower above it: `rules.specialSlowCap`).
      const cap = e.isBoss || e.isElite ? s.rules.specialSlowCap : SLOW_CAP;
      // The toy's boost and the cap come first; the enemy's own resistance then takes its share off what is left (the duration is not cut).
      const a = Math.min(amount * (1 + (s.fx.slowBoost ?? 0)), cap) * (1 - e.spec.slowResist);
      if (a <= 0) return;
      const fresh = (e.mask & ST_SLOW) === 0;
      if (fresh || a > e.slow) e.slow = a;
      e.slowUntil = Math.max(e.slowUntil, now + length);
      e.mask |= ST_SLOW;
      if (fresh) announce(s, e, kind, length);
      return;
    }
    case 'stun':
    case 'freeze': {
      if (e.isBoss || now < e.ccImmuneUntil) return;
      // Bosses never get here (immune above); an elite feels the run's share (ELITE_CC_FACTOR at butler level 0, lower above it).
      const d = e.isElite ? length * s.rules.eliteCcFactor : length;
      if (kind === 'stun') {
        if ((e.mask & ST_STUN) === 0) {
          e.stunned = true;
          announce(s, e, kind, d);
        }
        e.stunUntil = Math.max(e.stunUntil, now + d);
        e.mask |= ST_STUN;
      } else {
        if ((e.mask & ST_FREEZE) === 0) {
          e.frozen = true;
          announce(s, e, kind, d);
        }
        e.freezeUntil = Math.max(e.freezeUntil, now + d);
        e.mask |= ST_FREEZE;
      }
      return;
    }
    case 'burn':
    case 'poison':
    case 'bleed': {
      const bit = kind === 'burn' ? ST_BURN : kind === 'poison' ? ST_POISON : ST_BLEED;
      if ((e.mask & ST_DOT) === 0) e.dotAt = now + DOT_TICK;
      const fresh = (e.mask & bit) === 0;
      if (kind === 'burn') {
        if (fresh || amount > e.burnDps) e.burnDps = amount;
        e.burnUntil = now + length;
        e.burnSrc = src;
        e.burning = true;
      } else if (kind === 'poison') {
        if (fresh || amount > e.poisonDps) e.poisonDps = amount;
        e.poisonUntil = now + length;
        e.poisonSrc = src;
        e.poisoned = true;
      } else {
        if (fresh || amount > e.bleedDps) e.bleedDps = amount;
        e.bleedUntil = now + length;
        e.bleedSrc = src;
        e.bleeding = true;
      }
      e.mask |= bit;
      if (fresh) announce(s, e, kind, length);
      return;
    }
    case 'armor_break': {
      const fresh = (e.mask & ST_BREAK) === 0;
      if (fresh || amount > e.breakAmount) e.breakAmount = amount;
      e.breakUntil = Math.max(e.breakUntil, now + length);
      e.armorBroken = true;
      e.mask |= ST_BREAK;
      if (fresh) announce(s, e, kind, length);
      return;
    }
    case 'vulnerable': {
      const fresh = (e.mask & ST_VULN) === 0;
      if (fresh || amount > e.vulnAmount) e.vulnAmount = amount;
      e.vulnUntil = Math.max(e.vulnUntil, now + length);
      e.vulnerable = true;
      e.mask |= ST_VULN;
      if (fresh) announce(s, e, kind, length);
      return;
    }
  }
}

/**
 * The alchemist's big flask (Turn Into Fish!, docs/design_skills_v2.md 3.11 and 4.4.1): turns an elite or a boss into a fish for `seconds`,
 * during which it walks at `SP_ROWS.fish.fishSpeed` of its speed (`updateEnemies`), and locks it against the flask for `lock` more seconds after.
 *
 * It is NOT a slow, and so it does not go through `applyStatus`: the cap on the slow of elites and bosses (`rules.specialSlowCap`, lower at
 * every butler level), the enemy's resistance, the pills' and the vaccine's immunity, the mages' longer statuses and the toys' stronger slows
 * do not touch it, and neither does the stun / freeze immunity window. The fish keeps everything else: health, armour, damage allowance,
 * abilities, rage. Returns false (and does nothing) for an enemy that is not an elite or a boss, is dead, or is still a fish or locked.
 */
export function transmuteSpecial(s: Sim, e: SimEnemy, seconds: number, lock: number): boolean {
  const now = s.time;
  if (e.dead || (!e.isBoss && !e.isElite) || now < e.fishLockUntil || !(seconds > 0)) return false;
  e.fishUntil = now + seconds;
  e.fishLockUntil = e.fishUntil + (lock > 0 ? lock : 0);
  e.fish = true;
  e.mask |= ST_FISH;
  announce(s, e, 'fish', seconds);
  return true;
}

/**
 * A popcorn flask's fish (Popcorn Flasks, the alchemist's form): a PLAIN enemy that walks at `fishSpeed` and is taken off the field by the
 * skill's own delayed pop `seconds` from now. `fishUntil` is held `FISH_SLACK` past the pop so that `statusStep` never turns it back (and
 * says `fishEnd`) in the tick the pop is due, whichever of the two runs first. Returns false for an enemy that is dead, a wave's target,
 * an elite, a boss, or already a fish.
 */
export function fishPlain(s: Sim, e: SimEnemy, seconds: number): boolean {
  if (e.dead || e.target || e.isBoss || e.isElite || e.fish) return false;
  e.fishUntil = s.time + seconds + FISH_SLACK;
  e.fish = true;
  e.mask |= ST_FISH;
  announce(s, e, 'fish', seconds);
  return true;
}

/** How long a plain fish's status outlives its pop (seconds): only a guard, the pop always comes first. */
const FISH_SLACK = 0.25;

function applyHaste(e: SimEnemy, amount: number, until: number): void {
  if ((e.mask & ST_HASTE) === 0 || amount > e.hasteAmount) e.hasteAmount = amount;
  if (until > e.hasteUntil) e.hasteUntil = until;
  e.hasted = true;
  e.mask |= ST_HASTE;
}

export function hasteEnemy(s: Sim, e: SimEnemy, amount: number, duration: number): void {
  applyHaste(e, amount, s.time + duration);
}

/** Expires finished statuses and ticks damage over time. Returns false when the enemy died. */
function statusStep(s: Sim, e: SimEnemy, now: number): boolean {
  let m = e.mask;
  if ((m & ST_SLOW) && now >= e.slowUntil) {
    e.slow = 0;
    m &= ~ST_SLOW;
  }
  if ((m & ST_STUN) && now >= e.stunUntil) {
    e.stunned = false;
    e.ccImmuneUntil = now + CC_IMMUNE_AFTER;
    m &= ~ST_STUN;
  }
  if ((m & ST_FREEZE) && now >= e.freezeUntil) {
    e.frozen = false;
    e.ccImmuneUntil = now + CC_IMMUNE_AFTER;
    m &= ~ST_FREEZE;
  }
  if ((m & ST_BREAK) && now >= e.breakUntil) {
    e.armorBroken = false;
    m &= ~ST_BREAK;
  }
  if ((m & ST_VULN) && now >= e.vulnUntil) {
    e.vulnerable = false;
    m &= ~ST_VULN;
  }
  if ((m & ST_HASTE) && now >= e.hasteUntil) {
    e.hasted = false;
    m &= ~ST_HASTE;
  }
  if ((m & ST_FISH) && now >= e.fishUntil) {
    e.fish = false;
    m &= ~ST_FISH;
    if (s.ev.has('fishEnd')) s.ev.emit('fishEnd', { enemy: e, lock: Math.max(0, e.fishLockUntil - now) });
  }
  if (m & ST_DOT) {
    if (now >= e.dotAt) {
      e.dotAt += DOT_TICK;
      e.mask = m;
      if ((m & ST_BURN) && damageEnemy(s, e, e.burnDps * DOT_TICK, 'magic', e.burnSrc, false, 'burn')) return false;
      if ((m & ST_POISON) && damageEnemy(s, e, e.poisonDps * DOT_TICK, 'magic', e.poisonSrc, false, 'poison')) return false;
      if ((m & ST_BLEED) && damageEnemy(s, e, e.bleedDps * DOT_TICK, 'physical', e.bleedSrc, false, 'bleed')) return false;
    }
    if ((m & ST_BURN) && now >= e.burnUntil) {
      e.burning = false;
      m &= ~ST_BURN;
    }
    if ((m & ST_POISON) && now >= e.poisonUntil) {
      e.poisoned = false;
      m &= ~ST_POISON;
    }
    if ((m & ST_BLEED) && now >= e.bleedUntil) {
      e.bleeding = false;
      m &= ~ST_BLEED;
    }
  }
  e.mask = m;
  return true;
}

// ───────────────────────────── damage and death ─────────────────────────────

/**
 * One instance of damage. `raw` already includes the crit multiplier. Returns true when the enemy
 * died. Rules §9: defence, vulnerability cap, shield first, then health.
 *
 * `ignoreDefence` (the tiger's stomp) skips the armour or ward altogether; the vulnerability product and the elite / boss damage allowance
 * still apply. `dealDamage` below is the part after the allowance.
 */
export function damageEnemy(
  s: Sim, e: SimEnemy, raw: number, type: DamageType, src: SimUnit | null, crit: boolean, dot: StatusKind | null,
  ignoreDefence = false,
): boolean {
  if (e.dead) return false;
  // Armour (against physical damage) and ward (against magic) are cut the same way: by the toy, by an armour break on the enemy and by
  // the armour ignore of the cat that hits (v1.5: they used to work on armour only).
  let defence = 0;
  if (!ignoreDefence) {
    defence = (type === 'physical' ? e.spec.armor : e.spec.ward) * (1 - (s.fx.defenceCut ?? 0));
    if (e.armorBroken) defence *= 1 - e.breakAmount;
    if (src) defence *= 1 - src.armorIgnore;
  }
  let amount = raw * (1 - defence);
  let mult = 1 + (e.vulnerable ? e.vulnAmount : 0);
  if (e.focused) mult *= 1 + LASER_VULNERABLE;
  if (e.slow > 0 && s.fx.slowedDamage) mult *= 1 + s.fx.slowedDamage;
  if (mult > VULNERABLE_CAP) mult = VULNERABLE_CAP;
  amount *= mult;
  if (e.spec.ability === 'inhale' && s.inhaleUntil > s.time) amount *= s.inhaleTaken;
  if (e.target) {
    // The elite's damage allowance: whatever exceeds it is ignored.
    if (amount > e.capTokens) amount = e.capTokens;
    e.capTokens -= amount;
  }
  return dealDamage(s, e, amount, type, src, crit, dot, true);
}

/**
 * The part of `damageEnemy` after the elite / boss allowance: `amount` (already worked out) goes to the shield first and then the health,
 * the `hit` event follows (unless `announce` is false), then death and rage are checked. Ordinary damage reaches it through `damageEnemy`;
 * the one caller allowed to skip the allowance is the gunner's bite (`announce` false: it has an event of its own, and a `hit` would
 * feed the boss bar's kill-time estimate). Returns true when the enemy died.
 */
export function dealDamage(
  s: Sim, e: SimEnemy, amount: number, type: DamageType, src: SimUnit | null, crit: boolean, dot: StatusKind | null, announce: boolean,
): boolean {
  if (e.dead) return false;
  let absorbed = 0;
  if (e.shield > 0) {
    absorbed = Math.min(e.shield, amount);
    e.shield -= absorbed;
  }
  const toHealth = amount - absorbed;
  const before = e.hp;
  e.hp -= toHealth;
  const dealt = absorbed + Math.min(toHealth, before);
  const killed = e.hp <= 0;
  if (src) {
    src.damageDealt += dealt;
    s.damageByUnit[src.unitIndex] = (s.damageByUnit[src.unitIndex] as number) + dealt;
  }
  if (announce && s.ev.has('hit')) {
    s.ev.emit('hit', { enemy: e, amount, crit, type, unitId: dot ? null : src ? src.id : null, dot, absorbed, killed });
  }
  if (absorbed > 0 && e.shield <= 1e-9) {
    e.shield = 0;
    if (s.ev.has('shieldBreak')) s.ev.emit('shieldBreak', { enemy: e });
  }
  if (killed) {
    killEnemy(s, e, src && !src.removed ? src : null, crit);
    return true;
  }
  if (e.target && !e.enraged && !e.spec.calm && e.hp <= e.maxHp * ENRAGE_HP_FRACTION) {
    e.enraged = true;
    if (s.ev.has('enrage')) s.ev.emit('enrage', { enemy: e });
  }
  return false;
}

/** `crit`: the blow that killed was a critical hit (a class quest counts those, sim/quests.ts). */
export function killEnemy(s: Sim, e: SimEnemy, killer: SimUnit | null, crit = false): void {
  if (e.dead) return;
  e.hp = 0;
  removeEnemy(s, e);
  s.kills++;
  if (killer) killer.kills++;
  let fish = 0;
  let purr = 0;
  let bounty = e.spec.bounty;
  if (e.target) {
    const boss = s.waveKind === 'boss';
    bounty = boss ? BOSS_FISH : ELITE_FISH;
    purr = (boss ? BOSS_PURR : ELITE_PURR) + (s.fx.bossPurr ?? 0);
  }
  fish = earnFish(s, bounty * (1 + s.killFishBonus), 'kill', e.x, e.y);
  if (purr > 0) addPurr(s, purr, 'boss', e.x, e.y);
  if (s.ev.has('enemyDie')) s.ev.emit('enemyDie', { enemy: e, x: e.x, y: e.y, fish, purr, killer });
  if (killer && s.fx.classQuest) noteQuestKill(s, killer, e, crit);

  const split = e.spec.split;
  if (split) {
    for (let i = 0; i < split.count; i++) {
      const offset = (i - (split.count - 1) / 2) * 14;
      spawnEnemy(s, split.into, Math.max(0, e.travelled + offset), e.baseHp, false);
    }
  }
  const burst = e.spec.deathBurst;
  if (burst) {
    const r2 = burst.radius * burst.radius;
    for (const o of s.enemies) {
      const dx = o.x - e.x;
      const dy = o.y - e.y;
      if (dx * dx + dy * dy <= r2) hasteEnemy(s, o, burst.haste, burst.duration);
    }
  }
  chefHarvest(s, e.x, e.y);
  if (s.special[MAGE] === 1 && !s.shattering && !e.isElite && !e.isBoss && (e.mask & ST_MAGIC) !== 0) queueShatter(s, e);
  if (e.target) s.onTargetKilled(e);
}

/**
 * The alchemist's small flask (Turn Into Fish!, docs/design_skills_v2.md 3.11): the enemy is taken off the field by a path of its own and is
 * NOT killed in the passive's sense. It leaves no children (a balloon does not split), sets off nothing (no death burst, no chef's harvest,
 * no mage shatter) and no `hit` precedes its `enemyDie` (which says `transmuted`). It still counts as a kill (`Sim.kills`, the killer's
 * `kills`) and pays its fish `bountyMult` times through `earnFish` (so the daily "rich" rule and a kill-fish bonus apply as for any kill),
 * reason 'kill', from where it stood. Only an ordinary enemy may be given: an elite or a boss is turned by `transmuteSpecial`, never removed,
 * and a wave's target must die by damage (`onTargetKilled`). Returns false when it did nothing.
 */
export function transmuteEnemy(s: Sim, e: SimEnemy, killer: SimUnit | null, bountyMult: number): boolean {
  if (e.dead || e.target || e.isBoss || e.isElite) return false;
  e.hp = 0;
  removeEnemy(s, e);
  s.kills++;
  if (killer) killer.kills++;
  const fish = earnFish(s, e.spec.bounty * (1 + s.killFishBonus) * bountyMult, 'kill', e.x, e.y);
  if (s.ev.has('enemyDie')) s.ev.emit('enemyDie', { enemy: e, x: e.x, y: e.y, fish, purr: 0, killer, transmuted: true });
  return true;
}

// ───────────────────────────── per-tick update ─────────────────────────────

function applyAuras(s: Sim, now: number): void {
  const list = s.enemies;
  const until = now + AURA_TICK * 2.5;
  for (let i = 0; i < list.length; i++) {
    const a = list[i] as SimEnemy;
    const aura = a.spec.aura;
    if (!aura) continue;
    const r2 = aura.radius * aura.radius;
    for (let j = 0; j < list.length; j++) {
      if (j === i) continue;
      const b = list[j] as SimEnemy;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (dx * dx + dy * dy > r2) continue;
      if (aura.kind === 'haste') {
        applyHaste(b, aura.value, until);
      } else {
        b.slowImmuneUntil = until;
        if (b.mask & ST_SLOW) {
          b.slow = 0;
          b.mask &= ~ST_SLOW;
        }
        if (b.hp < b.maxHp) {
          const heal = b.maxHp * aura.value * AURA_TICK;
          b.hp = Math.min(b.maxHp, b.hp + heal);
          b.healAcc += heal;
          if (b.healAcc >= b.maxHp * 0.02 && s.ev.has('heal')) {
            s.ev.emit('heal', { enemy: b, amount: b.healAcc });
            b.healAcc = 0;
          }
        }
      }
    }
  }
}

/** One tick of a shove's slide: back along the road, never below the start. A sliding enemy is carried, not walking: it does not advance meanwhile. */
function slideBack(e: SimEnemy): void {
  let step = e.shoveStep < e.shoveLeft ? e.shoveStep : e.shoveLeft;
  if (step > e.travelled) step = e.travelled;
  e.shoveLeft -= step;
  if (step <= 0 || e.shoveLeft < 1e-9) e.shoveLeft = 0;
  if (step <= 0) return;
  e.travelled -= step;
  pathPoint(e.travelled, point);
  e.x = point.x;
  e.y = point.y;
  e.angle = point.angle;
}

/** Walks every enemy one tick, expires statuses, ticks damage over time and runs periodic enemy abilities. */
export function updateEnemies(s: Sim): void {
  const now = s.time;
  const list = s.enemies;
  if (s.auraCount > 0 && s.tickCount % AURA_EVERY === 0) applyAuras(s, now);
  const whirl = s.whirlUntil > now ? s.whirlSpeed : 0;
  let slid = false;
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i] as SimEnemy;
    if (e.mask !== 0 && !statusStep(s, e, now)) continue;
    if (e.pulseAt !== 0 && now >= e.pulseAt) pulseEnemy(s, e);
    if (e.capRate > 0) {
      const burst = e.capRate * BOSS_CAP_BURST;
      e.capTokens = e.capTokens + e.capRate * TICK > burst ? burst : e.capTokens + e.capRate * TICK;
    }
    e.age += TICK;
    if (e.shoveLeft > 0) {
      slideBack(e);
      slid = true;
      continue;
    }
    if (e.stunned || e.frozen) continue;
    let haste = e.hasted ? e.hasteAmount : 0;
    if (whirl > haste) haste = whirl;
    if (e.spec.ability === 'enrage') {
      const bonus = BOSS_SPECS.enrage.maxBonus * (1 - e.hp / e.maxHp);
      if (bonus > haste) haste = bonus;
    }
    if (haste > HASTE_CAP) haste = HASTE_CAP;
    // The alchemist's fish walks at a share of its speed, on top of every other factor (a slow, a haste, the rage). Multiplying
    // by exactly 1 changes no number, so a battle with no fish plays as before.
    e.travelled += e.speed * (1 - e.slow) * (1 + haste) * (e.fish ? SP_ROWS.fish.fishSpeed : 1) * TICK;
    pathPoint(e.travelled, point);
    e.x = point.x;
    e.y = point.y;
    e.angle = point.angle;
  }
  // A cat that found nothing in range sleeps until the nearest enemy could be there at the fastest walking speed (`pickTarget`). A slide
  // is faster than that (160 px in 21 ticks, 457 px/s), so while one goes on the cats look again every tick. Only a shove makes enemies slide:
  // with the skills off this line never runs.
  if (slid) s.wakeUnits();
}

/**
 * Drags an enemy back along the path (black hole), never below the start, and returns how far it moved. The hole that caught an
 * enemy keeps dragging it until it ends; no other hole drags it until `PULL_IMMUNE_AFTER` seconds after that. Elites and bosses
 * move by a fraction of the pull.
 */
export function pullEnemy(s: Sim, e: SimEnemy, distance: number, zone: SimZone): number {
  if (e.pullUid !== zone.uid) {
    if (s.time < e.pullImmuneUntil) return 0;
    e.pullUid = zone.uid;
    e.pullImmuneUntil = s.time + zone.timeLeft + PULL_IMMUNE_AFTER;
  }
  const want = distance * (e.isBoss ? PULL_BOSS_FACTOR : e.isElite ? PULL_ELITE_FACTOR : 1);
  const moved = want < e.travelled ? want : e.travelled;
  if (moved <= 0) return 0;
  e.travelled -= moved;
  pathPoint(e.travelled, point);
  e.x = point.x;
  e.y = point.y;
  e.angle = point.angle;
  return moved;
}

/**
 * Starts a slide back along the road (the viking's shove), next to the black hole's pull: `distance` px (already scaled for elites and
 * bosses by the caller) taken over `slide` seconds, never below the start of the road, and returns how far it will slide. 0 when the enemy is
 * still inside its own window (`shoveImmuneUntil`, `window` seconds from the push; the black hole's window is a separate field) or is at the
 * start. The slide itself is `slideBack` in `updateEnemies`: a sliding enemy does not walk, it is carried.
 */
export function shoveEnemy(s: Sim, e: SimEnemy, distance: number, slide: number, window: number): number {
  if (e.dead || s.time < e.shoveImmuneUntil) return 0;
  const moved = distance < e.travelled ? distance : e.travelled;
  if (!(moved > 0)) return 0;
  e.shoveImmuneUntil = s.time + window;
  e.shoveLeft = moved;
  e.shoveStep = moved / Math.max(1, Math.round(slide / TICK));
  return moved;
}
