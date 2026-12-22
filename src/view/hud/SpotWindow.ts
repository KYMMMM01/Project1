/**
 * The warm-brown dim with a window cut out of it, the window edged with a dashed cream line like a cut-out, and everything outside the
 * window taking the touch. One implementation for the tutorial's lessons (Tutorial.ts) and the first-encounter cards (LessonBubble.ts).
 * Drawn only when the window moves or the dim's strength changes; the line's own pulse is a tween of its alpha.
 */
import { Container, Graphics, Rectangle } from 'pixi.js';
import { Color, Dim, drawDashedRect, motion, paperSeed, TweenBag } from '@/ui';
import { spotRadius, type Rect } from './layoutMath';
import { NO_SPOT, windowMoved } from './spotMath';

/** Corner of a window that is not round. */
const HOLE_CORNER = 32;

export class SpotWindow {
  /** What is put on screen; a hand that belongs to the window is added over it. */
  readonly root = new Container();
  private readonly dim = new Graphics();
  private readonly ring = new Graphics();
  private readonly blockers: Container[] = [];
  private readonly bag = new TweenBag();
  private readonly seed = paperSeed();
  /** The window as last drawn. */
  private hole: Rect = NO_SPOT;
  /** Whether the dim blocks the touches outside the window, as last drawn. */
  private blocking = false;

  /** `onBlockedTap` answers a touch on the dim, so the game does not look frozen. */
  constructor(onBlockedTap: () => void) {
    this.dim.eventMode = 'none';
    this.ring.eventMode = 'none';
    for (let i = 0; i < 4; i++) {
      const b = new Container();
      b.eventMode = 'static';
      b.visible = false;
      b.on('pointerdown', onBlockedTap);
      this.blockers.push(b);
    }
    this.root.addChild(this.dim, ...this.blockers, this.ring);
    this.root.visible = false;
  }

  /** Light `hole` on a screen of `screen` size; a hole with no size takes the window off the screen. */
  draw(hole: Rect, blocking: boolean, screen: { w: number; h: number }): void {
    if (this.root.visible && blocking === this.blocking && !windowMoved(this.hole, hole)) return;
    const W = screen.w;
    const H = screen.h;
    const first = !this.root.visible || this.hole.w <= 0;
    this.hole = hole;
    this.blocking = blocking;
    this.root.visible = hole.w > 0;
    const alpha = blocking ? Dim.backdropAlpha : Dim.backdropAlpha * 0.7;
    this.dim.clear().rect(0, 0, W, H).fill({ color: Dim.backdrop, alpha });
    this.ring.clear();
    if (hole.w > 0) {
      const corner = spotRadius(hole, HOLE_CORNER);
      this.dim.roundRect(hole.x, hole.y, hole.w, hole.h, corner).cut();
      drawDashedRect(this.ring, hole.x, hole.y, hole.w, hole.h, { radius: corner, color: Color.paper, width: 5, seed: this.seed });
      if (first) {
        // The pulse of an earlier window goes first: "reduce motion" may have been switched on since.
        this.bag.killKeyed(this.ring);
        if (!motion.reduced) {
          this.bag.runKeyed(this.ring, { duration: 0.6, yoyo: true, repeat: -1, onUpdate: (k) => (this.ring.alpha = 0.55 + 0.45 * k) });
        } else {
          this.ring.alpha = 1;
        }
      }
    }
    const rects: Array<[number, number, number, number]> = [
      [0, 0, W, hole.y],
      [0, hole.y + hole.h, W, Math.max(0, H - (hole.y + hole.h))],
      [0, hole.y, hole.x, hole.h],
      [hole.x + hole.w, hole.y, Math.max(0, W - (hole.x + hole.w)), hole.h],
    ];
    this.blockers.forEach((blocker, i) => {
      blocker.visible = blocking && hole.w > 0;
      const [bx, by, bw, bh] = rects[i] as [number, number, number, number];
      blocker.hitArea = new Rectangle(bx, by, bw, bh);
    });
  }

  /** What was drawn no longer counts: the next `draw` draws afresh. */
  forget(): void {
    this.hole = NO_SPOT;
    this.blocking = false;
  }

  /** Off the screen, touches and all. */
  hide(): void {
    this.root.visible = false;
    for (const b of this.blockers) b.visible = false;
    this.forget();
  }

  destroy(): void {
    this.bag.killAll();
    this.root.destroy({ children: true });
  }
}
