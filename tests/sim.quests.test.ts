/**
 * The class quests (owner's choice 2026-12-14 and 15; data/relics.ts `CLASS_QUESTS`, sim/quests.ts): four epic toys offered only before the
 * first wave with the gauge skills on. Each counts what its class does; at the goal the class's King comes to the board (even if one stands)
 * and every cat of that kind casts the other form of its skill.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getLang, setLang, t } from '@/core/i18n';
import { RELIC_IDS, type BattleEvents, type RelicId, type SpFishData } from '@/game/api';
import { TICK } from '@/game/data/balance';
import { CLASS_QUESTS, isClassQuest, START_TOYS } from '@/game/data/relics';
import { SP_ROWS } from '@/game/data/spSkills';
import { spFormArgs, spTexts } from '@/game/data/spTexts';
import { createBattle } from '@/game/sim/create';
import { applyStatus, damageEnemy, spawnEnemy } from '@/game/sim/enemies';
import { gainRelic, offerPool, startWave } from '@/game/sim/flow';
import type { Sim } from '@/game/sim/sim';
import { ST_SLOW, type SimEnemy, type SimUnit } from '@/game/sim/types';
import { pathPoint } from '@/game/geometry';
import { advance, foe, initOf, newSim, put, quietWave } from './simHelpers';

const QUESTS = CLASS_QUESTS.map((q) => q.relic);

function arena(over: Parameters<typeof newSim>[0] = {}): Sim {
  const sim = newSim(over);
  quietWave(sim);
  return sim;
}

/** A battle in wave `wave` with its spawns cancelled (and, for an elite or boss wave, its target out and standing still). */
function waveArena(wave: number): Sim {
  const sim = arena();
  startWave(sim, wave);
  sim.spawnIds.length = 0;
  sim.spawnTimes.length = 0;
  sim.spawnIdx = 0;
  advance(sim, 1.05);
  if (sim.boss) sim.boss.frozen = true;
  return sim;
}

function stand(sim: Sim, travelled: number, hp = 1e9): SimEnemy {
  const e = foe(sim, 'cucumber', travelled, hp);
  e.frozen = true;
  return e;
}

/** Kills `e` with one blow of `u`. */
function kill(sim: Sim, u: SimUnit, e: SimEnemy, crit = false): void {
  expect(damageEnemy(sim, e, 1e15, u.spec.damageType, u, crit, null, true)).toBe(true);
}

function tape<K extends keyof BattleEvents>(sim: Sim, type: K): Array<BattleEvents[K] & { time: number }> {
  const out: Array<BattleEvents[K] & { time: number }> = [];
  sim.events.on(type, (p) => out.push({ ...p, time: sim.time }));
  return out;
}

/** Marks the quest of `relic` as held and done (the form is on, nobody is owed). */
function formOn(sim: Sim, relic: RelicId): void {
  gainRelic(sim, relic);
  const q = CLASS_QUESTS.find((x) => x.relic === relic);
  sim.questDone |= q?.bit ?? 0;
}

/** Puts an enemy at a place on the road at once (a frozen enemy does not recompute it). */
function moveTo(e: SimEnemy, travelled: number): void {
  const p = pathPoint(travelled);
  e.travelled = travelled;
  e.x = p.x;
  e.y = p.y;
}

/** Lets the real gauge pass cast: the gauge is full, the skill's own check is due, one tick. */
function fire(sim: Sim, u: SimUnit): void {
  u.sp = 1;
  u.spCheckAt = 0;
  sim.step(TICK);
}

describe('class quests: the toys and where they are offered', () => {
  it('are four epic toys, one per class, whose goal is the number on the card', () => {
    expect(QUESTS).toEqual(['quest_warrior', 'quest_ranger', 'quest_mage', 'quest_trickster']);
    expect(CLASS_QUESTS.map((q) => [q.classId, q.unit, q.skill, q.counts, q.goal])).toEqual([
      ['warrior', 'w_samurai', 'cut', 'kill', 50],
      ['ranger', 'r_gunner', 'wanted', 'critKill', 28],
      ['mage', 'm_frost', 'knock', 'magicKill', 43],
      ['trickster', 't_alch', 'fish', 'cast', 5],
    ]);
    for (const id of QUESTS) {
      expect(isClassQuest(id)).toBe(true);
      expect(START_TOYS).toContain(id);
    }
    expect(RELIC_IDS.filter(isClassQuest)).toEqual(QUESTS);
  });

  it('are offered only before the first wave, only with the skills on, and never to a class the run bans', () => {
    const sim = newSim();
    expect(offerPool(sim, 'start').filter(isClassQuest)).toEqual(QUESTS);
    expect(offerPool(sim, 'stage').filter(isClassQuest)).toEqual([]);
    expect(offerPool(sim, 'capsule').filter(isClassQuest)).toEqual([]);
    expect(offerPool(newSim({ sp: false }), 'start').filter(isClassQuest)).toEqual([]);
    // The daily "no rangers" rule.
    sim.allowedClasses.splice(sim.allowedClasses.indexOf('ranger'), 1);
    expect(offerPool(sim, 'start').filter(isClassQuest)).toEqual(['quest_warrior', 'quest_mage', 'quest_trickster']);
  });

  it('come up in the start pick (a pool of the quests alone gives three of them)', () => {
    const sim = newSim({ startPick: true, loadout: { ...initOf().loadout, relicPool: [...QUESTS] } });
    const options = sim.pending?.kind === 'relic' ? sim.pending.options : [];
    expect(options).toHaveLength(3);
    for (const id of options) expect(QUESTS).toContain(id);
  });
});

describe('class quests: what counts', () => {
  it('counts kills by warriors, critical kills by rangers, kills of a magic-struck enemy by mages, casts by tricksters, and nothing else', () => {
    const sim = arena();
    for (const id of QUESTS) gainRelic(sim, id);
    const w = put(sim, 0, 'w_paw');
    const r = put(sim, 1, 'r_sling');
    const m = put(sim, 3, 'm_snow');
    kill(sim, w, stand(sim, 300));
    kill(sim, w, stand(sim, 300), true);
    kill(sim, r, stand(sim, 300));
    kill(sim, r, stand(sim, 300), true);
    kill(sim, m, stand(sim, 300));
    const slowed = stand(sim, 300);
    applyStatus(sim, slowed, 'slow', 0.3, 100, null);
    expect(slowed.mask & ST_SLOW).toBe(ST_SLOW);
    kill(sim, m, slowed);
    // A warrior's kill of a slowed enemy is a warrior kill, not a mage one.
    const slowed2 = stand(sim, 300);
    applyStatus(sim, slowed2, 'slow', 0.3, 100, null);
    kill(sim, w, slowed2);
    expect(sim.questCount).toEqual([3, 1, 1, 0]);
  });

  it('counts a trickster\'s cast once it really happened', () => {
    const sim = waveArena(5);
    gainRelic(sim, 'quest_trickster');
    const alch = put(sim, 7, 't_alch', 0);
    alch.charge = -1e6;
    // Two weak enemies for the small flasks (current health at most 60% of the base).
    for (const at of [300, 310]) stand(sim, at, 10).baseHp = 100;
    fire(sim, alch);
    expect(sim.questCount[3]).toBe(1);
    // Nothing in reach: no cast, no count.
    fire(sim, alch);
    expect(sim.questCount[3]).toBe(1);
  });

  it('counts only for a held quest', () => {
    const sim = arena();
    gainRelic(sim, 'quest_ranger');
    kill(sim, put(sim, 0, 'w_paw'), stand(sim, 300));
    expect(sim.questCount).toEqual([0, 0, 0, 0]);
    expect(sim.questProgress()).toEqual({ relic: 'quest_ranger', unit: 'r_gunner', count: 0, goal: 28, done: false });
  });
});

describe('class quests: the goal', () => {
  it('at the goal says so, turns the form on and brings the King at the start of the next tick, even if one stands', () => {
    const sim = arena();
    gainRelic(sim, 'quest_warrior');
    put(sim, 5, 'w_samurai');
    const w = put(sim, 0, 'w_paw');
    const goal = CLASS_QUESTS[0]!.goal;
    sim.questCount[0] = goal - 1;
    const done = tape(sim, 'questDone');
    const summons = tape(sim, 'summon');
    expect(sim.skillForm('w_samurai')).toBe(false);
    kill(sim, w, stand(sim, 300));
    expect(done.map((d) => [d.relic, d.unit])).toEqual([['quest_warrior', 'w_samurai']]);
    expect(sim.skillForm('w_samurai')).toBe(true);
    expect(sim.skillForm('w_viking')).toBe(false);
    expect(summons).toEqual([]);
    sim.step(TICK);
    expect(summons.map((x) => [x.unit.id, x.source, x.unit.cell])).toEqual([['w_samurai', 'relic', 1]]);
    expect(sim.units.filter((u) => u?.id === 'w_samurai')).toHaveLength(2);
    expect(sim.questProgress()).toMatchObject({ count: goal, goal, done: true });
    // Done is done: more kills change nothing.
    kill(sim, w, stand(sim, 300));
    expect(sim.questCount[0]).toBe(goal);
    expect(done).toHaveLength(1);
  });

  it('keeps the King waiting while the board is full and brings it as soon as a cell is free', () => {
    const sim = arena();
    gainRelic(sim, 'quest_mage');
    for (let c = 0; c < 25; c++) put(sim, c, 'w_paw');
    const m = put(sim, 12, 'm_snow');
    sim.questCount[2] = 84;
    const e = stand(sim, 300);
    applyStatus(sim, e, 'slow', 0.3, 100, null);
    kill(sim, m, e);
    const summons = tape(sim, 'summon');
    advance(sim, 1);
    expect(summons).toEqual([]);
    expect(sim.questGift).toBe(4);
    sim.units[20] = null;
    sim.step(TICK);
    expect(summons.map((x) => [x.unit.id, x.unit.cell])).toEqual([['m_frost', 20]]);
    expect(sim.questGift).toBe(0);
  });

  it('is kept by the wave-start save: the count, the form and a King still owed', () => {
    const sim = arena();
    gainRelic(sim, 'quest_trickster');
    gainRelic(sim, 'quest_warrior');
    sim.questCount.splice(0, 4, 50, 0, 0, 3);
    sim.questDone = 1;
    sim.questGift = 1;
    for (let c = 0; c < 25; c++) put(sim, c, 'w_paw');
    startWave(sim, 2);
    const snap = sim.snapshot();
    expect(snap).not.toBeNull();
    const copy = createBattle(initOf(), snap as NonNullable<typeof snap>) as Sim;
    expect(copy.questCount).toEqual([50, 0, 0, 3]);
    expect(copy.questDone).toBe(1);
    expect(copy.questGift).toBe(1);
    expect(copy.skillForm('w_samurai')).toBe(true);
    // A run without a quest toy saves nothing of it.
    const plain = arena();
    startWave(plain, 2);
    expect(JSON.parse(plain.snapshot()?.data ?? '{}').quest).toBeUndefined();
  });
});

describe('class quests: the forms', () => {
  it('Already Cut. For Real!: the lines go to the most wounded first, and plain enemies at 35% or less are cut at the cast, credited to the samurai', () => {
    const sim = waveArena(2);
    formOn(sim, 'quest_warrior');
    const sam = put(sim, 2, 'w_samurai', 0);
    sam.charge = -1e6;
    // Healthy ones close to the anchor (the farthest along), wounded ones a little farther back.
    const healthy = [] as SimEnemy[];
    for (let k = 0; k < SP_ROWS.cut.max; k++) healthy.push(stand(sim, 300 - 3 * k, 1000));
    const dying = stand(sim, 200, 1000);
    dying.baseHp = dying.maxHp = 1000;
    dying.hp = 350;
    const hurt = stand(sim, 190, 1000);
    hurt.maxHp = 1000;
    hurt.hp = 360;
    const kills = sam.kills;
    const dies = tape(sim, 'enemyDie');
    const casts = tape(sim, 'spCast');
    fire(sim, sam);
    const c = casts[0]?.skill === 'cut' ? casts[0].data : null;
    expect(c?.form).toBe(true);
    // The one at exactly 35% is cut on the spot, the one at 36% is only marked (first of the lines, being the most wounded).
    expect(dying.dead).toBe(true);
    expect(hurt.dead).toBe(false);
    expect(dies.filter((d) => d.enemy === dying)).toHaveLength(1);
    expect(dies[0]?.killer).toBe(sam);
    expect(sam.kills).toBe(kills + 1);
    expect(c?.executed.map((x) => x.uid)).toEqual([dying.uid]);
    expect(c?.marks).toHaveLength(SP_ROWS.cut.max - 1);
    expect(c?.marks[0]?.uid).toBe(hurt.uid);
    expect(c?.marks.some((m) => m.uid === dying.uid)).toBe(false);
    // The rest burst `bursts` times: the first as the fuse ends, then every `burstGap` s, `burstPower` D each.
    const F = SP_ROWS.cut.form;
    const opens = tape(sim, 'cutOpen');
    const bursts = tape(sim, 'cutBurst');
    const one = sam.stats.damage * F.burstPower * (1 - hurt.spec.armor);
    advance(sim, SP_ROWS.cut.fuse + 0.1);
    expect(opens).toHaveLength(1);
    expect(opens[0]?.bursts).toBe(F.bursts);
    expect(opens[0]?.lines).toHaveLength(SP_ROWS.cut.max - 1);
    expect(bursts).toHaveLength(0);
    expect(healthy[0]?.hp).toBeCloseTo(1000 - one, 6);
    advance(sim, F.burstGap * (F.bursts - 1));
    expect(bursts.map((b) => b.burst)).toEqual([2, 3]);
    expect(bursts[0]?.hits).toHaveLength(SP_ROWS.cut.max - 1);
    expect(healthy[0]?.hp).toBeCloseTo(1000 - F.bursts * one, 6);
    // 3 x 0.6 D is more than the plain single cut of 1.4 D.
    expect(F.bursts * F.burstPower).toBeGreaterThan(SP_ROWS.cut.power);
    // Nothing more comes after the last burst.
    advance(sim, 1);
    expect(bursts).toHaveLength(F.bursts - 1);
  });

  it('Already Cut. For Real!: a burst on an enemy that died is skipped (no hit, not in the event)', () => {
    const sim = waveArena(2);
    formOn(sim, 'quest_warrior');
    const a = stand(sim, 300, 1000);
    const b = stand(sim, 290, 1000);
    const sam = put(sim, 2, 'w_samurai', 0);
    sam.charge = -1e6;
    const bursts = tape(sim, 'cutBurst');
    fire(sim, sam);
    advance(sim, SP_ROWS.cut.fuse + 0.1);
    b.hp = 0;
    b.dead = true;
    advance(sim, SP_ROWS.cut.form.burstGap);
    expect(bursts[0]?.hits.map((h) => h.uid)).toEqual([a.uid]);
  });

  it('a plain cut never bursts again: one opening, no cutBurst', () => {
    const sim = waveArena(2);
    gainRelic(sim, 'quest_warrior');
    for (let k = 0; k < 3; k++) stand(sim, 300 - 3 * k, 1000);
    const sam = put(sim, 2, 'w_samurai', 0);
    sam.charge = -1e6;
    const opens = tape(sim, 'cutOpen');
    const bursts = tape(sim, 'cutBurst');
    fire(sim, sam);
    advance(sim, SP_ROWS.cut.fuse + 2);
    expect(opens).toHaveLength(1);
    expect(opens[0]?.bursts).toBe(1);
    expect(bursts).toEqual([]);
  });

  it('Already Cut. For Real!: never executes an elite, a boss or a wave target, however wounded', () => {
    const sim = waveArena(4);
    formOn(sim, 'quest_warrior');
    const elite = sim.boss as SimEnemy;
    moveTo(elite, 300);
    elite.hp = elite.maxHp * 0.1;
    const other = stand(sim, 290, 1000);
    other.maxHp = 1000;
    other.hp = 100;
    const sam = put(sim, 2, 'w_samurai', 0);
    sam.charge = -1e6;
    const casts = tape(sim, 'spCast');
    fire(sim, sam);
    const c = casts[0]?.skill === 'cut' ? casts[0].data : null;
    expect(other.dead).toBe(true);
    expect(elite.dead).toBe(false);
    expect(c?.executed.map((x) => x.uid)).toEqual([other.uid]);
    expect(c?.marks.map((m) => m.uid)).toContain(elite.uid);
  });

  it('Already Cut. For Real!: with every line used up by executions nothing is left to open', () => {
    const sim = waveArena(2);
    formOn(sim, 'quest_warrior');
    const weak = [stand(sim, 300, 1000), stand(sim, 290, 1000)];
    for (const e of weak) {
      e.maxHp = 1000;
      e.hp = 100;
    }
    const sam = put(sim, 2, 'w_samurai', 0);
    sam.charge = -1e6;
    const opens = tape(sim, 'cutOpen');
    fire(sim, sam);
    advance(sim, SP_ROWS.cut.fuse + 0.1);
    expect(weak.every((e) => e.dead)).toBe(true);
    expect(opens).toEqual([]);
  });

  it('a plain samurai cuts as before: the anchor order, base damage, no execution', () => {
    const sim = waveArena(2);
    gainRelic(sim, 'quest_warrior');
    const weak = stand(sim, 200, 1000);
    weak.maxHp = 1000;
    weak.hp = 100;
    for (let k = 0; k < 5; k++) stand(sim, 300 - 3 * k, 1000);
    const sam = put(sim, 2, 'w_samurai', 0);
    sam.charge = -1e6;
    const casts = tape(sim, 'spCast');
    fire(sim, sam);
    const c = casts[0]?.skill === 'cut' ? casts[0].data : null;
    expect(c?.form).toBe(false);
    expect(c?.executed).toEqual([]);
    expect(weak.dead).toBe(false);
    expect(c?.marks[0]?.uid).not.toBe(weak.uid);
  });

  it('Duel, Meow!: on an elite the cast bites 6%, then seven or eight quick critical shots bite 1% each, in all under the 18% pool, and the duel ends on time', () => {
    const sim = waveArena(4);
    formOn(sim, 'quest_ranger');
    const elite = sim.boss as SimEnemy;
    const g = put(sim, 0, 'r_gunner', 0);
    g.charge = -1e6;
    const bites = tape(sim, 'bite');
    const hits = tape(sim, 'hit');
    const attacks = tape(sim, 'attack');
    const ends = tape(sim, 'duelEnd');
    const casts = tape(sim, 'spCast');
    fire(sim, g);
    const row = SP_ROWS.wanted.form;
    expect(casts.map((c) => c.skill === 'wanted' && c.data.duel)).toEqual([row.duration]);
    expect(g.duel?.enemy).toBe(elite);
    g.charge = 0;
    advance(sim, row.duration + 0.3);
    expect(ends.map((x) => x.reason)).toEqual(['time']);
    expect(g.duel).toBeNull();
    // Every shot of the duel went to the duel enemy (1 s of the gauge is 3 s of a 2 s gunner) and was a critical hit.
    expect(attacks.length).toBeGreaterThanOrEqual(6);
    expect(attacks.length).toBeLessThanOrEqual(8);
    for (const a of attacks) expect(a.targetUid).toBe(elite.uid);
    const mine = hits.filter((h) => h.unitId === 'r_gunner' && h.enemy.uid === elite.uid);
    expect(mine.length).toBe(attacks.length);
    for (const h of mine) expect(h.crit).toBe(true);
    expect(bites[0]?.share).toBeCloseTo(SP_ROWS.wanted.bite, 9);
    const duelBites = bites.slice(1);
    expect(duelBites.length).toBe(attacks.length);
    for (const b of duelBites) expect(b.share).toBeCloseTo(row.bite, 9);
    expect(elite.bountyTaken / elite.maxHp).toBeLessThanOrEqual(row.pool + 1e-9);
    expect(elite.bountyTaken / elite.maxHp).toBeCloseTo(SP_ROWS.wanted.bite + duelBites.length * row.bite, 9);
    // The gauge ran three times as fast: the first shot of the duel came about a third of an interval after the cast.
    expect((attacks[0]?.time ?? 0) - (casts[0]?.time ?? 0)).toBeLessThan(g.stats.interval / row.speed + 0.1);
  });

  it('Duel, Meow!: on a plain enemy it is only quick critical shots at that enemy, whatever else stands nearer, and ends when it dies', () => {
    const sim = waveArena(5);
    formOn(sim, 'quest_ranger');
    const g = put(sim, 0, 'r_gunner', 0);
    g.charge = -1e6;
    const sturdy = stand(sim, 120, 1e6);
    const other = stand(sim, 200, 5e5);
    const attacks = tape(sim, 'attack');
    const bites = tape(sim, 'bite');
    const ends = tape(sim, 'duelEnd');
    fire(sim, g);
    expect(g.duel?.enemy).toBe(sturdy);
    g.charge = 0;
    advance(sim, 1.5);
    expect(attacks.length).toBeGreaterThanOrEqual(2);
    for (const a of attacks) expect(a.targetUid).toBe(sturdy.uid);
    expect(other.hp).toBe(5e5);
    expect(bites).toEqual([]);
    kill(sim, g, sturdy);
    advance(sim, 0.1);
    expect(ends.map((x) => x.reason)).toEqual(['dead']);
    expect(g.duel).toBeNull();
  });

  it('Duel, Meow!: shoots its enemy from out of range, and a new wave ends the duel', () => {
    const sim = waveArena(5);
    formOn(sim, 'quest_ranger');
    const g = put(sim, 0, 'r_gunner', 0);
    g.charge = -1e6;
    const near = stand(sim, 120, 1e6);
    const attacks = tape(sim, 'attack');
    const ends = tape(sim, 'duelEnd');
    fire(sim, g);
    // It walks out of the gunner's reach: the duel still shoots it.
    moveTo(near, 2400);
    g.charge = 0;
    advance(sim, 1.2);
    expect(attacks.length).toBeGreaterThanOrEqual(1);
    expect(g.duel).not.toBeNull();
    startWave(sim, 6);
    advance(sim, 0.1);
    expect(ends.map((x) => x.reason)).toEqual(['wave']);
    expect(g.duel).toBeNull();
  });

  it('Duel, Meow!: a plain gunner (no quest done) never duels', () => {
    const sim = waveArena(4);
    gainRelic(sim, 'quest_ranger');
    const g = put(sim, 0, 'r_gunner', 0);
    g.charge = -1e6;
    const casts = tape(sim, 'spCast');
    fire(sim, g);
    expect(casts.map((c) => c.skill === 'wanted' && c.data.duel)).toEqual([0]);
    expect(g.duel).toBeNull();
  });

  it('Tap, Tap, Fridge Drop!: two cups on the weakest chilled in reach (a different one each, chill kept), then the fridge on every chilled enemy of the path and an ice burst that freezes the crowd it lands on', () => {
    const sim = waveArena(5);
    formOn(sim, 'quest_mage');
    const q = put(sim, 0, 'm_frost', 0);
    q.charge = -1e6;
    const d = q.stats.damage;
    const [near1, near2] = [stand(sim, 150, 5e8), stand(sim, 190, 8e8)] as [SimEnemy, SimEnemy];
    const far = stand(sim, 900, 1e8);
    // Not chilled: the fridge does not hit it, but its burst freezes it.
    const bystander = stand(sim, 230, 5e8);
    for (const e of [near1, near2]) applyStatus(sim, e, 'slow', 0.3, 100, null);
    applyStatus(sim, far, 'freeze', 1, 100, null);
    const casts = tape(sim, 'spCast');
    const hits = tape(sim, 'hit');
    fire(sim, q);
    expect(near1.mask & ST_SLOW).toBe(ST_SLOW);
    advance(sim, 0.55);
    advance(sim, 0.5);
    const knocks = casts.flatMap((c) => (c.skill === 'knock' ? [c.data] : []));
    expect(knocks.map((k) => [k.fall, k.part])).toEqual([[1, 'cup'], [2, 'cup'], [3, 'cupboard']]);
    // The cups: one enemy each, the one with the least health in reach first (the far one is out of reach), then the other.
    expect(knocks.slice(0, 2).map((k) => k.shards.map((s) => s.uid))).toEqual([[near1.uid], [near2.uid]]);
    expect(knocks[2]!.shards.map((s) => s.uid).sort((x, y) => x - y)).toEqual([far.uid, near1.uid, near2.uid].sort((x, y) => x - y));
    const mine = hits.filter((h) => h.unitId === 'm_frost');
    const of = (e: SimEnemy): number[] => mine.filter((h) => h.enemy.uid === e.uid).map((h) => h.amount);
    expect(of(near1)).toHaveLength(2);
    expect(of(near2)).toHaveLength(2);
    expect(of(far)).toHaveLength(1);
    // Cup 0.6 D, cupboard 1.2 x the plain 3 D (slowed) or 5 D (frozen).
    expect(of(near1)[0]).toBeCloseTo(0.6 * d, 6);
    expect(of(near2)[0]).toBeCloseTo(0.6 * d, 6);
    expect(of(near1)[1]).toBeCloseTo(1.2 * 3 * d, 6);
    expect(of(far)[0]).toBeCloseTo(1.2 * 5 * d, 6);
    expect(of(bystander)).toHaveLength(0);
    // The fridge lands on the biggest crowd (the first of the three near ones) and its burst reaches 150 px.
    expect([knocks[2]!.impactX, knocks[2]!.impactY, knocks[2]!.radius]).toEqual([near1.x, near1.y, SP_ROWS.knock.form.blast]);
    // Nobody gets the burst's freeze before the fridge hits in the picture (`land` s after the beat); the queen's own frost may freeze for 0.8 s.
    for (const e of [near1, near2, bystander]) expect(e.freezeUntil).toBeLessThan(sim.time + 1);
    advance(sim, SP_ROWS.knock.form.land);
    // Then everyone in the burst freezes for 1.5 s, chilled or not; a chilled one there keeps its slow. Out of it, the chill is spent.
    for (const e of [near1, near2, bystander]) {
      expect(e.frozen).toBe(true);
      expect(e.freezeUntil).toBeCloseTo(sim.time + SP_ROWS.knock.form.freeze, 0);
    }
    expect(near1.mask & ST_SLOW).toBe(ST_SLOW);
    expect(far.frozen).toBe(false);
    // A lone chilled enemy: both cups fall on it and the cupboard strikes it too.
    const solo = waveArena(5);
    formOn(solo, 'quest_mage');
    const sq = put(solo, 0, 'm_frost', 0);
    sq.charge = -1e6;
    const se = stand(solo, 150);
    applyStatus(solo, se, 'slow', 0.3, 100, null);
    const sh = tape(solo, 'hit');
    fire(solo, sq);
    advance(solo, 1.05);
    expect(sh.filter((h) => h.enemy.uid === se.uid && h.unitId === 'm_frost')).toHaveLength(3);
    // A plain queen would not cast for one chilled enemy.
    const plain = waveArena(5);
    gainRelic(plain, 'quest_mage');
    const pq = put(plain, 0, 'm_frost', 0);
    const pe = stand(plain, 150);
    applyStatus(plain, pe, 'slow', 0.3, 100, null);
    const pc = tape(plain, 'spCast');
    fire(plain, pq);
    expect(pc).toEqual([]);
  });

  it('Popcorn Flasks: the form flasks turn weak enemies into fish that pop 1.2 s later, each pop springs a flask to the nearest weak one, `chain` pops at most', () => {
    const sim = arena();
    formOn(sim, 'quest_trickster');
    const { flasks, chain, pop: popSec } = SP_ROWS.fish.form;
    // More weak cucumbers than a chain can use (each has 30 of a wave's 100) and one strong one that no flask may take.
    const total = chain + 4;
    const weak = Array.from({ length: total }, (_, i) => 300 + i * 6).map((at) => {
      const e = spawnEnemy(sim, 'cucumber', at, 100, false, 30);
      e.frozen = true;
      return e;
    });
    const strong = stand(sim, 305);
    const alch = put(sim, 7, 't_alch', 0);
    // Its own attacks would kill weak enemies too: keep its gun quiet so every kill is a pop.
    alch.charge = -1e6;
    const status = tape(sim, 'status');
    const pops = tape(sim, 'fishPop');
    const dies = tape(sim, 'enemyDie');
    const casts = tape(sim, 'spCast');
    fire(sim, alch);
    const cast = casts[0]?.data as SpFishData;
    expect(cast.small).toEqual([]);
    expect(cast.pop).toHaveLength(SP_ROWS.fish.form.flasks);
    expect(cast.popSeconds).toBe(SP_ROWS.fish.form.pop);
    // Two fish, nobody gone yet, the strong one untouched.
    expect(status.filter((x) => x.kind === 'fish').map((x) => x.duration)).toEqual(Array(flasks).fill(popSec));
    expect(sim.enemies.filter((e) => e.fish)).toHaveLength(flasks);
    expect(sim.enemies).toHaveLength(total + 1);
    expect(alch.kills).toBe(0);
    advance(sim, popSec + 0.1);
    expect(pops).toHaveLength(flasks);
    expect(pops.every((p) => Math.abs(p.time - (casts[0] as { time: number }).time - popSec) < 0.1)).toBe(true);
    expect(pops.every((p) => p.next !== null)).toBe(true);
    expect(dies.filter((d) => d.transmuted)).toHaveLength(flasks);
    // The new fish are other weak ones: as many as there were pops.
    expect(sim.enemies.filter((e) => e.fish).length).toBe(flasks);
    advance(sim, chain * popSec);
    expect(pops).toHaveLength(chain);
    expect(dies.filter((d) => d.transmuted)).toHaveLength(chain);
    expect(alch.kills).toBe(chain);
    // The weak ones the chain did not need are left, the strong one still stands, and nothing is a fish any more.
    expect(sim.enemies.filter((e) => e === strong || weak.includes(e))).toHaveLength(total + 1 - chain);
    expect(sim.enemies.includes(strong)).toBe(true);
    expect(weak.filter((e) => !e.dead)).toHaveLength(total - chain);
    expect(sim.enemies.some((e) => e.fish)).toBe(false);
  });

  it('Popcorn Flasks: a fish the cats knock out before its pop still springs the flask on, so the chain goes on', () => {
    const sim = arena();
    formOn(sim, 'quest_trickster');
    const { flasks, pop: popSec } = SP_ROWS.fish.form;
    // As many more weak ones as flasks: the flasks take the first half, every pop has one to spring to.
    for (let i = 0; i < flasks * 2; i++) spawnEnemy(sim, 'cucumber', 300 + i * 6, 100, false, 30).frozen = true;
    const alch = put(sim, 7, 't_alch', 0);
    alch.charge = -1e6;
    const pops = tape(sim, 'fishPop');
    fire(sim, alch);
    const fish = sim.enemies.filter((e) => e.fish);
    expect(fish).toHaveLength(flasks);
    // A cat's hit takes a fish before its pop: its kill is the cat's, and its chain still springs a flask at the pop time.
    const hit = fish[0] as SimEnemy;
    damageEnemy(sim, hit, 1e9, 'physical', null, false, null, true);
    expect(hit.dead).toBe(true);
    advance(sim, popSec + 0.1);
    expect(pops).toHaveLength(flasks);
    expect(pops.find((p) => p.x === hit.x && p.y === hit.y)?.next).not.toBeNull();
    expect(alch.kills).toBe(flasks - 1);
    advance(sim, 4 * popSec);
    // Every enemy went, none left standing.
    expect(sim.enemies).toHaveLength(0);
  });

  it('Popcorn Flasks: a chain stops when no weak enemy is left, and a pop pays the fish of its enemy', () => {
    const sim = arena();
    formOn(sim, 'quest_trickster');
    for (const at of [300, 320, 340]) spawnEnemy(sim, 'cucumber', at, 100, false, 30).frozen = true;
    const alch = put(sim, 7, 't_alch', 0);
    alch.charge = -1e6;
    const pops = tape(sim, 'fishPop');
    const fish = tape(sim, 'fish');
    fire(sim, alch);
    advance(sim, 6);
    expect(pops).toHaveLength(3);
    // Fewer weak ones than flasks: all three are fish at once, so no pop has anybody left to spring to.
    expect(pops.filter((p) => p.next === null)).toHaveLength(3);
    expect(sim.enemies).toHaveLength(0);
    const paid = fish.filter((f) => f.reason === 'kill');
    expect(paid).toHaveLength(3);
    expect(paid.every((f) => f.delta === paid[0]?.delta && f.delta > 0)).toBe(true);
    // Without the form the same cast takes them at once and pays the same fish each.
    const plain = arena();
    for (const at of [300, 320, 340]) spawnEnemy(plain, 'cucumber', at, 100, false, 30).frozen = true;
    const pa = put(plain, 7, 't_alch', 0);
    pa.charge = -1e6;
    const plainFish = tape(plain, 'fish');
    const plainPops = tape(plain, 'fishPop');
    fire(plain, pa);
    expect(plain.enemies).toHaveLength(0);
    expect(plainPops).toEqual([]);
    expect(plainFish.filter((f) => f.reason === 'kill').map((f) => f.delta)).toEqual(paid.map((f) => f.delta));
  });
});

describe('class quests: the words of the forms', () => {
  const lang = getLang();
  // setLang touches document.documentElement; give the node environment a stand-in.
  beforeAll(() => {
    (globalThis as { document?: unknown }).document ??= { documentElement: { lang: '' } };
  });
  afterAll(() => setLang(lang));
  const banned = { ko: /대상|광역|연쇄|반경|동그라미|고리|쿨타임|SP|\bact/, en: /radius|\bpx\b|\brings?\b|cooldown|\bSP\b|\btargets?\b|\bacts?\b/i } as const;

  it('name each form and give its one line with every figure from the row, in both languages', () => {
    for (const lng of ['ko', 'en'] as const) {
      setLang(lng);
      for (const q of CLASS_QUESTS) {
        const args = spFormArgs(q.skill);
        expect(args, q.skill).not.toBeNull();
        const raw = t(`sp.${q.skill}.form.desc`);
        expect(raw.replace(/\{\w+\}/g, ''), `${lng} ${q.skill}`).not.toMatch(/\d/);
        expect([...new Set(raw.match(/\{(\w+)\}/g)?.map((x) => x.slice(1, -1)))].sort(), `${lng} ${q.skill}`).toEqual(Object.keys(args ?? {}).sort());
        const plain = spTexts(q.skill);
        const form = spTexts(q.skill, true);
        expect(form.name).toBe(t(`sp.${q.skill}.form.name`));
        expect(form.name).not.toBe(plain.name);
        expect(form.desc, `${lng} ${q.skill}`).not.toMatch(/[{}]|undefined|NaN/);
        expect(`${form.name} ${form.desc}`, `${lng} ${q.skill}`).not.toMatch(banned[lng]);
      }
    }
    setLang('ko');
    // The particle after a syllable with a final consonant is 이 / 을, never 가 / 를 (스킬이, not 스킬가).
    const wrongParticle = (text: string): string[] =>
      [...text.matchAll(/([가-힣])(가|를)(?=[\s'",.!?)]|$)/g)].filter((m) => ((m[1] as string).charCodeAt(0) - 0xac00) % 28 !== 0).map((m) => m[0]);
    for (const q of CLASS_QUESTS) {
      expect(wrongParticle(t(`relic.${q.relic}.desc`)), q.relic).toEqual([]);
      expect(wrongParticle(spTexts(q.skill, true).desc), q.skill).toEqual([]);
    }
    expect(wrongParticle('그 스킬가 돼요 스킬를 써요')).toEqual(['스킬가', '스킬를'].map((w) => w.slice(1)));
    for (const q of CLASS_QUESTS) expect(spTexts(q.skill, true).desc, q.skill).toMatch(/각성하면 원래대로 돌아가요\.?$/);
    expect(spTexts('cut', true).desc).toContain('35% 이하인 일반 적');
    expect(spTexts('wanted', true).desc).toContain('5초');
    expect(spTexts('knock', true).desc).toContain('원래의 1.2배');
    expect(spTexts('knock', true).desc).toContain('1.5초 동안 꽁꽁 얼어붙어요');
    expect(spTexts('fish', true).desc).toContain('1.2초 뒤에 팝콘처럼');
    // A skill with no other form keeps its own words.
    expect(spTexts('lap', true)).toEqual(spTexts('lap'));
  });
});


