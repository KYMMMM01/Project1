/**
 * The three toys of stage 3 (owner's choices 2026-12-16, numbers are hand estimates): the roomy bed and the purebred ribbon, offered only before
 * the first wave, and retirement, offered only at the end of acts 2 and 3, never in a run's last pick. See data/relics.ts and sim/flow.ts `offerPool`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setLang, t } from '@/core/i18n';
import { CLASS_IDS, type ClassId, type RelicId } from '@/game/api';
import { CELL_COUNT } from '@/game/geometry';
import { RETIRE_ACTS, START_TOYS, isStartOnly, relicDef, relicSpec } from '@/game/data/relics';
import { RELIC_RARITY, UNIT_GRID } from '@/game/data/roster';
import { SUMMON_BASE } from '@/game/data/balance';
import { awakenable, refresh } from '@/game/sim/board';
import { createBattle } from '@/game/sim/create';
import { gainRelic, offerPool } from '@/game/sim/flow';
import { playRun } from '@/game/sim/runner';
import type { Sim } from '@/game/sim/sim';
import { SIM_VERSION } from '@/game/sim/snapshot';
import { advance, initOf, newSim, put, record, rich, slay } from './simHelpers';
import { startWave } from '@/game/sim/flow';
import { fingerprintRun } from './spHelpers';

beforeAll(() => {
  // setLang touches document.documentElement; give the node environment a stand-in.
  (globalThis as { document?: unknown }).document = { documentElement: { lang: '' } };
  setLang('ko');
});
afterAll(() => {
  setLang('ko');
  delete (globalThis as { document?: unknown }).document;
});

const pool = (...ids: RelicId[]) => ({ unitLevels: {}, training: {}, relicPool: ids });
const offered = (sim: Sim): RelicId[] => (sim.pending?.kind === 'relic' ? sim.pending.options.slice() : []);

/** The end of act `act` (its last wave's boss falls): the stage pick opens (or the wave goes on). */
function clearAct(sim: Sim, act: number): void {
  advance(sim, 3.05);
  sim.spawnIds.length = 0;
  sim.spawnTimes.length = 0;
  sim.spawnIdx = 0;
  startWave(sim, act * 4);
  sim.spawnIds.length = 0;
  sim.spawnTimes.length = 0;
  sim.spawnIdx = 0;
  advance(sim, 1.1);
  slay(sim);
  advance(sim, 1.3);
}

/** A board of the four ranks that count (rare to legendary) of each class in `classes`: tier 3 for each. */
function fullClasses(sim: Sim, classes: readonly ClassId[]): void {
  let cell = 0;
  for (const c of classes) for (let r = 1; r <= 4; r++) put(sim, cell++, UNIT_GRID[c][r] as never);
}

describe('the roomy bed', () => {
  it('is a rare toy of the start pick: 4 percent damage per empty tile, at most 12 tiles, summoning 20 percent dearer', () => {
    expect(relicSpec('roomy_bed').fx).toEqual({ bedDamage: 0.04, bedCap: 12, summonCostUp: 0.2 });
    expect(RELIC_RARITY.roomy_bed).toBe('rare');
    expect(START_TOYS).toContain('roomy_bed');
    expect(isStartOnly('roomy_bed')).toBe(true);
  });

  it('gives every cat 4 percent damage for each empty tile, counting at most 12', () => {
    const sim = newSim();
    const cat = put(sim, 0, 'w_paw');
    const base = cat.stats.damage;
    expect(sim.roomyBedBonus()).toBe(0);
    gainRelic(sim, 'roomy_bed');
    // 24 empty tiles: the cap, +48 percent.
    expect(sim.roomyBedBonus()).toBeCloseTo(0.48, 9);
    expect(cat.stats.damage / base).toBeCloseTo(1.48, 9);
    // 12 empty tiles are still at the cap, 11 are not.
    for (let c = 1; c < CELL_COUNT - 12; c++) put(sim, c, 'w_paw');
    expect(sim.units.filter((u) => u === null)).toHaveLength(12);
    expect(sim.roomyBedBonus()).toBeCloseTo(0.48, 9);
    put(sim, CELL_COUNT - 12, 'w_paw');
    expect(sim.roomyBedBonus()).toBeCloseTo(0.44, 9);
    expect(cat.stats.damage / base).toBeCloseTo(1.44, 9);
    // A full board: none. Selling brings it back at once.
    for (let c = CELL_COUNT - 11; c < CELL_COUNT; c++) put(sim, c, 'w_paw');
    expect(sim.roomyBedBonus()).toBe(0);
    expect(cat.stats.damage / base).toBeCloseTo(1, 9);
    rich(sim);
    expect(sim.sell(CELL_COUNT - 1)).toBeNull();
    expect(sim.roomyBedBonus()).toBeCloseTo(0.04, 9);
    expect(cat.stats.damage / base).toBeCloseTo(1.04, 9);
  });

  it('makes summoning a fifth dearer, added to what a cheaper toy takes off', () => {
    const plain = newSim();
    const bed = newSim();
    gainRelic(bed, 'roomy_bed');
    expect(plain.summonCost()).toBe(SUMMON_BASE);
    expect(bed.summonCost()).toBe(Math.ceil(SUMMON_BASE * 1.2 - 1e-9));
    gainRelic(bed, 'cardboard_box');
    expect(bed.summonCost()).toBe(Math.ceil(SUMMON_BASE * 1.1 - 1e-9));
  });
});

describe('where each toy is offered', () => {
  it('puts the bed and the ribbon in the start pick only, and retirement in the stage pick of acts 2 and 3 only', () => {
    const sim = newSim();
    expect(RETIRE_ACTS).toEqual([2, 3]);
    const start = offerPool(sim, 'start');
    expect(start).toContain('roomy_bed');
    expect(start).toContain('purebred_ribbon');
    expect(start).not.toContain('retirement');
    for (const act of [0, 1, 4, 5, 6]) {
      const stage = offerPool(sim, 'stage', act);
      for (const id of ['roomy_bed', 'purebred_ribbon', 'retirement'] as const) expect(stage, `${id} act ${act}`).not.toContain(id);
    }
    for (const act of RETIRE_ACTS) {
      const stage = offerPool(sim, 'stage', act);
      expect(stage, `act ${act}`).toContain('retirement');
      expect(stage).not.toContain('roomy_bed');
      expect(stage).not.toContain('purebred_ribbon');
    }
    const capsule = offerPool(sim, 'capsule', 3);
    for (const id of ['roomy_bed', 'purebred_ribbon', 'retirement'] as const) expect(capsule).not.toContain(id);
    expect(START_TOYS).not.toContain('retirement');
  });

  it('really opens in the stage pick at the end of acts 2 and 3, and not of act 1 or 4', () => {
    for (const act of [1, 2, 3, 4]) {
      const sim = newSim({ loadout: pool('retirement', 'cat_tower', 'kneading_cushion') });
      clearAct(sim, act);
      expect(offered(sim).includes('retirement'), `act ${act}`).toBe(RETIRE_ACTS.includes(act));
    }
  });

  it('leaves retirement out of the daily act 3 pick, the daily run\'s last (it would give up nothing), and keeps it in the chapter and endless', () => {
    const daily = newSim({ mode: 'daily', chapter: 2 });
    expect(daily.totalWaves).toBe(16);
    expect(offerPool(daily, 'stage', 2)).toContain('retirement');
    expect(offerPool(daily, 'stage', 3)).not.toContain('retirement');
    expect(offerPool(newSim(), 'stage', 3)).toContain('retirement');
    const endless = newSim({ mode: 'endless', chapter: 2 });
    for (const act of RETIRE_ACTS) expect(offerPool(endless, 'stage', act), `endless act ${act}`).toContain('retirement');
  });

  it('draws the bed and the ribbon in the start pick', () => {
    const bed = newSim({ startPick: true, loadout: pool('roomy_bed', 'cat_tower', 'snack_stick') });
    expect(offered(bed).sort()).toEqual(['cat_tower', 'roomy_bed', 'snack_stick']);
    const ribbon = newSim({ startPick: true, loadout: pool('purebred_ribbon', 'cat_tunnel', 'twin_bells') });
    expect(offered(ribbon).sort()).toEqual(['cat_tunnel', 'purebred_ribbon', 'twin_bells']);
  });
});

describe('retirement', () => {
  function atEndOfAct(over: Parameters<typeof newSim>[0] = {}, act = 2): Sim {
    const sim = newSim({ startPick: true, loadout: pool('retirement', 'cat_tower', 'kneading_cushion', 'snack_stick', 'window_perch', 'glass_marble', 'roomy_bed'), ...over });
    // The start pick holds the rare toys (the bed among them, never retirement): take one.
    expect(offered(sim)).not.toContain('retirement');
    expect(sim.pickRelic(0)).toBeNull();
    clearAct(sim, act);
    return sim;
  }

  it('gives up every toy pick left and raises every class two levels, at most to the last', () => {
    const sim = atEndOfAct();
    sim.classLevels.splice(0, 4, 0, 4, 5, 1);
    const options = offered(sim);
    expect(options).toContain('retirement');
    const ups = record(sim, 'upgrade');
    expect(sim.retired()).toBe(false);
    expect(sim.pickRelic(options.indexOf('retirement'))).toBeNull();
    expect([...sim.classLevels]).toEqual([2, 5, 5, 3]);
    expect(CLASS_IDS.map((c) => sim.classUpgradeLevel(c))).toEqual([2, 5, 5, 3]);
    expect(ups.map((e) => [e.kind, e.level])).toEqual([['class', 2], ['class', 5], ['class', 3]]);
    expect(sim.retired()).toBe(true);
    expect(sim.pending).toBeNull();
    expect(sim.phase).toBe('wave');
  });

  it('ends the rest of a toy box offer, and every offer after it', () => {
    const sim = atEndOfAct({ modifiers: ['toy_box'] });
    expect(sim.pending).toMatchObject({ kind: 'relic', picksLeft: 2 });
    const options = offered(sim);
    expect(sim.pickRelic(options.indexOf('retirement'))).toBeNull();
    expect(sim.pending).toBeNull();
    expect(sim.phase).toBe('wave');
    expect(offerPool(sim, 'stage', 3)).toEqual([]);
    expect(offerPool(sim, 'start')).toEqual([]);
    expect(offerPool(sim, 'capsule', 3)).toEqual([]);
    clearAct(sim, 3);
    expect(sim.pending).toBeNull();
    clearAct(sim, 4);
    expect(sim.pending).toBeNull();
    expect(sim.relics.filter((r) => r === 'retirement')).toHaveLength(1);
  });

  it('is kept by a save', () => {
    const sim = atEndOfAct();
    sim.pickRelic(offered(sim).indexOf('retirement'));
    advance(sim, 3.05);
    const snap = sim.snapshot();
    expect(snap).not.toBeNull();
    const copy = createBattle(initOf({ startPick: true, loadout: pool('retirement', 'cat_tower', 'kneading_cushion', 'snack_stick', 'window_perch', 'glass_marble', 'roomy_bed') }), snap!) as Sim;
    expect(copy.retired()).toBe(true);
    expect([...copy.classLevels]).toEqual([...sim.classLevels]);
    expect(offerPool(copy, 'stage', 3)).toEqual([]);
  });
});

describe('the purebred ribbon', () => {
  const pick = (over: Parameters<typeof newSim>[0] = {}): Sim => newSim({ startPick: true, loadout: pool('purebred_ribbon', 'cat_tunnel', 'twin_bells'), ...over });

  it('needs the class in the pick command, one the run allows', () => {
    const sim = pick();
    const at = offered(sim).indexOf('purebred_ribbon');
    expect(sim.ribbonChoices()).toEqual(CLASS_IDS);
    expect(sim.pickRelic(at)).toBe('not_available');
    expect(sim.pending).not.toBeNull();
    expect(sim.ribbonClass()).toBeNull();
    expect(sim.pickRelic(at, { cls: 'mage' })).toBeNull();
    expect(sim.ribbonClass()).toBe('mage');
    expect(sim.pending).toBeNull();
    const daily = pick({ mode: 'daily', modifiers: ['no_rangers'] });
    expect(daily.ribbonChoices()).toEqual(['warrior', 'mage', 'trickster']);
    const dat = offered(daily).indexOf('purebred_ribbon');
    expect(daily.pickRelic(dat, { cls: 'ranger' })).toBe('not_available');
    expect(daily.pickRelic(dat, { cls: 'trickster' })).toBeNull();
  });

  it('multiplies every synergy number of its class by 1.5 and switches the other classes off, abilities too', () => {
    const sim = newSim();
    fullClasses(sim, ['warrior', 'mage']);
    expect([sim.synergyTier('warrior'), sim.synergyTier('mage')]).toEqual([3, 3]);
    expect(sim.special[0]).toBe(1);
    expect(sim.special[2]).toBe(1);
    const mage = sim.units[4] ?? null;
    const before = mage?.stats.damage ?? 0;
    gainRelic(sim, 'purebred_ribbon', 'warrior');
    expect(sim.ribbonClass()).toBe('warrior');
    expect(CLASS_IDS.map((c) => sim.synergyScale(c))).toEqual([1.5, 0, 0, 0]);
    // Warriors: every field of tier 3 times 1.5, the ability still on.
    const w = sim.tierData[0]!;
    expect(w.damage).toBeCloseTo(0.65 * 1.5, 9);
    expect(w.armorIgnore).toBeCloseTo(0.3 * 1.5, 9);
    expect(sim.synergyTier('warrior')).toBe(3);
    expect(sim.special[0]).toBe(1);
    // Mages: no tier, no numbers, no ability; their cats are 1.65 times weaker than with it.
    const m = sim.tierData[2]!;
    expect([m.damage, m.statusMult]).toEqual([0, 0]);
    expect(sim.synergyTier('mage')).toBe(0);
    expect(sim.special[2]).toBe(0);
    expect(sim.classDistinct('mage')).toBe(4);
    expect((sim.units[4]?.stats.damage ?? 0) / before).toBeCloseTo(1 / 1.65, 9);
    // The other classes' side effects are gone from every cat too (armour ignore is the warriors' alone now).
    expect(sim.units[4]?.armorIgnore).toBeCloseTo(0.3 * 1.5, 9);
    expect(sim.units[4]?.statusMult).toBe(1);
  });

  it('counts one kind more for its class once a cat of it counts: the four-kind step and its ability on at three kinds', () => {
    expect(relicSpec('purebred_ribbon').fx).toEqual({ ribbon: 1, ribbonScale: 0.5, ribbonKinds: 1 });
    const sim = newSim();
    gainRelic(sim, 'purebred_ribbon', 'warrior');
    refresh(sim);
    // No warrior counts yet (rank 0 never does): no extra kind either.
    put(sim, 0, UNIT_GRID.warrior[0] as never);
    expect([sim.classDistinct('warrior'), sim.synergyTier('warrior')]).toEqual([0, 0]);
    put(sim, 1, UNIT_GRID.warrior[1] as never);
    expect([sim.classDistinct('warrior'), sim.synergyTier('warrior')]).toEqual([2, 1]);
    put(sim, 2, UNIT_GRID.warrior[2] as never);
    put(sim, 3, UNIT_GRID.warrior[3] as never);
    expect([sim.classDistinct('warrior'), sim.synergyTier('warrior')]).toEqual([4, 3]);
    expect(sim.special[0]).toBe(1);
    // Another class's cats count as they stand, and their synergy stays off.
    put(sim, 4, UNIT_GRID.mage[1] as never);
    put(sim, 5, UNIT_GRID.mage[2] as never);
    expect([sim.classDistinct('mage'), sim.synergyTier('mage')]).toEqual([2, 0]);
  });

  it('multiplies with the golden catnip, and does not stop a switched off class from awakening', () => {
    const sim = newSim();
    fullClasses(sim, ['warrior', 'mage']);
    gainRelic(sim, 'golden_catnip');
    gainRelic(sim, 'purebred_ribbon', 'warrior');
    expect(sim.synergyScale('warrior')).toBeCloseTo(1.5 * 1.5, 9);
    expect(sim.tierData[0]!.damage).toBeCloseTo(0.65 * 2.25, 9);
    expect(sim.synergyScale('mage')).toBe(0);
    // The mages stand in cells 4 to 7, their ranks 1 to 4 (epic is 2, legendary 3).
    const legendary = 4 + 2;
    expect(sim.units[legendary]?.rarityIndex).toBe(3);
    expect(awakenable(sim, legendary)).toBeNull();
  });

  it('changes nothing for a ribbon given without a class, and a swap to another class is impossible once picked', () => {
    const sim = newSim();
    fullClasses(sim, ['warrior', 'mage']);
    gainRelic(sim, 'purebred_ribbon');
    expect(sim.ribbonClass()).toBeNull();
    expect(CLASS_IDS.map((c) => sim.synergyScale(c))).toEqual([1, 1, 1, 1]);
    refresh(sim);
    expect(sim.synergyTier('mage')).toBe(3);
  });

  it('is kept by a save', () => {
    const over = { startPick: true, loadout: pool('purebred_ribbon', 'cat_tunnel', 'twin_bells') } as const;
    const sim = newSim(over);
    expect(sim.pickRelic(offered(sim).indexOf('purebred_ribbon'), { cls: 'trickster' })).toBeNull();
    advance(sim, 3.05);
    const snap = sim.snapshot()!;
    expect(snap.simVersion).toBe(SIM_VERSION);
    const copy = createBattle(initOf(over), snap) as Sim;
    expect(copy.ribbonClass()).toBe('trickster');
    expect(CLASS_IDS.map((c) => copy.synergyScale(c))).toEqual([0, 0, 0, 1.5]);
  });
});

describe('the three toys in a run', () => {
  it('are kept by the save of a run that holds all of them', () => {
    const over = { startPick: true } as const;
    const sim = newSim(over);
    expect(sim.pickRelic(0)).toBeNull();
    gainRelic(sim, 'roomy_bed');
    gainRelic(sim, 'purebred_ribbon', 'ranger');
    advance(sim, 3.05);
    const copy = createBattle(initOf(over), sim.snapshot()!) as Sim;
    expect(copy.relics).toEqual(sim.relics);
    expect(copy.ribbonClass()).toBe('ranger');
    expect(copy.summonCost()).toBe(sim.summonCost());
    expect(copy.roomyBedBonus()).toBe(sim.roomyBedBonus());
  });

  it('play the same twice from the same seed, with the bots choosing the ribbon class themselves', () => {
    for (const id of ['roomy_bed', 'purebred_ribbon', 'retirement'] as const) {
      const init = initOf({ startPick: true, seed: 77, loadout: pool(id, 'cat_tower', 'snack_stick', 'kneading_cushion', 'cat_tunnel', 'twin_bells', 'heating_pad', 'sardine_crate') });
      for (const policy of ['random', 'merge', 'synergy'] as const) {
        const a = fingerprintRun(init, policy, { maxSeconds: 240 });
        const b = fingerprintRun(init, policy, { maxSeconds: 240 });
        expect(b, `${id} ${policy}`).toEqual(a);
      }
    }
  });

  it('let a bot play with each of them (a smoke, not a measurement)', () => {
    for (const [id, cls] of [['roomy_bed'], ['purebred_ribbon', 'mage'], ['retirement']] as const) {
      const r = playRun(initOf({ seed: 5 }), 'synergy', { maxSeconds: 200, toy: { id, wave: 1, cls } });
      expect(r.wave, id).toBeGreaterThan(1);
    }
  });

  it('has a name and a text in both languages, with the numbers the data gives', () => {
    for (const l of ['ko', 'en'] as const) {
      setLang(l);
      for (const id of ['roomy_bed', 'purebred_ribbon', 'retirement'] as const) {
        const text = relicDef(id).descText();
        expect(text, `${id} ${l}`).not.toMatch(/[{}]|undefined|NaN/);
        const a = relicSpec(id).args;
        for (const v of [a.a, a.b, a.c]) if (v !== undefined) expect(text).toContain(String(v));
      }
    }
    setLang('ko');
    expect(['roomy_bed', 'purebred_ribbon', 'retirement'].map((id) => t(relicDef(id as RelicId).nameKey))).toEqual(['넓은 방석', '순종 리본', '은퇴 선언']);
  });
});
