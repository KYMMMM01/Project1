/** Wave and act flow, relic offers, danger and overflow, victory, defeat and revive (rules §2, §3, §13). */
import { CLASS_IDS, type ClassId, type EnemyId, type Fail, type PendingChoice, type RelicId, type RunStats, type UnitId } from '../api';
import type { Rng } from '@/core/rng';
import { CELL_COUNT } from '../geometry';
import {
  ACT_FISH_BASE, ACT_FISH_PER_ACT, ACT_LENGTH, BOSS_APPEAR, BOSS_CAP_BURST, BOSS_MIN_KILL, CALL_FISH_MAX, CALL_FISH_PER_SECOND, CLEAR_DELAY, DANGER_ALARM,
  DANGER_CAUTION, ESCORT_WINDOW, NEXT_WAVE_DELAY, REVIVE_BOSS_HP_CUT, REVIVE_BOSS_TIME, REVIVE_CAP_FRACTION, REVIVE_GRACE,
  RELIC_RARITY_WEIGHTS, SPAWN_START, SPAWN_WINDOW, SUN_CELLS, TICK, WAVE_FISH_BASE, WAVE_FISH_PER_WAVE, FIRST_SUN_CELLS,
  START_RARITY_WEIGHTS, specialHp, specialLimit,
} from '../data/balance';
import { COUNTER_RELICS, RELIC_FX_KEYS, RETIRE_ACTS, isClassQuest, isRetirement, isStartOnly, relicSpec, START_TOYS } from '../data/relics';
import { questOf } from './quests';
import { RARITIES, RELIC_RARITY } from '../data/roster';
import { SP_ROWS } from '../data/spSkills';
import { GOLD_DUNGEON_BOSS_HP, GOLD_DUNGEON_BOSS_LIMIT } from '../data/goldDungeon';
import { actFeatures, actOf, waveEntries } from '../data/waves';
import { openSummonOffer, placeRandomCommon, refresh, retireClasses } from './board';
import { startBoss } from './boss';
import { refreshLaser } from './combat';
import { addFish, addPurr, earnFish } from './economy';
import { removeEnemy, spawnEnemy } from './enemies';
import { luckShare } from './odds';
import { captureSnapshot } from './snapshot';
import { capsuleRng, capsuleToyOk, dropCapsules } from './sp/capsule';
import { endAllClones } from './sp/clones';
import { TUTORIAL_ELITE_EXTRA_TIME, TUTORIAL_PICK_WAVE, tutorialWaveStart } from './tutorial';
import type { Sim } from './sim';
import type { SimEnemy } from './types';

// ───────────────────────────── sunbeams ─────────────────────────────

export function markSun(s: Sim, cells: readonly number[]): void {
  s.sunbeams.length = 0;
  s.sunCell.fill(0);
  for (const c of cells) {
    s.sunbeams.push(c);
    s.sunCell[c] = 1;
  }
}

/** Lights `cells` and announces them (the tutorial's sunbeams arrive this way). */
export function revealSun(s: Sim, cells: readonly number[]): void {
  markSun(s, cells);
  announceSun(s);
}

function announceSun(s: Sim): void {
  refresh(s);
  if (s.ev.has('sunbeams')) s.ev.emit('sunbeams', { cells: s.sunbeams.slice() });
}

/** Draws `count` different cells from the sun stream, skipping `taken`. */
function drawCells(s: Sim, count: number, taken: readonly number[]): number[] {
  const pool: number[] = [];
  for (let c = 0; c < CELL_COUNT; c++) if (!taken.includes(c)) pool.push(c);
  const out: number[] = [];
  for (let k = 0; k < count && k < pool.length; k++) {
    const j = k + Math.floor(s.rng.sun.next() * (pool.length - k));
    const tmp = pool[k] as number;
    pool[k] = pool[j] as number;
    pool[j] = tmp;
    out.push(pool[k] as number);
  }
  return out;
}

function sunCountOf(s: Sim): number {
  return SUN_CELLS + (s.fx.sunCells ?? 0) + s.modSunExtra;
}

export function initSun(s: Sim): void {
  const extra = sunCountOf(s) - FIRST_SUN_CELLS.length;
  markSun(s, [...FIRST_SUN_CELLS, ...(extra > 0 ? drawCells(s, extra, FIRST_SUN_CELLS) : [])]);
}

function rerollSun(s: Sim): void {
  markSun(s, drawCells(s, sunCountOf(s), []));
  announceSun(s);
}

// ───────────────────────────── relics ─────────────────────────────

export function rebuildFx(s: Sim): void {
  for (const k of RELIC_FX_KEYS) s.fx[k] = 0;
  for (const id of s.relics) {
    const fx = relicSpec(id).fx;
    for (const k of RELIC_FX_KEYS) {
      const v = fx[k];
      if (v !== undefined) s.fx[k] = (s.fx[k] ?? 0) + v;
    }
  }
}

/** `cls` is the class the purebred ribbon is tied to (a ribbon given without one changes nothing). */
export function gainRelic(s: Sim, id: RelicId, cls?: ClassId): void {
  const before = sunCountOf(s);
  s.relics.push(id);
  rebuildFx(s);
  const fx = relicSpec(id).fx;
  if (fx.ribbon && cls !== undefined) s.ribbonCls = CLASS_IDS.indexOf(cls);
  // Retirement: the picks still to come are given up (`offerPool` is empty from now on) and every class rises at once.
  if (fx.retire) retireClasses(s, fx.retireLevels ?? 0);
  if (fx.instantFish) addFish(s, fx.instantFish, 'relic');
  if (fx.starEvery) s.starAt = s.time + fx.starEvery;
  if (fx.laserDuration || fx.laserCooldownCut) refreshLaser(s);
  // A toy that adds to the limit of an elite or a boss, gained while one is being fought (the lucky cat's toy capsule), counts for that fight too.
  if (fx.bossTime && s.stage === 'run' && s.waveKind !== 'normal') s.waveDuration += fx.bossTime;
  if (fx.sunCells) {
    const added = sunCountOf(s) - before;
    const next = [...s.sunbeams, ...drawCells(s, added, s.sunbeams)];
    markSun(s, next);
    announceSun(s);
  } else {
    refresh(s);
  }
  if (s.ev.has('relicGain')) s.ev.emit('relicGain', { relic: id });
}

function rarityRowIndex(act: number): number {
  return act <= 2 ? 0 : act <= 4 ? 1 : 2;
}

function rarityRow(act: number): readonly number[] {
  return RELIC_RARITY_WEIGHTS[rarityRowIndex(act)] as readonly number[];
}

/**
 * The row the lucky cat's toy capsule draws its rarity from: the shop's row of the stage being played (`rowKnob` 'act'; 'actMinusOne' = the row
 * of the shop already passed), never lower than `floorRow` (1 = the row of stages 3 and 4: no common toys that way, and the first stages'
 * shop row [70, 30, 0, 0] is never used).
 */
function capsuleRarityRow(act: number): readonly number[] {
  const pick = SP_ROWS.capsule.toyPick;
  const index = Math.max(rarityRowIndex(pick.rowKnob === 'act' ? act : act - 1), pick.floorRow);
  return RELIC_RARITY_WEIGHTS[index] as readonly number[];
}

export type OfferSource = 'stage' | 'capsule' | 'start';
type RelicPending = Extract<PendingChoice, { kind: 'relic' }>;

/**
 * The toys an offer of this kind can hold: unlocked, not held, and for a capsule or the start pick only the kinds those allow. The toys of
 * the start pick (the class quests, the roomy bed, the purebred ribbon) only before the first wave, a class quest also only with the gauge
 * skills on and for a class the run allows (the daily "no rangers" rule); retirement only in the stage pick at the end of an act of
 * `RETIRE_ACTS` (`act`) and only when the run has a stage pick after it (the daily's act 3 is its last: retirement there would give up
 * nothing); none once retirement is held. Filtered before any draw, so a run that can never see one draws exactly as before.
 */
export function offerPool(s: Sim, source: OfferSource, act = 0): RelicId[] {
  if (s.fx.retire) return [];
  const owned = new Set<RelicId>(s.relics);
  return s.relicPool.filter(
    (r) => !owned.has(r) && (source !== 'capsule' || capsuleToyOk(r)) && (source !== 'start' || START_TOYS.includes(r)) && placeOk(s, r, source, act),
  );
}

function placeOk(s: Sim, r: RelicId, source: OfferSource, act: number): boolean {
  if (isRetirement(r)) return source === 'stage' && RETIRE_ACTS.includes(act) && (s.endless || (act + 1) * ACT_LENGTH < s.totalWaves);
  if (!isStartOnly(r)) return true;
  if (source !== 'start') return false;
  if (!isClassQuest(r)) return true;
  const q = questOf(r);
  return s.spOn && q !== null && s.allowedClasses.includes(q.classId);
}

/**
 * Draws a relic offer for the shop after `act` was cleared. `avoid` are the ones on the table now (reroll). `capsule`: the offer of a lucky
 * cat's toy capsule instead, in the middle of a wave: drawn from the `combat` stream (so the shop's own `toy` stream keeps its order and the
 * tunnel's draws stay where they were), no slot kept for a toy that answers the next stage, no common toys, the capsule's rarity row. With
 * `BattleInit.startPick` every offer is of one rarity (oneRarityOffer), the pick before the first wave ('start') too.
 */
function rollRelicOffer(s: Sim, act: number, avoid: readonly RelicId[], source: OfferSource = 'stage'): RelicId[] {
  const capsule = source === 'capsule';
  const rng = capsule ? capsuleRng(s, 'toy') : s.rng.toy;
  let pool = offerPool(s, source, act);
  const count = s.relicChoices;
  if (avoid.length > 0 && pool.filter((r) => !avoid.includes(r)).length >= count) pool = pool.filter((r) => !avoid.includes(r));
  if (s.startPick) return oneRarityOffer(s, act, source, rng, pool, count);
  const picks: RelicId[] = [];

  const counters: RelicId[] = [];
  for (const feature of capsule ? [] : actFeatures(s.scriptChapter, act + 1)) {
    for (const r of COUNTER_RELICS[feature] ?? []) if (pool.includes(r) && !counters.includes(r)) counters.push(r);
  }
  if (counters.length > 0 && count > 1) picks.push(rng.pick(counters));

  const byRarity: RelicId[][] = [[], [], [], []];
  for (const r of pool) if (!picks.includes(r)) byRarity[RARITIES.indexOf(RELIC_RARITY[r])]?.push(r);
  const row = capsule ? capsuleRarityRow(act) : rarityRow(act);
  while (picks.length < count) {
    let weights = row.map((w, i) => ((byRarity[i] as RelicId[]).length > 0 ? w : 0));
    if (weights.every((w) => w <= 0)) weights = byRarity.map((l) => l.length);
    const r = rng.weighted(weights);
    if (r < 0) break;
    const list = byRarity[r] as RelicId[];
    const at = Math.floor(rng.next() * list.length);
    picks.push(list[at] as RelicId);
    list.splice(at, 1);
  }
  return rng.shuffle(picks);
}

/**
 * An offer of `BattleInit.startPick`: every card of one rarity (a player takes the rarest card of a mixed offer, so a mixed offer is hardly a
 * choice). The rarity is drawn from the offer's row (`START_RARITY_WEIGHTS` before the first wave) among the rarities with a toy for every
 * card, else among those with any toy (fewer cards then); the cards are drawn evenly inside it. A stage's offer still keeps a slot for a toy
 * that answers the next stage when one is of that rarity.
 */
function oneRarityOffer(s: Sim, act: number, source: OfferSource, rng: Rng, pool: readonly RelicId[], count: number): RelicId[] {
  const byRarity: RelicId[][] = [[], [], [], []];
  for (const r of pool) byRarity[RARITIES.indexOf(RELIC_RARITY[r])]?.push(r);
  const row = source === 'start' ? START_RARITY_WEIGHTS : source === 'capsule' ? capsuleRarityRow(act) : rarityRow(act);
  let weights = row.map((w, i) => ((byRarity[i] as RelicId[]).length >= count ? w : 0));
  if (weights.every((w) => w <= 0)) weights = row.map((w, i) => ((byRarity[i] as RelicId[]).length > 0 ? w : 0));
  if (weights.every((w) => w <= 0)) weights = byRarity.map((l) => l.length);
  const at = rng.weighted(weights);
  if (at < 0) return [];
  const list = byRarity[at] as RelicId[];
  const picks: RelicId[] = [];
  if (source === 'stage' && count > 1) {
    const counters = [...new Set(actFeatures(s.scriptChapter, act + 1).flatMap((f) => COUNTER_RELICS[f] ?? []))].filter((r) => list.includes(r));
    if (counters.length > 0) {
      const r = rng.pick(counters);
      picks.push(r);
      list.splice(list.indexOf(r), 1);
    }
  }
  while (picks.length < count && list.length > 0) picks.push(list.splice(Math.floor(rng.next() * list.length), 1)[0] as RelicId);
  return rng.shuffle(picks);
}

/** The toys a card of this offer could be swapped for: those of the offer's rarity it may hold that are not on the table. */
function spareToys(s: Sim, table: readonly RelicId[], source: OfferSource): RelicId[] {
  const rarity = RELIC_RARITY[table[0] as RelicId];
  return offerPool(s, source, s.offerAct).filter((r) => RELIC_RARITY[r] === rarity && !table.includes(r));
}

/**
 * The swaps of an offer under `BattleInit.startPick` (not a capsule's): each card's free ones, and how many toys are left to swap in (the
 * same until the offer closes: a swap puts one back as it takes one, a pick takes one off the table and out of the pool).
 */
function swapFields(s: Sim, options: readonly RelicId[], source: OfferSource): Pick<RelicPending, 'swaps' | 'spare'> {
  return s.startPick ? { swaps: options.map(() => s.freeSwaps), spare: spareToys(s, options, source).length } : {};
}

function openRelicOffer(s: Sim, act: number): boolean {
  const options = rollRelicOffer(s, act, []);
  if (options.length === 0) return false;
  s.offerAct = act;
  const pending: RelicPending = { kind: 'relic', options, freeRerolls: s.freeRerolls, paidRerollUsed: s.paidRerollUsed, picksLeft: s.relicPicks, source: 'stage', ...swapFields(s, options, 'stage') };
  takePrepaid(s, pending);
  s.pending = pending;
  s.phase = 'choice';
  s.resumePhase = 'wave';
  if (s.ev.has('relicOffer')) s.ev.emit('relicOffer', { options, freeRerolls: s.freeRerolls, picksLeft: s.relicPicks });
  return true;
}

/**
 * A paid reroll bought before the app died and lost with the run's state after its last save (`BattleInit.prepaidReroll`) comes back on
 * this offer, as the paid reroll would have given it: a swap more on every card, or one free reroll without card swaps. An offer with no
 * toy left to swap in keeps it for the next one.
 */
function takePrepaid(s: Sim, pending: RelicPending): void {
  if (!s.prepaidReroll || s.paidRerollUsed) return;
  if (pending.swaps && !pending.spare) return;
  s.prepaidReroll = false;
  s.paidRerollUsed = true;
  pending.paidRerollUsed = true;
  if (pending.swaps) pending.swaps = pending.swaps.map((n) => n + 1);
  else pending.freeRerolls = ++s.freeRerolls;
}

/**
 * The pick before the first wave (`BattleInit.startPick`; a new run only, a resumed one has had it): start toys of one rarity, one pick even
 * on a day that picks two after a stage; closing it lets the prep go on.
 */
export function openStartPick(s: Sim): void {
  const options = rollRelicOffer(s, 0, [], 'start');
  if (options.length === 0) return;
  s.offerAct = 0;
  const pending: RelicPending = { kind: 'relic', options, freeRerolls: 0, paidRerollUsed: s.paidRerollUsed, picksLeft: 1, source: 'start', ...swapFields(s, options, 'start') };
  takePrepaid(s, pending);
  s.pending = pending;
  s.phase = 'choice';
  s.resumePhase = 'prep';
  if (s.ev.has('relicOffer')) s.ev.emit('relicOffer', { options, freeRerolls: 0, picksLeft: 1, source: 'start' });
}

/**
 * The end of a tick: a lucky cat's toy capsule that opened in it (`Sim.capsuleToys`, one per capsule) gets its pick, one at a time. Not done
 * where the capsule opened (the middle of the tick) because the wave machine further on in the same tick moves the phase and the stage and
 * would trample a pick opened before it. The pick is one toy, no reroll, no common toy, drawn from the `combat` stream; closing it hands the
 * run back to the wave (`resumePhase` is set here: a run resumed from a wave-start save has never opened a pick, and its value is 'prep').
 * No toy of the allowed kinds left (another capsule took the last one first): purr instead. Only called in the wave phase.
 */
export function openCapsuleToy(s: Sim): void {
  const row = SP_ROWS.capsule;
  s.capsuleToys--;
  const options = rollRelicOffer(s, s.act, [], 'capsule');
  if (options.length === 0) {
    addPurr(s, row.fallbackPurr.toy, 'skill');
    return;
  }
  const picksLeft = Math.min(row.toyPick.picks, options.length);
  const freeRerolls = row.toyPick.reroll ? s.freeRerolls : 0;
  s.pending = { kind: 'relic', options, freeRerolls, paidRerollUsed: row.toyPick.reroll ? s.paidRerollUsed : true, picksLeft, source: 'capsule' };
  s.phase = 'choice';
  s.resumePhase = row.toyPick.resumePhase;
  if (s.ev.has('relicOffer')) s.ev.emit('relicOffer', { options, freeRerolls, picksLeft, source: 'capsule' });
}

/**
 * Takes the card at `index`. The purebred ribbon needs `cls`, a class the run allows (`Sim.allowedClasses`): it is part of the command so a
 * replay holds it. Retirement ends the offer whatever picks it had left (the toy box's second one).
 */
export function cmdPickRelic(s: Sim, index: number, cls?: ClassId): Fail | null {
  if (s.phase === 'won' || s.phase === 'lost') return 'not_in_battle';
  const pending = s.pending;
  if (s.phase !== 'choice' || !pending || pending.kind !== 'relic') return 'not_available';
  const id = pending.options[index];
  if (id === undefined) return 'not_available';
  if (relicSpec(id).fx.ribbon && (cls === undefined || !s.allowedClasses.includes(cls))) return 'not_available';
  pending.options.splice(index, 1);
  pending.swaps?.splice(index, 1);
  pending.picksLeft--;
  gainRelic(s, id, cls);
  if (pending.picksLeft > 0 && pending.options.length > 0 && !s.fx.retire) return null;
  s.pending = null;
  if (pending.source === 'capsule' || pending.source === 'start') {
    // A pick a toy capsule opened in the middle of a wave: the wave goes on where it was; its stage and timers are not touched. The start
    // pick: the prep goes on.
    s.phase = s.resumePhase;
    return null;
  }
  s.phase = 'wave';
  s.stage = 'between';
  s.stageTimer = NEXT_WAVE_DELAY;
  return null;
}

/**
 * The reroll: free once per run, or paid (an ad or gems) once per run, never paid in the daily. With `BattleInit.startPick` there is no free
 * one and the paid one deals no new cards: it gives every card of the offer one more swap (refused when no toy is left to swap in).
 */
export function cmdRerollRelics(s: Sim, paid: boolean): Fail | null {
  if (s.phase === 'won' || s.phase === 'lost') return 'not_in_battle';
  const pending = s.pending;
  if (s.phase !== 'choice' || !pending || pending.kind !== 'relic') return 'not_available';
  // The capsule's pick has no reroll (this command reads the run's counters, not the pending copy of them, so zeros in the copy are not enough).
  if (pending.source === 'capsule' && !SP_ROWS.capsule.toyPick.reroll) return 'not_available';
  if (s.startPick) {
    if (!paid || !pending.swaps || s.mode === 'daily' || !pending.spare) return 'not_available';
    if (s.paidRerollUsed) return 'already_used';
    s.paidRerollUsed = true;
    pending.paidRerollUsed = true;
    pending.swaps = pending.swaps.map((n) => n + 1);
    if (s.ev.has('relicOffer')) s.ev.emit('relicOffer', { options: pending.options, freeRerolls: 0, picksLeft: pending.picksLeft, ...(pending.source === 'start' ? { source: 'start' as const } : {}) });
    return null;
  }
  if (paid) {
    if (s.mode === 'daily') return 'not_available';
    if (s.paidRerollUsed) return 'already_used';
  } else if (s.freeRerolls <= 0) {
    return 'already_used';
  }
  if (paid) s.paidRerollUsed = true;
  else s.freeRerolls--;
  const options = pending.source === 'capsule' ? rollRelicOffer(s, s.act, pending.options, 'capsule') : rollRelicOffer(s, s.offerAct, pending.options);
  pending.options = options;
  pending.freeRerolls = s.freeRerolls;
  pending.paidRerollUsed = s.paidRerollUsed;
  if (s.ev.has('relicOffer')) s.ev.emit('relicOffer', { options, freeRerolls: s.freeRerolls, picksLeft: pending.picksLeft });
  return null;
}

/**
 * One card of the pick swapped for another toy of the offer's rarity (`BattleInit.startPick`), drawn evenly from the `toy` stream, never a toy
 * on the table; it spends one of the card's swaps (`pending.swaps`). No toy left to swap in: refused, nothing drawn.
 */
export function cmdSwapRelic(s: Sim, index: number): Fail | null {
  if (s.phase === 'won' || s.phase === 'lost') return 'not_in_battle';
  const pending = s.pending;
  if (s.phase !== 'choice' || !pending || pending.kind !== 'relic' || !pending.swaps) return 'not_available';
  const left = pending.swaps[index];
  if (left === undefined) return 'not_available';
  if (left <= 0) return 'already_used';
  const table = pending.options;
  const spare = spareToys(s, table, pending.source ?? 'stage');
  if (spare.length === 0) return 'not_available';
  table[index] = s.rng.toy.pick(spare);
  pending.swaps[index] = left - 1;
  if (s.ev.has('relicOffer')) s.ev.emit('relicOffer', { options: table, freeRerolls: pending.freeRerolls, picksLeft: pending.picksLeft, ...(pending.source === 'start' ? { source: 'start' as const } : {}) });
  return null;
}

// ───────────────────────────── waves ─────────────────────────────

function buildSpawns(s: Sim, wave: number): void {
  const script = s.scriptOf(wave);
  const ids = s.spawnIds;
  ids.length = 0;
  const entries = waveEntries(script, s.countMult);
  for (const e of script.boss ? entries.slice(1) : entries) {
    for (let i = 0; i < e.count; i++) ids.push(e.enemy);
  }
  s.rng.wave.shuffle(ids);
  const times = s.spawnTimes;
  times.length = 0;
  const special = script.kind !== 'normal';
  const start = special ? BOSS_APPEAR : SPAWN_START;
  const window = special ? ESCORT_WINDOW : SPAWN_WINDOW * (1 + (s.fx.spawnSlow ?? 0));
  // The stretched window of the blanket and the hourglass together (+18%) reaches past the end of the daily rule's 11-second wave; an
  // enemy due after the end would never come, so the last ones come on the last tick instead (a 15-second wave never gets here).
  const lastAt = special ? Infinity : s.waveDuration - TICK;
  let prev = 0;
  for (let i = 0; i < ids.length; i++) {
    const jitter = (s.rng.wave.next() - 0.5) * 0.6;
    const t = Math.min(lastAt, Math.max(prev, start + (window * (i + 0.5 + jitter)) / ids.length));
    times.push(t);
    prev = t;
  }
  s.spawnIdx = 0;
}

function waveLimit(s: Sim, kind: 'elite' | 'boss', ordinal: number): number {
  // The gold dungeon's chest has a limit of its own; the toys and the training add to it like to any other (butler level 0: no cut).
  const base = s.mode === 'gold' ? GOLD_DUNGEON_BOSS_LIMIT : specialLimit(kind, ordinal);
  // The tutorial's elite has a little more time than a run's (see TUTORIAL_ELITE_EXTRA_TIME).
  const lesson = s.mode === 'tutorial' && kind === 'elite' ? TUTORIAL_ELITE_EXTRA_TIME : 0;
  return base + lesson + (s.fx.bossTime ?? 0) + s.trainBossTime - s.rules.bossTimeCut;
}

export function startWave(s: Sim, wave: number): void {
  if (s.snapshotEnabled) s.lastSnapshot = captureSnapshot(s, wave);
  s.wave = wave;
  s.act = actOf(wave);
  s.waveKind = s.scriptOf(wave).kind;
  s.stage = 'run';
  s.waveClock = 0;
  s.waveTime = 0;
  s.chefFish = 0;
  s.bossSpawned = false;
  s.boss = null;
  s.waveDuration = s.waveKind === 'normal' ? s.normalWaveTime : waveLimit(s, s.waveKind, Math.floor((wave - 1) / 8));
  buildSpawns(s, wave);
  // The tunnel's value is the number of waves between two visits (1 = every wave); the wave number decides, so a resumed run agrees.
  if (s.fx.tunnel && wave % s.fx.tunnel === 0) placeRandomCommon(s, s.rng.toy.next(), s.rng.toy.next());
  if (s.ev.has('waveStart')) s.ev.emit('waveStart', { wave, act: s.act, kind: s.waveKind, duration: s.waveDuration });
  s.phase = 'wave';
  if (s.mode === 'tutorial') {
    if (wave === TUTORIAL_PICK_WAVE && s.tutorialOffer) {
      s.tutorialOffer = false;
      openSummonOffer(s, true);
    }
    tutorialWaveStart(s, wave);
  }
}

function spawnTarget(s: Sim): void {
  const script = s.scriptOf(s.wave);
  const kind = s.waveKind === 'boss' ? 'boss' : 'elite';
  const ordinal = Math.floor((s.wave - 1) / 8);
  // The dungeon's chest has a health of its own (the tier's multiple on top); a butler level never applies there.
  const hp = s.mode === 'gold' ? GOLD_DUNGEON_BOSS_HP * s.hpChapterMult : specialHp(kind, ordinal) * s.hpChapterMult * s.rules.specialHpMult;
  const e = spawnEnemy(s, script.boss as EnemyId, 0, s.baseHp(), true, hp);
  e.capRate = e.maxHp / (BOSS_MIN_KILL * s.waveDuration);
  e.capTokens = e.capRate * BOSS_CAP_BURST;
  s.boss = e;
  s.bossSpawned = true;
  startBoss(s, e);
}

/** Pays the end-of-wave reward and announces it. Returns the fish paid. */
/** The interest feeder's interest on the fish held now: what the end of the wave pays on top of its reward (0 without the toy). */
export function interestOf(s: Sim): number {
  const per = s.fx.interestPer;
  return per ? Math.min(s.fx.interestCap ?? 0, Math.floor(s.fish / per)) : 0;
}

function payWave(s: Sim, called: boolean, bonus: number): void {
  const reward = Math.floor((WAVE_FISH_BASE + WAVE_FISH_PER_WAVE * s.wave) * (1 + (s.tierData[3]?.rewardMult ?? 0)) + 1e-9);
  // The interest is counted on the fish kept through the wave, before its reward comes in.
  const interest = interestOf(s);
  addFish(s, interest, 'relic');
  let paid = interest + earnFish(s, reward + (s.fx.waveFish ?? 0), 'wave');
  if (bonus > 0) paid += earnFish(s, bonus, 'call');
  if (s.wave > s.wavesCleared) s.wavesCleared = s.wave;
  if (s.ev.has('waveEnd')) s.ev.emit('waveEnd', { wave: s.wave, fish: paid, called });
}

export function callBonusOf(s: Sim): number {
  if (s.phase !== 'wave' || s.stage !== 'run' || s.waveKind !== 'normal') return -1;
  // The dungeon's first stage closes on its wave clock (endNormalWave): calling past it would skip the stage reward and the toy pick.
  if (s.mode === 'gold' && s.wave % ACT_LENGTH === 0) return -1;
  if (s.spawnIdx < s.spawnIds.length || s.waveClock >= s.waveDuration) return -1;
  return Math.min(CALL_FISH_MAX, Math.ceil(CALL_FISH_PER_SECOND * (s.waveDuration - s.waveClock) - 1e-9));
}

export function cmdCallNext(s: Sim): Fail | null {
  if (s.phase === 'won' || s.phase === 'lost') return 'not_in_battle';
  if (s.phase === 'choice') return 'choice_pending';
  const bonus = callBonusOf(s);
  if (bonus < 0) return 'not_available';
  payWave(s, true, bonus);
  startWave(s, s.wave + 1);
  return null;
}

/** The wave's elite or boss died: stop spawning, pay the wave, and wait out the clear delay. */
export function targetKilled(s: Sim, e: SimEnemy): void {
  if (s.boss === e) s.boss = null;
  if (s.waveKind === 'boss') s.bossesKilled++;
  s.spawnIdx = s.spawnIds.length;
  payWave(s, false, 0);
  s.stage = 'clearing';
  s.stageTimer = CLEAR_DELAY;
}

export function buildStats(s: Sim): RunStats {
  const damageByUnit: RunStats['damageByUnit'] = {};
  for (let i = 0; i < s.damageByUnit.length; i++) {
    const v = s.damageByUnit[i] as number;
    if (v > 0) damageByUnit[s.unitIds[i] as UnitId] = v;
  }
  return {
    mode: s.mode, chapter: s.chapter, stake: s.stake, seed: s.init.seed, victory: s.phase === 'won',
    wavesCleared: s.wavesCleared, totalWaves: s.totalWaves, kills: s.kills, bossesKilled: s.bossesKilled,
    summons: s.summonedUnits, merges: s.merges, molts: s.molts, awakenings: s.awakenings, relics: s.relics.slice(),
    bestRarity: RARITIES[s.bestRarity] ?? 'common', mythics: s.mythics.slice(), peakEnemies: s.peakEnemies, duration: s.time, revived: s.revived,
    summonLuck: luckShare(s.luck), damageByUnit,
  };
}

function win(s: Sim): void {
  // The capsules still in the air never open (a defeat keeps them: a revive lets the field go on exactly as it stood).
  dropCapsules(s);
  s.phase = 'won';
  s.pending = null;
  if (s.ev.has('victory')) s.ev.emit('victory', { stats: buildStats(s) });
}

export function lose(s: Sim, reason: 'overrun' | 'boss_timeout'): void {
  endAllClones(s, 'end');
  s.phase = 'lost';
  s.lossReason = reason;
  s.pending = null;
  if (s.ev.has('defeat')) s.ev.emit('defeat', { reason });
}

function completeAct(s: Sim): void {
  endAllClones(s, 'stage');
  if (!s.endless && s.wave >= s.totalWaves) {
    win(s);
    return;
  }
  const purr = s.rules.actPurr + (s.fx.actPurr ?? 0);
  const fish = earnFish(s, ACT_FISH_BASE + ACT_FISH_PER_ACT * s.act, 'act');
  addPurr(s, purr, 'act');
  if (s.ev.has('actClear')) s.ev.emit('actClear', { act: s.act, purr, fish });
  rerollSun(s);
  // With the pick before the first wave, stage 1 ends with no pick.
  if ((s.startPick && s.act === 1) || !openRelicOffer(s, s.act)) {
    s.stage = 'between';
    s.stageTimer = NEXT_WAVE_DELAY;
  }
}

function endNormalWave(s: Sim): void {
  payWave(s, false, 0);
  // The gold dungeon has no elite or boss to close its first stage (the chest closes the second): the wave clock does, through the same clear delay and act reward.
  if (s.mode === 'gold' && s.wave % ACT_LENGTH === 0) {
    s.stage = 'clearing';
    s.stageTimer = CLEAR_DELAY;
    return;
  }
  startWave(s, s.wave + 1);
}

/** Per-tick wave state machine: spawns, the wave timer and the delays between waves. */
export function updateWave(s: Sim): void {
  if (s.stage === 'clearing') {
    s.stageTimer -= TICK;
    if (s.stageTimer <= 0) completeAct(s);
    return;
  }
  if (s.stage === 'between') {
    s.stageTimer -= TICK;
    if (s.stageTimer <= 0) startWave(s, s.wave + 1);
    return;
  }
  s.waveClock += TICK;
  const ids = s.spawnIds;
  while (s.spawnIdx < ids.length && s.waveClock >= (s.spawnTimes[s.spawnIdx] as number)) {
    spawnEnemy(s, ids[s.spawnIdx] as EnemyId, 0, s.baseHp(), false);
    s.spawnIdx++;
  }
  if (s.waveKind === 'normal') {
    s.waveTime = s.waveClock;
    if (s.waveClock >= s.waveDuration) endNormalWave(s);
    return;
  }
  if (!s.bossSpawned && s.waveClock >= BOSS_APPEAR) spawnTarget(s);
  if (s.bossSpawned) {
    s.waveTime = s.waveClock - BOSS_APPEAR;
    if (s.boss && s.waveTime >= s.waveDuration) lose(s, 'boss_timeout');
  }
}

// ───────────────────────────── danger, overflow, revive ─────────────────────────────

/** Removes enemies (not the elite / boss) that travelled furthest until at most `limit` remain. */
function chaseOff(s: Sim, limit: number): number {
  let removed = 0;
  while (s.enemies.length > limit) {
    let far: SimEnemy | null = null;
    for (const e of s.enemies) if (!e.target && (!far || e.travelled > far.travelled)) far = e;
    if (!far) break;
    removeEnemy(s, far);
    removed++;
    if (s.ev.has('enemyDie')) s.ev.emit('enemyDie', { enemy: far, x: far.x, y: far.y, fish: 0, purr: 0, killer: null });
  }
  return removed;
}

export function updateAlarms(s: Sim): void {
  const count = s.enemies.length;
  const cap = s.enemyCap;
  if (count > s.peakEnemies) s.peakEnemies = count;
  const level = count >= cap * DANGER_ALARM ? 2 : count >= cap * DANGER_CAUTION ? 1 : 0;
  if (level !== s.dangerLevel) {
    s.dangerLevel = level;
    if (s.ev.has('danger')) s.ev.emit('danger', { level, count, cap });
  }
  if (s.reviveGrace > 0) s.reviveGrace -= TICK;
  if (count <= cap || s.reviveGrace > 0) {
    if (s.overflowTime > 0) {
      s.overflowTime = 0;
      if (s.ev.has('overflow')) s.ev.emit('overflow', { grace: 0 });
    }
    return;
  }
  if (s.overflowTime === 0 && s.ev.has('overflow')) s.ev.emit('overflow', { grace: s.overflowLimit });
  s.overflowTime += TICK;
  if (s.overflowTime < s.overflowLimit) return;
  if ((s.fx.rescue ?? 0) > 0 && !s.rescueUsed) {
    s.rescueUsed = true;
    const removed = chaseOff(s, Math.floor(cap * 0.5));
    s.overflowTime = 0;
    if (s.ev.has('rescued')) s.ev.emit('rescued', { removed });
    if (s.ev.has('overflow')) s.ev.emit('overflow', { grace: 0 });
    return;
  }
  lose(s, 'overrun');
}

export function canReviveNow(s: Sim): boolean {
  return s.phase === 'lost' && s.lossReason !== null && !s.revived && s.mode !== 'daily';
}

export function cmdRevive(s: Sim): Fail | null {
  if (s.phase !== 'lost' || s.lossReason === null || s.mode === 'daily') return 'not_available';
  if (s.revived) return 'already_used';
  s.revived = true;
  let removed = 0;
  s.phase = 'wave';
  if (s.lostInSave) {
    // The defeat was read back from a save: the field is empty, so the wave it was lost in starts over after the usual preparation.
    s.lostInSave = false;
    s.wave--;
    s.phase = 'prep';
  } else if (s.lossReason === 'overrun') {
    removed = chaseOff(s, Math.floor(s.enemyCap * REVIVE_CAP_FRACTION));
    s.reviveGrace = REVIVE_GRACE;
    s.overflowTime = 0;
  } else if (s.boss) {
    s.boss.hp *= 1 - REVIVE_BOSS_HP_CUT;
    s.waveDuration += REVIVE_BOSS_TIME;
  }
  s.lossReason = null;
  if (s.ev.has('revive')) s.ev.emit('revive', { removed });
  return null;
}
