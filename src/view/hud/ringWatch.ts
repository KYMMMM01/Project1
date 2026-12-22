/**
 * The first skill ring that is nearly full, outside the tutorial's own lesson (docs/qa/directive_2026-10-13_skills_build.md, decision 29): the moment a
 * normal run (or a tutorial that was skipped) asks the first-encounter scheduler for the card of the topic `sp_skill`, which says what the ring beside the cat
 * is for. The card is the existing one (src/view/hud/hints.ts): the topic's title and teaching line, "got it" and "more in the guidebook", it holds the
 * battle while it is read, and it comes once in a lifetime. It lights the ring itself, cut from the field's maths (ringSpot.ts `ringBox`) as the lesson's window is.
 *
 * Only a battle that plays with skills (`BattleApi.spOn`, a saved run keeps the setting it started with) ever asks, so with skills off nothing here does
 * anything. In the tutorial run the lesson of the same topic (tutorialScript.ts) teaches it and `Hints.only` keeps the card away.
 */
import type { EnvImpl } from './env';
import type { Rect } from './layoutMath';
import { nearRingCell, ringBox } from './ringSpot';

/** Seconds between two looks at the board (the ring takes whole seconds to fill; the card waits for a calm moment by itself). */
export const RING_WATCH_EVERY = 0.25;

/** The topic of the card. */
export const RING_TOPIC = 'sp_skill';

export class RingWatch {
  private clock = 0;

  constructor(private readonly env: EnvImpl) {}

  update(dt: number): void {
    const { battle, hints, ctx } = this.env;
    if (!battle.spOn || hints.has(RING_TOPIC)) return;
    this.clock -= dt;
    if (this.clock > 0) return;
    this.clock = RING_WATCH_EVERY;
    const cell = nearRingCell(battle.units);
    const unit = cell >= 0 ? battle.units[cell] : null;
    // A cat the field has not drawn yet is nothing to point at.
    if (!unit || !ctx.unitView(unit.uid)) return;
    // A request that is already waiting or on screen is ignored by the scheduler, and so is one for a topic the player has been taught.
    hints.request(RING_TOPIC, () => this.ringOf(unit.uid));
  }

  /** Where the ring of the cat `uid` lies in scene space now, or null once the cat is gone. */
  private ringOf(uid: number): Rect | null {
    const { battle, ctx } = this.env;
    const cell = battle.units.findIndex((u) => u?.uid === uid);
    if (cell < 0) return null;
    const f = ringBox(cell);
    return { x: ctx.toSceneX(f.x), y: ctx.toSceneY(f.y), w: f.w, h: f.h };
  }
}
