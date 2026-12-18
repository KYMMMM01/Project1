/**
 * The class quests (data/relics.ts `CLASS_QUESTS`, rules §13): a quest toy counts what its class does (kills, critical kills, kills of an
 * enemy under a magic status, skill casts). At the goal the quest is done: the class's King is owed to the board (`questGift`, placed at
 * the start of the next tick with a free cell, so a full board keeps it waiting), and every cat of that kind casts the other form of its
 * skill (`hasForm`, read by the skill handlers at the cast). Nothing here draws from a random stream.
 */
import type { RelicId, UnitId } from '../api';
import { CLASS_QUESTS, type ClassQuest } from '../data/relics';
import { placeGift } from './board';
import type { Sim } from './sim';
import { ST_MAGIC, type SimEnemy, type SimUnit } from './types';

const BY_RELIC = new Map<RelicId, ClassQuest>(CLASS_QUESTS.map((q) => [q.relic, q]));
const BIT_OF_UNIT = new Map<UnitId, number>(CLASS_QUESTS.map((q) => [q.unit, q.bit]));

export function questOf(id: RelicId): ClassQuest | null {
  return BY_RELIC.get(id) ?? null;
}

/** Does this cat cast the other form of its skill? (Its kind's quest is done. An awakened or molted cat is another kind.) */
export function hasForm(s: Sim, u: SimUnit): boolean {
  return formOf(s, u.id);
}

export function formOf(s: Sim, id: UnitId): boolean {
  const bit = BIT_OF_UNIT.get(id);
  return bit !== undefined && (s.questDone & bit) !== 0;
}

/** A kill by `killer` (not removed), from `killEnemy` while a quest toy is held. The mask is still the one the enemy died with. */
export function noteQuestKill(s: Sim, killer: SimUnit, e: SimEnemy, crit: boolean): void {
  const held = s.fx.classQuest ?? 0;
  for (let i = 0; i < CLASS_QUESTS.length; i++) {
    const q = CLASS_QUESTS[i] as ClassQuest;
    if ((held & q.bit) === 0 || (s.questDone & q.bit) !== 0 || killer.spec.classId !== q.classId) continue;
    if (q.counts === 'kill' || (q.counts === 'critKill' && crit) || (q.counts === 'magicKill' && (e.mask & ST_MAGIC) !== 0)) advance(s, i);
  }
}

/** A skill that was cast, from the skill pass while a quest toy is held. */
export function noteQuestCast(s: Sim, u: SimUnit): void {
  const held = s.fx.classQuest ?? 0;
  for (let i = 0; i < CLASS_QUESTS.length; i++) {
    const q = CLASS_QUESTS[i] as ClassQuest;
    if ((held & q.bit) === 0 || (s.questDone & q.bit) !== 0 || q.counts !== 'cast' || u.spec.classId !== q.classId) continue;
    advance(s, i);
  }
}

function advance(s: Sim, i: number): void {
  setQuestCount(s, i, (s.questCount[i] as number) + 1);
}

/** Sets the count of quest `i` (of `CLASS_QUESTS`); reaching the goal completes it. Also the debug hook's way in (`__dbg.battle.quest`). */
export function setQuestCount(s: Sim, i: number, n: number): void {
  const q = CLASS_QUESTS[i];
  if (!q || (s.questDone & q.bit) !== 0) return;
  s.questCount[i] = Math.min(n, q.goal);
  if (n < q.goal) return;
  s.questDone |= q.bit;
  s.questGift |= q.bit;
  if (s.ev.has('questDone')) s.ev.emit('questDone', { relic: q.relic, unit: q.unit });
}

/** Places the Kings that are owed, in the order of `CLASS_QUESTS`, each on the first free cell; one that finds none waits for the next tick. */
export function giveQuestCats(s: Sim): void {
  for (const q of CLASS_QUESTS) {
    if ((s.questGift & q.bit) === 0) continue;
    if (!placeGift(s, q.unit)) return;
    s.questGift &= ~q.bit;
  }
}
