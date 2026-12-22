/**
 * First-encounter lessons: the card that explains a thing the first time the player meets it in a real run. A card is shown at
 * most once per player (taught when it is dismissed, or when the player does the thing it is about), never while a popup, a drag,
 * a staged banner or a tutorial lesson is going on, never two at once, and it holds the battle still while the player reads. The screen dims
 * round what the card is about (LessonBubble.ts), and the lit window follows it until it has come to rest (spotMath.ts `SpotSettle`).
 * A refused command is explained next to the control that was pressed, as one of the battle's information bubbles (src/view/info.ts).
 */
import type { Container } from 'pixi.js';
import { t } from '@/core/i18n';
import type { GuideProgress } from '@/guide';
import { topicTeach, topicTitle } from '@/guide';
import { info } from '../info';
import type { Weighted } from './bubbleMath';
import type { HintBubble } from './HintBubble';
import type { BubbleSpec, LessonBubble } from './LessonBubble';
import type { Rect } from './layoutMath';
import type { HintId } from './policy';
import { MEASURE_EVERY, NO_SPOT, shift, SpotSettle, STILL } from './spotMath';

/** A refusal is a sentence, not a lesson: it leaves sooner than an enemy's card. */
export const EXPLAIN_FOR = 2.6;
/** Quiet time between two cards so they never pile up at the start of a run. */
const GAP = 7;
const CARD_W = 640;
const CARD_TILE = 120;

/**
 * What a card is about: a thing on screen, or (for cells, a ring, a pair of cats) a question put to the board each time: where is it now, in
 * scene space, or null when it is not there.
 */
export type CardTarget = Container | (() => Rect | null);

interface Pending {
  id: HintId;
  target: CardTarget;
  /** Points at a button of the selection bar: shown only while a cat is selected (every other card waits for the selection to close). */
  onSelection: boolean;
}

/** The card of a first-encounter topic, lighting `target` (a rectangle in scene space) and keeping off `avoid`. */
export function encounterCard(id: HintId, target: Rect, avoid: readonly Weighted[]): BubbleSpec {
  return {
    topic: id,
    title: topicTitle(id),
    text: topicTeach(id),
    target,
    avoid,
    lit: true,
    width: CARD_W,
    tile: CARD_TILE,
    buttons: [
      { label: t('guide.card.got'), style: 'primary', width: 220 },
      { label: t('guide.card.more'), style: 'neutral', width: 0 },
    ],
  };
}

/** What the HUD lends the lessons: the bubbles to draw with (the card, and the info bubble for measuring what a card points at). */
export interface HintHost {
  bubble: HintBubble;
  card: LessonBubble;
  /** What a card beside its target keeps off (the HUD's list for its bubbles). */
  keep(): readonly Weighted[];
  /** Holds the battle still until the returned function is called. */
  hold(): () => void;
  /** Open the guidebook on a topic (the card's "more" button). */
  openGuide(id: HintId): void;
}

/**
 * A bubble that is in a card's way: one the player opened (the answer to a tap) while a card waits or is up. A lesson's own sticky line (the
 * laser guide's "press the button", which waits for the player for as long as it takes) is not: it goes quiet by itself when a card comes up,
 * and a card that waited for it would never come (the first elite and boss of a run were starved by it).
 */
export function bubbleInTheWay(visible: boolean, sticky: boolean): boolean {
  return visible && !sticky;
}

/** True when the container and every ancestor are shown and it has something to point at. */
export function onScreen(c: Container): boolean {
  if (c.destroyed) return false;
  for (let p: Container | null = c; p; p = p.parent) if (!p.visible || p.alpha <= 0) return false;
  const b = c.getLocalBounds();
  return b.width > 0 && b.height > 0;
}

/** A target that will never be on screen again. */
function gone(target: CardTarget): boolean {
  return typeof target !== 'function' && target.destroyed;
}

export class Hints {
  private readonly queue: Pending[] = [];
  private host: HintHost | null = null;
  private quiet = 0;
  private holdoff = 0;
  private live: Pending | null = null;
  private release: (() => void) | null = null;
  /** The card on screen: what it was last laid against, the measure of where its target is, and the time to the next look. */
  private shown: Rect = NO_SPOT;
  private readonly settle = new SpotSettle();
  private measure = 0;
  /**
   * While set, only these topics may ask for a card (the tutorial run teaches the rest itself). The filter ends the
   * moment the lessons do: a player who skips them mid-run gets every card from then on, in that same run. A lesson that is given up on
   * (`giveUp`) hands its topic back to the cards, so a topic is never left with neither.
   */
  only: Set<HintId> | null = null;

  constructor(private readonly progress: GuideProgress) {}

  has(id: HintId): boolean {
    return this.progress.isSeen(id);
  }

  /** A card is on screen (and holding the battle still). */
  get holding(): boolean {
    return this.live !== null;
  }

  /** The topic of the card on screen, or null. */
  get liveId(): HintId | null {
    return this.live?.id ?? null;
  }

  /** The HUD (re)built its parts: draw with these bubbles from now on, or with none (null) while they are gone. */
  bind(host: HintHost | null): void {
    this.interrupt();
    this.host = host;
  }

  /**
   * Ask for a card on `target`; ignored when the player has been taught it or it is already waiting. `first`
   * puts it at the front of the queue and sends a card that is up right now back to wait its turn.
   */
  request(id: HintId, target: CardTarget, onSelection = false, first = false): void {
    if (this.only && !this.progress.skipped && !this.only.has(id)) return;
    if (this.progress.isSeen(id) || this.queue.some((q) => q.id === id) || this.live?.id === id) return;
    if (!first) {
      this.queue.push({ id, target, onSelection });
      return;
    }
    if (this.live && !this.live.onSelection) this.interrupt();
    this.queue.unshift({ id, target, onSelection });
  }

  /** The tutorial gave up on the lesson of `id` (the player ignored it, or its moment passed): the topic may ask for its card from now on. */
  giveUp(id: HintId): void {
    this.only?.add(id);
  }

  /** The player did what the lesson is about: it is done for good, on screen or waiting. */
  used(id: HintId): void {
    const at = this.queue.findIndex((q) => q.id === id);
    if (at >= 0) this.queue.splice(at, 1);
    if (this.live?.id === id) this.close();
    this.progress.markTaught(id);
  }

  /** A banner or caption is about to take the top of the screen: no card comes up (or stays) for `seconds`. */
  hold(seconds: number): void {
    this.holdoff = Math.max(this.holdoff, seconds);
    info.close();
    if (this.live && !this.live.onSelection) this.interrupt();
  }

  /** Tell the player why a command was refused, next to the control they pressed. False when there is no bubble to do it with. */
  explain(target: Container, text: string): boolean {
    const host = this.host;
    if (!host || !onScreen(target)) return false;
    if (this.live) this.interrupt();
    return info.show(target, target, { text }, { seconds: EXPLAIN_FOR, prefer: 'above' });
  }

  /** Drop everything still waiting (the target is gone, the screen changed). */
  clear(): void {
    this.queue.length = 0;
  }

  update(dt: number, allowed: boolean, selecting: boolean): void {
    if (!allowed && info.key !== null) info.close();
    if (this.holdoff > 0) this.holdoff -= dt;
    if (this.live) {
      // An information bubble (an enemy card the player pressed) is the answer to a tap: the lesson steps aside for it.
      if (!allowed || bubbleInTheWay(info.visible, info.sticky) || this.live.onSelection !== selecting || gone(this.live.target)) this.interrupt();
      else this.follow(dt, this.live);
      return;
    }
    if (this.quiet > 0) this.quiet -= dt;
    if (!allowed || !this.progress.ready || this.quiet > 0 || this.holdoff > 0 || bubbleInTheWay(info.visible, info.sticky) || !this.host) return;
    const at = this.queue.findIndex((q) => q.onSelection === selecting);
    const next = at >= 0 ? this.queue.splice(at, 1)[0] : undefined;
    if (!next) return;
    // A card must point at something the player can see (a part not revealed yet is silently dropped).
    const rect = this.rectOf(this.host, next.target);
    if (!rect || this.progress.isSeen(next.id)) return;
    this.open(this.host, next, rect);
  }

  private rectOf(host: HintHost, target: CardTarget): Rect | null {
    if (typeof target === 'function') return target();
    return onScreen(target) ? host.bubble.boundsOf(target) : null;
  }

  private open(host: HintHost, hint: Pending, rect: Rect): void {
    info.close();
    this.settle.reset();
    this.measure = 0;
    this.lay(host, hint, rect, true);
    this.release = host.hold();
    this.live = hint;
  }

  /** The card and its window for `rect`; `pop` false moves a card that is already up. */
  private lay(host: HintHost, hint: Pending, rect: Rect, pop: boolean): void {
    this.shown = rect;
    host.card.show(
      encounterCard(hint.id, rect, host.keep()),
      (i) => {
        const more = i === 1;
        this.progress.markTaught(hint.id);
        this.close();
        if (more) host.openGuide(hint.id);
      },
      pop,
    );
  }

  /**
   * The target of the card on screen, a few times a second: the lit window follows it (nothing is drawn while it stands), and the card moves
   * once it has come to rest elsewhere (a control or a cat that was still popping in).
   */
  private follow(dt: number, hint: Pending): void {
    this.measure -= dt;
    const host = this.host;
    if (this.measure > 0 || !host) return;
    this.measure = MEASURE_EVERY;
    const rect = this.rectOf(host, hint.target) ?? NO_SPOT;
    const plan = this.settle.step(rect);
    if (plan === 'keep') return;
    if (plan === 'lay' && shift(this.shown, rect) >= STILL) this.lay(host, hint, rect, false);
    else host.card.light(rect);
  }

  /** The card is done with: it goes, the battle runs on, and the next one waits a moment. */
  private close(): void {
    this.host?.card.hide();
    this.release?.();
    this.release = null;
    this.live = null;
    this.quiet = GAP;
  }

  /** A popup, drag, result screen or new screen size took over: the card goes away and comes back later, unseen. */
  interrupt(): void {
    const hint = this.live;
    if (!hint) return;
    this.host?.card.hide();
    this.release?.();
    this.release = null;
    this.live = null;
    this.quiet = 1;
    if (!gone(hint.target)) this.queue.unshift(hint);
  }

  destroy(): void {
    this.queue.length = 0;
    this.host?.card.hide(false);
    this.release?.();
    this.release = null;
    this.host = null;
    this.live = null;
    void this.progress.flush();
  }
}
