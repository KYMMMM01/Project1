/**
 * The paper speech bubble of the lessons: the topic's picture on a small tile, its words, and up to two buttons. The tutorial
 * uses it as a short note (two lines and, for a read-only lesson, "got it"); the first-encounter lessons use it as a card (title,
 * teaching text, "got it" and "more in the guidebook"). Either lies right beside its target (bubbleMath.ts `placeNote`). A card also dims the
 * screen as a lesson does and lights what it is about (SpotWindow.ts); a note's window is the tutorial's own.
 */
import { Container, Graphics } from 'pixi.js';
import { Ease } from '@/core/tween';
import { illustration, topicDef, type TopicId } from '@/guide';
import { balanceWrap, Button, drawSpeechBubble, motion, paperSeed, popIn, TweenBag, uiLabel } from '@/ui';
import type { HudEnv } from './env';
import { BUBBLE_MARGIN, placeNote, type Weighted } from './bubbleMath';
import { bottomRects, cardWindow, type Rect } from './layoutMath';
import { SpotWindow } from './SpotWindow';

const PAD = 20;
const ARROW = 22;

export interface BubbleButton {
  label: string;
  style: 'primary' | 'neutral';
  /** Width in px; 0 takes what the row has left. */
  width: number;
}

export interface BubbleSpec {
  topic: TopicId;
  /** A heading above the words (the cards have one, the tutorial notes do not). */
  title: string | null;
  text: string;
  target: Rect;
  width: number;
  /** Side of the picture's tile. */
  tile: number;
  buttons: readonly BubbleButton[];
  /** What the bubble keeps off beside its target (the HUD's list: the cats, the controls, the lane). */
  avoid: readonly Weighted[];
  /** A first-encounter card: the screen dims round the target, and only the lit window and the card take a touch. */
  lit?: boolean;
}

export class LessonBubble {
  private view: Container | null = null;
  private box: Rect | null = null;
  private readonly bag = new TweenBag();
  private readonly exitBag = new TweenBag();
  private readonly shakeBag = new TweenBag();
  private readonly leaving = new Set<Container>();
  /** The dim and window under a card, made for the first one; a tap on the dim shakes the card. */
  private spot: SpotWindow | null = null;
  /** Where the bubble's body stands (x), the line a shake swings about. */
  private baseX = 0;

  constructor(
    private readonly env: HudEnv,
    private readonly layer: Container,
  ) {}

  get visible(): boolean {
    return this.view !== null;
  }

  /** Where the card's body lies in scene space (what a hand must keep off), or null when no card is up. */
  get rect(): Rect | null {
    return this.box;
  }

  /** `pop` false puts a bubble that is already up down again without the pop-in (its text changed, or its target came to rest elsewhere): it does not blink. */
  show(spec: BubbleSpec, onButton: (index: number) => void, pop = true): void {
    this.hide(false);
    const { width: W, tile } = spec;
    const textX = PAD + tile + 18;
    const textW = W - textX - PAD;
    const title = spec.title ? uiLabel(spec.title, { size: 32, anchorX: 0, anchorY: 0, wrap: textW, align: 'left', lineHeight: 38 }) : null;
    const body = uiLabel(spec.text, { size: 26, anchorX: 0, anchorY: 0, wrap: textW, align: 'left', lineHeight: 34 });
    // Two lines of about the same length, not one full line and a stray word under it (the first-encounter cards do the same).
    balanceWrap(body, textW);
    const textH = (title ? title.height + 6 : 0) + body.height;
    const contentH = Math.max(tile, textH);
    const rowH = spec.buttons.length > 0 ? 88 : 0;
    const h = PAD * 2 + contentH + (rowH > 0 ? 18 + rowH : 0);
    const l = this.env.layout();
    const bounds: Rect = { x: 0, y: l.safeTop + BUBBLE_MARGIN, w: l.w, h: l.h - l.safeBottom - l.safeTop - BUBBLE_MARGIN * 2 };
    // A card stands beside its lit window; with nothing to light it stands by the target itself and blocks nothing.
    let target = spec.target;
    if (spec.lit) {
      this.spot ??= new SpotWindow(() => this.shake());
      // Over whatever has joined the layer since the last card, under this one.
      this.layer.addChild(this.spot.root);
      const hole = this.light(spec.target);
      if (hole.w > 0) target = hole;
    }
    const fit = placeNote({ target, w: W, h, bounds, arrow: ARROW, panelTop: bottomRects(l).top, avoid: spec.avoid });
    const bodyY = fit.above ? -fit.tail - h : fit.tail;
    const g = new Graphics();
    drawSpeechBubble(g, -fit.tailX, bodyY, W, h, {
      radius: 28,
      seed: paperSeed(),
      tail: { side: fit.above ? 'bottom' : 'top', x: fit.tailX, len: fit.tail, half: 14 },
    });
    const view = new Container();
    view.eventMode = 'passive';
    view.addChild(g);

    const pic = illustration(topicDef(spec.topic).art, tile);
    pic.position.set(-fit.tailX + PAD + tile / 2, bodyY + PAD + tile / 2);
    view.addChild(pic);
    let y = bodyY + PAD + (contentH - textH) / 2;
    if (title) {
      title.position.set(-fit.tailX + textX, y);
      y += title.height + 6;
      view.addChild(title);
    }
    body.position.set(-fit.tailX + textX, y);
    view.addChild(body);

    if (rowH > 0) {
      const inner = W - PAD * 2;
      const gap = 14;
      const fixed = spec.buttons.reduce((sum, b) => sum + b.width, 0);
      const flex = spec.buttons.filter((b) => b.width === 0).length;
      const rest = Math.max(160, (inner - fixed - gap * (spec.buttons.length - 1)) / Math.max(1, flex));
      let x = -fit.tailX + PAD;
      spec.buttons.forEach((b, i) => {
        const bw = b.width > 0 ? b.width : rest;
        const btn = new Button({ label: b.label, style: b.style, width: bw, height: rowH, fontSize: 28 });
        btn.position.set(x + bw / 2, bodyY + h - PAD - rowH / 2);
        btn.onTap(() => onButton(i));
        view.addChild(btn);
        x += bw + gap;
      });
    }

    view.position.set(fit.x + fit.tailX, fit.above ? fit.y + h + fit.tail : fit.y - fit.tail);
    this.baseX = view.x;
    this.layer.addChild(view);
    this.view = view;
    this.box = { x: fit.x, y: fit.y, w: W, h };
    if (pop && !motion.reduced) popIn(this.bag, view, { from: 0.7, duration: 0.18, overshoot: 2 });
  }

  /** The card's lit window moves to `target` (it is still arriving, or has gone: no size, no dim); the card stays where it lies. */
  light(target: Rect): Rect {
    const l = this.env.layout();
    const hole = cardWindow(target, l);
    this.spot?.draw(hole, true, l);
    return hole;
  }

  /** A touch landed on the dim round the lit window (it takes none): the bubble shakes a little, so the game does not look frozen. */
  shake(): void {
    const view = this.view;
    if (!view || view.destroyed || motion.reduced) return;
    this.shakeBag.killAll();
    const x0 = this.baseX;
    this.shakeBag.run({
      duration: 0.32,
      onUpdate: (k) => {
        view.x = x0 + Math.sin(k * Math.PI * 6) * 12 * (1 - k);
      },
      onComplete: () => {
        view.x = x0;
      },
    });
  }

  hide(animate = true): void {
    const view = this.view;
    this.bag.killAll();
    this.shakeBag.killAll();
    this.view = null;
    this.box = null;
    this.spot?.hide();
    if (!view || view.destroyed) return;
    if (!animate || motion.reduced) {
      view.destroy({ children: true });
      return;
    }
    const s0 = view.scale.x;
    const a0 = view.alpha;
    view.interactiveChildren = false;
    this.leaving.add(view);
    this.exitBag.run({
      duration: 0.12,
      ease: Ease.quadIn,
      onUpdate: (k) => {
        view.scale.set(s0 * (1 - 0.15 * k));
        view.alpha = a0 * (1 - k);
      },
      onComplete: () => {
        this.leaving.delete(view);
        view.destroy({ children: true });
      },
    });
  }

  destroy(): void {
    this.hide(false);
    this.spot?.destroy();
    this.spot = null;
    this.exitBag.killAll();
    this.shakeBag.killAll();
    for (const v of this.leaving) v.destroy({ children: true });
    this.leaving.clear();
  }
}
