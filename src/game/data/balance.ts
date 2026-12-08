/**
 * Every tunable constant of the battle simulation, with its unit. Rules: docs/명세_전투규칙.md.
 * Nothing here is computed with Math.pow: tables that grow geometrically are filled by repeated
 * multiplication so every platform produces the same numbers.
 */

import { SPECIAL_CELLS } from './cells';

// ── time ──
export const TICK = 1 / 60;
export const MAX_TICKS_PER_STEP = 10;
export const PREP_TIME = 3;
export const NORMAL_WAVE_TIME = 15;
export const TUTORIAL_WAVE_TIME = 12;
export const SPAWN_START = 0.6;
export const SPAWN_WINDOW = 9;
export const BOSS_APPEAR = 1.0;
export const ESCORT_WINDOW = 10;
export const ELITE_LIMITS: readonly number[] = [45, 50, 55];
export const BOSS_LIMITS: readonly number[] = [55, 60, 65];
export const CLEAR_DELAY = 1.2;
export const NEXT_WAVE_DELAY = 1.0;
export const ENRAGE_HP_FRACTION = 0.5;
export const ENRAGE_COOLDOWN_MULT = 0.7;
/**
 * An elite or boss cannot be melted: it takes at most `maxHealth / (BOSS_MIN_KILL x limit)` damage per
 * second (with a short burst allowance), so even the strongest board needs this fraction of the limit.
 */
export const BOSS_MIN_KILL = 0.45;
export const BOSS_CAP_BURST = 1.5;

// ── field limits ──
export const ENEMY_CAP = 60;
export const OVERFLOW_GRACE = 2.0;
export const REVIVE_GRACE = 4.0;
export const REVIVE_CAP_FRACTION = 0.4;
export const REVIVE_BOSS_HP_CUT = 0.35;
export const REVIVE_BOSS_TIME = 20;
export const DANGER_CAUTION = 2 / 3;
export const DANGER_ALARM = 5 / 6;

// ── economy ──
export const START_FISH = 100;
/**
 * Fish that flow in by themselves every second while a wave runs (v1.5), on top of the kills and the wave rewards, which stay the main
 * income. It does not run in the 3-second opening preparation. The treat cells (the vet's special cell) add to it.
 */
export const BASE_FISH_PER_SECOND = 0.5;
export const WAVE_FISH_BASE = 6;
export const WAVE_FISH_PER_WAVE = 1.5;
export const CALL_FISH_PER_SECOND = 1.5;
export const CALL_FISH_MAX = 15;
export const ACT_PURR = 2;
export const ACT_FISH_BASE = 20;
export const ACT_FISH_PER_ACT = 10;
export const BOSS_FISH = 60;
export const BOSS_PURR = 2;
export const ELITE_FISH = 25;
export const ELITE_PURR = 1;

// ── summoning ──
export const SUMMON_BASE = 12;
export const SUMMON_STEP = 6;
export const SUMMON_CAP = 80;
export const OFFER_EVERY = 6;
export const OFFER_OPTIONS = 3;
export const OFFER_REROLLS = 8;
/** Free toy rerolls per run. */
export const FREE_REROLLS = 1;
/** Cost to reach grade 1..5. */
export const SUMMON_GRADE_COSTS: readonly number[] = [60, 90, 130, 180, 240];
/** Rarity odds per summon grade: [common, rare, epic, legendary], percent. */
export const SUMMON_ODDS: readonly (readonly [number, number, number, number])[] = [
  [70, 25, 5, 0],
  [64, 28, 7.4, 0.6],
  [58, 31, 9.8, 1.2],
  [52, 34, 12.2, 1.8],
  [46, 37, 14.6, 2.4],
  [40, 40, 17, 3],
];
/** Soft pity: after this many summons without epic-or-better, epic odds start to climb. */
export const PITY_LIMIT = 12;
export const PITY_STEP = 0.03;
export const PITY_MAX = 0.35;
/** Luck score of a summon result by rarity index (common..legendary). */
export const LUCK_SCORE: readonly number[] = [0, 1, 3, 8];

/** Relic offer rarity weights [common, rare, epic, legendary] for the acts 1-2, 3-4 and 5+ (rules §13). */
export const RELIC_RARITY_WEIGHTS: readonly (readonly number[])[] = [
  [70, 30, 0, 0],
  [0, 60, 40, 0],
  [0, 0, 60, 40],
];

/**
 * The rarity of the pick before the first wave (`BattleInit.startPick`), same order: its cards are all of one rarity, drawn among the
 * rarities that have a start toy for every card.
 */
export const START_RARITY_WEIGHTS: readonly number[] = [0, 50, 30, 20];

// ── board ──
export const SELL_FISH: readonly number[] = [20, 40, 80, 160, 320];
export const SELL_PURR: readonly number[] = [0, 0, 1, 1, 3];
/**
 * Purr a molt costs by the rank of the cat that changes class (common, rare, epic, legendary; a guardian cannot molt). Higher ranks
 * cost more (v1.5; it was 1 for every rank).
 */
export const MOLT_COSTS: readonly number[] = [1, 1, 2, 3];
/** The cheapest molt (the first rank's), for the texts that give one number. */
export const MOLT_COST = MOLT_COSTS[0] as number;
export const MOLT_LIMIT = 6;
/** Purr an awakening costs (v1.5: 12 -> 10, so the guardian comes a few waves earlier). */
export const AWAKEN_COST = 10;
/** Synergy step a class needs before one of its legendaries may awaken (v1.4: step 1, two kinds; it was step 2). */
export const AWAKEN_MIN_TIER = 1;
export const MERGE_START_CHARGE = 0.5;
export const LEVEL_DAMAGE_STEP = 0.1;
export const CLASS_UPGRADE_COSTS: readonly number[] = [60, 100, 160, 240, 340];
export const CLASS_UPGRADE_BONUS = 0.15;
export const HAZARD_RECOVER = 0.3;
export const HAZARD_WARNING = 0.8;
/** A lightning strike (the cloud boss) covers a square of this many cells on each side. */
export const HAZARD_BLOCK_SIDE = 2;
/**
 * How many special cells the board has (a fifth of it), whatever the chapter's kind. The names of the first kind, the sunbeam, stay on
 * the constants and fields that count and place them (`SUN_*`, `sunbeams`).
 */
export const SUN_CELLS = 5;
/** The sunbeam's bonus: +20% attack speed. The other chapters' kinds have their own value in `SPECIAL_CELLS`. */
export const SUN_SPEED = SPECIAL_CELLS.sun.value;
/** The first special cells: a plus in the middle of the board (centre, and the four cells touching it). */
export const FIRST_SUN_CELLS: readonly number[] = [7, 11, 12, 13, 17];
/**
 * Different kinds of a class a synergy step asks for (steps 1, 2 and 3). Since v1.4 only ranks 2 to 5 count
 * (`SYNERGY_MIN_RANK`), so the third step needs all four of them: the guardian (rank 5) included.
 */
export const SYNERGY_TIER_AT: readonly number[] = [2, 3, 4];
/** Index of the lowest rank that counts toward a class's kinds: the first rank (the kitten) does not. */
export const SYNERGY_MIN_RANK = 1;

// ── laser pointer ──
/** Seconds the dot stays on (v1.4: 5 -> 6.5). While it is on, elites and bosses inside its area are targeted first. */
export const LASER_DURATION = 6.5;
export const LASER_COOLDOWN = 15;
export const LASER_RADIUS = 130;
export const LASER_VULNERABLE = 0.15;

// ── combat ──
export const VULNERABLE_CAP = 2.0;
/** The most one slow can be, before an enemy's own `slowResist` (data/enemies.ts) takes its share off what lands: ordinary enemies, then elites and bosses. */
export const SLOW_CAP = 0.5;
export const SLOW_CAP_BOSS = 0.25;
export const HASTE_CAP = 0.6;
/**
 * Seconds after a stun or a freeze ends in which the enemy cannot be stunned or frozen again (v1.4: 3 -> 4). The one
 * window for both: the storm cat's shock and the blizzard's freeze cannot chain an enemy into a permanent stop.
 */
export const CC_IMMUNE_AFTER = 4;
export const ELITE_CC_FACTOR = 0.5;
/**
 * Butler levels 1 to 5 (`stakeRules`, data/stakes.ts) make elites and bosses harder to control, one step per level, as fractions: the cap on
 * one slow (`SLOW_CAP_BOSS`) drops by the first and an elite's stun and freeze share (`ELITE_CC_FACTOR`) by the second, so 25% becomes
 * 23 / 21 / 19 / 17 / 15% and 50% becomes 46 / 42 / 38 / 34 / 30%. Level 0 keeps both as they are; bosses are immune to stun and freeze at every level.
 */
export const STAKE_SLOW_CAP_STEP = 0.02;
export const STAKE_ELITE_CC_STEP = 0.04;
/**
 * Black hole (v1.4, immunity 4 -> 2 s in v1.5.1): once a hole has caught an enemy, no hole drags it again until this many seconds after that
 * hole ended; elites and bosses are dragged by this fraction of the pull.
 */
export const PULL_IMMUNE_AFTER = 2;
export const PULL_ELITE_FACTOR = 0.35;
export const PULL_BOSS_FACTOR = 0.2;
/** Strongest dodge chance a cat can get from bell kittens (their chance grows with the bell's level). */
export const DODGE_CAP = 0.85;
export const DOT_TICK = 0.5;
export const PROJECTILE_RETARGET = 80;
export const MAX_ENEMY_SPEED = 210;
export const AURA_TICK = 0.1;

// ── chapters and modes ──
export const CHAPTER_COUNT = 5;
export const ACT_LENGTH = 4;
export const CHAPTER_ACTS = 6;
export const CHAPTER_WAVES = CHAPTER_ACTS * ACT_LENGTH;
export const TUTORIAL_WAVES = 8;
export const DAILY_WAVES = 16;
/**
 * Endless mode: past wave 24 the health of every enemy, and of each later elite and boss (8 waves apart: this to the 8th), grows by this factor per
 * wave. Changed 2026-10-12 from 1.14 to 1.07: wave 50 has 5.8 times the health of wave 24 (it was 30 times), wave 100 has 171 times (it was 21,000).
 */
export const ENDLESS_GROWTH = 1.07;
/**
 * Endless mode, 2026-11-10: the waves up to the last reward wave (80, the last of the meta layer's ENDLESS_TIERS; tests/endless.test.ts keeps the two
 * equal, this layer cannot import meta) stay as they were, and every wave after it grows by ENDLESS_LATE_GROWTH instead. Measured with the merge and the
 * synergy bot (480 runs): reaching wave 80 is 43% either way; of the runs that pass it the mean depth past 80 fell from 5.4 to 3.9 waves.
 */
export const ENDLESS_LATE_FROM = 80;
export const ENDLESS_LATE_GROWTH = 1.12;

/** Growth of the health step that arrives at `wave`. */
function growthInto(wave: number): number {
  return wave > ENDLESS_LATE_FROM ? ENDLESS_LATE_GROWTH : ENDLESS_GROWTH;
}
/**
 * Chapters 1..5. Tuned so the recommended unit level clears each chapter at the same rate: the unit
 * levels (+10% damage per level) carry most of the growth, the chapters add rules instead.
 * Rules v1.2 scaled every value by about 1.05: merges keep their class, so a planned ladder is stronger.
 * Rules v1.3 scaled them by 1.11 to 1.16: the warrior line reaches farther and hits wider, so a board is stronger.
 */
export const CHAPTER_HP_MULT: readonly number[] = [1.18, 1.3, 1.4, 1.62, 1.64];
/** Unit level each chapter is balanced for (chapter 5 is balanced for 5..6; 6 is used). */
export const RECOMMENDED_LEVEL: readonly number[] = [1, 2, 3, 4, 6];
export const TUTORIAL_HP_MULT = 0.7;
export const DAILY_UNIT_LEVEL = 5;

// ── wave composition ──
/** A normal wave holds this many cucumbers' worth of health. */
export const WAVE_BUDGET = 24;
export const ESCORT_BUDGET_ELITE = 8;
export const ESCORT_BUDGET_BOSS = 10;

/**
 * Base health of one cucumber, wave 1..24 (index 0 unused). The table, not a formula, so each wave can
 * be fitted to the reference bot's measured firepower.
 */
export const HP_INDEX: readonly number[] = [
  0,
  59.0, 69.0, 80.8, 94.5, 111, 129,
  151, 177, 207, 242, 284, 332,
  388, 454, 531, 622, 728, 851,
  996, 1165, 1363, 1595, 1866, 2183,
];

/**
 * Elite health at waves 4, 12, 20 (index 0..2) and boss health at 8, 16, 24. The bosses carry armour and ward now, so
 * v1.4 took 10% off their health (1590 / 4064 / 14405 x 0.9); the elites did not change.
 */
export const ELITE_HP: readonly number[] = [1055, 3848, 10080];
export const BOSS_HP: readonly number[] = [1431, 3658, 12965];

/** Cucumber health at `wave`; past wave 24 it keeps growing by ENDLESS_GROWTH per wave. */
export function hpIndex(wave: number): number {
  if (wave <= HP_INDEX.length - 1) return HP_INDEX[wave < 1 ? 1 : wave] as number;
  let v = HP_INDEX[HP_INDEX.length - 1] as number;
  for (let w = HP_INDEX.length; w <= wave; w++) v *= growthInto(w);
  return v;
}

/** Health of the n-th (0-based) elite or boss of a run; later ones are 8 waves apart and grow with the wave health. */
export function specialHp(kind: 'elite' | 'boss', ordinal: number): number {
  const table = kind === 'elite' ? ELITE_HP : BOSS_HP;
  if (ordinal < table.length) return table[ordinal] as number;
  let v = table[table.length - 1] as number;
  // The n-th elite stands on wave 4 + 8n, the n-th boss on 8 + 8n: each step of eight waves is priced by the waves it crosses.
  const base = kind === 'elite' ? 4 : 8;
  for (let i = table.length - 1; i < ordinal; i++) for (let k = 1; k <= 8; k++) v *= growthInto(base + 8 * i + k);
  return v;
}

/** Time limit of the n-th (0-based) elite or boss; endless waves stay at the last value. */
export function specialLimit(kind: 'elite' | 'boss', ordinal: number): number {
  const table = kind === 'elite' ? ELITE_LIMITS : BOSS_LIMITS;
  return table[Math.min(ordinal, table.length - 1)] as number;
}
