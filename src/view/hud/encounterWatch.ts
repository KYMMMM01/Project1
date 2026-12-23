/**
 * Which moments of a real run ask for a first-encounter card (the topics themselves are chosen in encounters.ts): the first time the enemy count climbs, the first merge, an act ending,
 * special cells, a cell hazard, an enemy trait in the next wave's preview, an elite or a boss arriving, a class upgrade within
 * reach, and the run's own rules (butler level, daily challenge, endless). Hints.request ignores whatever the player has already
 * been taught, so each card comes once in a lifetime. The controls that ask for their own card (summon grade, call wave, speed,
 * purr, toys, molt, sell, awaken, the laser) do it where they live.
 */
import type { Container } from 'pixi.js';
import { CLASS_IDS, unitRarityIndex, type EnemyState } from '@/game';
import { CELL_H, CELL_W, cellCenterX, cellCenterY } from '@/game/geometry';
import type { BattleContext } from '../context';
import { unionRect } from './bubbleMath';
import type { CardTarget } from './hints';
import type { EnvImpl } from './env';
import { runTopic, spawnTopics, traitTopicsOf } from './encounters';
import type { Rect } from './layoutMath';

export interface EncounterTargets {
  /** The enemy count strip. */
  gauge: Container;
  /** The wave label and its countdown (a general-purpose point for rules that have no control of their own). */
  waveLabel: CardTarget;
  previewLayer: Container;
  /** The elite / boss strip: where it rests (it rises into place, and its countdown is drawn over the wave's, outside the strip). */
  boss: CardTarget;
  chips: Container;
}

/** The scene-space rectangle holding the board's `cells` (what a card about cats or special cells lights), or null for none. */
export function cellsRect(ctx: BattleContext, cells: readonly number[]): Rect | null {
  let box: Rect | null = null;
  for (const c of cells) {
    const at = { x: ctx.toSceneX(cellCenterX(c)) - CELL_W / 2, y: ctx.toSceneY(cellCenterY(c)) - CELL_H / 2, w: CELL_W, h: CELL_H };
    box = box ? unionRect(box, at) : at;
  }
  return box;
}

export function watchEncounters(env: EnvImpl, at: EncounterTargets): void {
  const b = env.battle;
  const ask = env.hints;

  const rule = runTopic(b.init.mode, b.init.stake);
  if (rule) ask.request(rule, at.waveLabel);

  env.on(b.events, 'danger', ({ level }) => {
    if (level >= 1) ask.request('lose_gauge', at.gauge);
  });
  env.on(b.events, 'merge', () => ask.request('classes', at.chips));
  env.on(b.events, 'actClear', () => ask.request('acts', at.waveLabel));
  // The cells under the hazard when the card comes up, or the ones that were warned of while none lies on the board.
  env.on(b.events, 'hazardWarn', ({ cells }) => {
    const warned = [...cells];
    ask.request('hazards', () => cellsRect(env.ctx, b.hazards.length > 0 ? b.hazards.map((h) => h.cell) : warned));
  });
  env.on(b.events, 'waveStart', ({ wave }) => {
    if (b.sunbeams.length > 0) ask.request('sun', () => cellsRect(env.ctx, b.sunbeams));
    for (const topic of traitTopicsOf(b.previewWave().map((e) => e.enemy))) ask.request(topic, at.previewLayer);
    // A class upgrade is within reach: the sheet that sells it is behind a chip.
    if (wave >= 3) {
      let cheapest = -1;
      for (const c of CLASS_IDS) {
        const cost = b.classUpgradeCost(c);
        if (cost >= 0 && (cheapest < 0 || cost < cheapest)) cheapest = cost;
      }
      if (cheapest >= 0 && b.fish >= cheapest) ask.request('class_upgrade', at.chips);
    }
  });
  // The first king on the board: the card lights the cat's cell, once its sticker has popped in.
  const king = (): void => {
    for (const u of b.units) {
      if (!u || unitRarityIndex(u.id) !== 3) continue;
      // A cat the field has not drawn yet is nothing to point at.
      if (!env.ctx.unitView(u.uid)) return;
      const uid = u.uid;
      const stands = (): Rect | null => cellsRect(env.ctx, b.units.flatMap((x, cell) => (x?.uid === uid ? [cell] : [])));
      // The card is about the cat that has just arrived, and the player can act on it now: it does not wait behind the others. The tutorial run
      // has a lesson of its own for it (a skipped one does not).
      if (!env.lessonOn('awaken')) ask.request('awaken', stands, false, true);
      return;
    }
  };
  for (const type of ['summon', 'merge', 'molt'] as const) env.on(b.events, type, () => env.ctx.ui.call(0.9, king));
  env.on(b.events, 'enemySpawn', ({ enemy }: { enemy: EnemyState }) => {
    // The elite or boss of the wave: the rule first, then the boss's own trick. The first card goes to the front of the line. (The simulation
    // names it `battle.boss` only after this event, so it is told apart by what it is.)
    spawnTopics(enemy.id, b.waveKind).forEach((topic, i) => ask.request(topic, at.boss, false, i === 0));
  });
}
