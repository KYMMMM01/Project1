/**
 * The 37 toys (rules §13). Effects are data (`fx`, summed over the held relics); the few relics with
 * their own behaviour (tunnel, nine lives, shooting star, interest feeder, sardine crate...) are switched on by
 * their fx field and handled in sim/flow.ts and sim/combat.ts.
 */
import { RELIC_IDS, type BattleMode, type ClassId, type RelicDef, type RelicId, type SpSkillId, type UnitId } from '../api';
import { t } from '@/core/i18n';
import { RELIC_RARITY } from './roster';
import type { RelicFx, RelicSpec } from './types';
import './strings';

const SPECS: Record<RelicId, RelicSpec> = {
  yarn_ball: { id: 'yarn_ball', fx: { speedWarriorRanger: 0.12 }, args: { a: 12 } },
  glitter_ball: { id: 'glitter_ball', fx: { damageMagic: 0.15 }, args: { a: 15 } },
  mouse_toy: { id: 'mouse_toy', fx: { damagePhysical: 0.15 }, args: { a: 15 } },
  cardboard_box: { id: 'cardboard_box', fx: { costCut: 0.1 }, args: { a: 10 } },
  bell_collar: { id: 'bell_collar', fx: { killFish: 0.2 }, args: { a: 20 } },
  fishing_rod: { id: 'fishing_rod', fx: { rangeAll: 0.12 }, args: { a: 12 } },
  scratcher: { id: 'scratcher', fx: { defenceCut: 0.4 }, args: { a: 40 } },
  feather_wand: { id: 'feather_wand', fx: { crit: 0.1 }, args: { a: 10 } },
  cat_tower: { id: 'cat_tower', fx: { topRowRange: 0.45, topRowDamage: 0.22 }, args: { a: 45, b: 22 } },
  kneading_cushion: { id: 'kneading_cushion', fx: { sameClassNeighbourDamage: 0.22 }, args: { a: 22 } },
  cat_tunnel: { id: 'cat_tunnel', fx: { tunnel: 3 }, args: { a: 3 } },
  heating_pad: { id: 'heating_pad', fx: { slowBoost: 0.3, slowedDamage: 0.15 }, args: { a: 30, b: 15 } },
  batteries: { id: 'batteries', fx: { laserDuration: 3, laserCooldownCut: 4 }, args: { a: 3, b: 4 } },
  snack_stick: { id: 'snack_stick', fx: { jumpChance: 0.18 }, args: { a: 18 } },
  tuna_cans: { id: 'tuna_cans', fx: { waveFish: 16 }, args: { a: 16 } },
  window_perch: { id: 'window_perch', fx: { edgeSpeed: 0.18 }, args: { a: 18 } },
  purr_pillow: { id: 'purr_pillow', fx: { actPurr: 2 }, args: { a: 2 } },
  silvervine: { id: 'silvervine', fx: { critMult: 1.0 }, args: { a: 100 } },
  auto_feeder: { id: 'auto_feeder', fx: { interestPer: 10, interestCap: 8 }, args: { a: 10, b: 8 } },
  glass_marble: { id: 'glass_marble', fx: { areaScale: 0.3 }, args: { a: 30 } },
  nap_blanket: { id: 'nap_blanket', fx: { midColDamage: 0.2, midColSp: 0.5 }, args: { a: 20, b: 50 } },
  twin_bells: { id: 'twin_bells', fx: { twinChance: 0.3 }, args: { a: 30 } },
  lucky_coin: { id: 'lucky_coin', fx: { bossPurr: 2 }, args: { a: 2 } },
  sardine_crate: { id: 'sardine_crate', fx: { instantFish: 100, costCapCut: 15 }, args: { a: 100, b: 15 } },
  sunny_spot: { id: 'sunny_spot', fx: { sunCells: 3, sunSpeed: 0.1 }, args: { a: 3, b: 10 } },
  nine_lives: { id: 'nine_lives', fx: { rescue: 1 }, args: {} },
  shooting_star: { id: 'shooting_star', fx: { starEvery: 12, starTargets: 5, starHp: 0.7 }, args: { a: 12, b: 5 } },
  golden_catnip: { id: 'golden_catnip', fx: { synergyScale: 0.5 }, args: { a: 50 } },
  royal_crown: { id: 'royal_crown', fx: { royalDamage: 0.5 }, args: { a: 50 } },
  hourglass: { id: 'hourglass', fx: { bossTime: 15, spawnSlow: 0.1 }, args: { a: 15 } },
  // The class quests: `a` is the goal (`CLASS_QUESTS`). Halved by the owner on 2026-12-17 (100 / 55 / 85 / 10 before): a bot pinned to the class
  // won 3 to 18 points more with the old goals, half of the other epic start toys, and 6 to 36 with these (tests/simreport.sim.ts and docs §13).
  quest_warrior: { id: 'quest_warrior', fx: { classQuest: 1 }, args: { a: 50 } },
  quest_ranger: { id: 'quest_ranger', fx: { classQuest: 2 }, args: { a: 28 } },
  quest_mage: { id: 'quest_mage', fx: { classQuest: 4 }, args: { a: 43 } },
  quest_trickster: { id: 'quest_trickster', fx: { classQuest: 8 }, args: { a: 5 } },
  // Owner's choices of 2026-12-16 (hand estimates): the bed and the ribbon only before the first wave, retirement only at the end of acts 2 and 3
  // (`RETIRE_ACTS`). The ribbon's extra kind (`ribbonKinds`) came on 2026-12-17: with x1.5 alone a bot pinned to its class won -2 to +1 points, with it +6 to +19.
  roomy_bed: { id: 'roomy_bed', fx: { bedDamage: 0.04, bedCap: 12, summonCostUp: 0.2 }, args: { a: 4, b: 20, c: 12 } },
  purebred_ribbon: { id: 'purebred_ribbon', fx: { ribbon: 1, ribbonScale: 0.5, ribbonKinds: 1 }, args: { a: 1.5, b: 1 } },
  retirement: { id: 'retirement', fx: { retire: 1, retireLevels: 2 }, args: { a: 2 } },
};

/** What a class quest counts. */
export type QuestCount = 'kill' | 'critKill' | 'magicKill' | 'cast';

/**
 * The four class quests (owner's choice, 2026-12-14 and 15): picked only before the first wave and only with the gauge skills on. When the
 * count reaches the goal the class's King (`unit`) comes to the board, even if one stands already, and from then on every cat of that kind
 * casts the other form of its skill (sim/quests.ts `hasForm`). A cat that awakens or molts is another kind and casts as usual.
 */
export interface ClassQuest {
  readonly relic: RelicId;
  readonly classId: ClassId;
  readonly unit: UnitId;
  readonly skill: SpSkillId;
  /** `RelicFx.classQuest` of the toy. */
  readonly bit: number;
  readonly counts: QuestCount;
  readonly goal: number;
}

function quest(relic: RelicId, classId: ClassId, unit: UnitId, skill: SpSkillId, counts: QuestCount): ClassQuest {
  const spec = SPECS[relic];
  return { relic, classId, unit, skill, bit: spec.fx.classQuest ?? 0, counts, goal: spec.args.a ?? 0 };
}

export const CLASS_QUESTS: readonly ClassQuest[] = [
  // Kills by a warrior.
  quest('quest_warrior', 'warrior', 'w_samurai', 'cut', 'kill'),
  // Kills by a ranger's critical hit.
  quest('quest_ranger', 'ranger', 'r_gunner', 'wanted', 'critKill'),
  // Kills by a mage of an enemy that carries a magic status (`ST_MAGIC`: slowed, frozen, burning, poisoned, vulnerable).
  quest('quest_mage', 'mage', 'm_frost', 'knock', 'magicKill'),
  // Skills cast by a trickster.
  quest('quest_trickster', 'trickster', 't_alch', 'fish', 'cast'),
];

/** True for a class quest toy: offered only before the first wave, and only when the gauge skills are on (sim/flow.ts `offerPool`). */
export function isClassQuest(id: RelicId): boolean {
  return (SPECS[id].fx.classQuest ?? 0) > 0;
}

/** True for a toy offered only in the pick before the first wave: the class quests, the roomy bed and the purebred ribbon (sim/flow.ts `offerPool`). */
export function isStartOnly(id: RelicId): boolean {
  const fx = SPECS[id].fx;
  return (fx.classQuest ?? 0) > 0 || fx.bedDamage !== undefined || fx.ribbon !== undefined;
}

/**
 * The acts whose end-of-act pick may hold retirement (never the first, never the last pick of the run). Not act 4 (owner, 2026-12-17): there it
 * gives up only two picks, and the bots won 0 to 4 points more with it than with the toys (tests/simreport.sim.ts, SIM_ONLY=retire).
 */
export const RETIRE_ACTS: readonly number[] = [2, 3];

/** True for retirement: offered only in the stage pick at the end of one of `RETIRE_ACTS`. */
export function isRetirement(id: RelicId): boolean {
  return SPECS[id].fx.retire !== undefined;
}

/**
 * The toys the pick before the first wave draws from (`BattleInit.startPick`): the ones that set how a run is played, not a stat bonus. Its
 * cards are of one rarity (`START_RARITY_WEIGHTS`), drawn evenly inside it, and only those the player has unlocked. A rarity needs a toy
 * more than the cards of a pick for a card to be swapped. The stat toys (window perch, glass marble, sardine crate, heating pad, golden
 * catnip, toy crown) left this list (owner, 2026-12-15) and come only in the picks after an act.
 */
export const START_TOYS: readonly RelicId[] = [
  // rare
  'cat_tower', 'kneading_cushion', 'snack_stick', 'roomy_bed',
  // epic
  'cat_tunnel', 'twin_bells', 'quest_warrior', 'quest_ranger', 'quest_mage', 'quest_trickster', 'purebred_ribbon',
  // legendary
  'sunny_spot', 'nine_lives', 'shooting_star',
];

/** The modes whose runs get the pick before the first wave (`BattleInit.startPick`): the tutorial and the gold dungeon keep the shop after every stage. */
export function startPickOn(mode: BattleMode): boolean {
  return mode === 'chapter' || mode === 'daily' || mode === 'endless';
}

/** Relics that answer the trait an act introduces; the offer after the previous act favours them. */
export const COUNTER_RELICS: Readonly<Record<string, readonly RelicId[]>> = {
  armored: ['scratcher', 'glitter_ball'],
  warded: ['mouse_toy', 'yarn_ball'],
  swarm: ['glass_marble'],
  split: ['glass_marble'],
  fast: ['heating_pad', 'fishing_rod'],
  haste_aura: ['fishing_rod', 'heating_pad'],
  heal_aura: ['feather_wand', 'silvervine'],
  shield: ['yarn_ball', 'silvervine'],
  weaken: ['kneading_cushion', 'cat_tunnel'],
  hazard: ['window_perch', 'cat_tunnel'],
};

export function relicSpec(id: RelicId): RelicSpec {
  return SPECS[id];
}

function build(id: RelicId): RelicDef {
  const spec = SPECS[id];
  return {
    id,
    rarity: RELIC_RARITY[id],
    nameKey: `relic.${id}.name`,
    descText: () => t(`relic.${id}.desc`, { a: spec.args.a ?? 0, b: spec.args.b ?? 0, c: spec.args.c ?? 0 }),
  };
}

const DEFS = {} as Record<RelicId, RelicDef>;
for (const id of RELIC_IDS) DEFS[id] = build(id);

export function relicDef(id: RelicId): RelicDef {
  return DEFS[id];
}

export function allRelicDefs(): RelicDef[] {
  return RELIC_IDS.map((id) => DEFS[id]);
}

export const RELIC_FX_KEYS: readonly (keyof RelicFx)[] = Array.from(
  new Set(RELIC_IDS.flatMap((id) => Object.keys(SPECS[id].fx) as (keyof RelicFx)[])),
);
