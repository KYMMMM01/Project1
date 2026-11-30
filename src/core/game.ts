import { Application, Container, Rectangle } from 'pixi.js';
import { Color } from '@/ui/theme';
import { Emitter } from './events';
import { uiTweens } from './tween';
import { clamp } from './math';
import { crumb } from './crumbs';
import { watchContext } from './glRecovery';
import { installGpuMemory } from './gpuMemory';
import { maxResolution } from './lean';

/** Design space: fixed 720 wide, height flexes with the device aspect between these bounds. */
export const DESIGN_W = 720;
export const DESIGN_MIN_H = 1280;
export const DESIGN_MAX_H = 1600;

/** Cap the backing-store size: phones report DPR 3+, which quadruples fill cost for no visible gain (`maxResolution()`: 2, or 1.5 in the lean mode of core/lean.ts). */
const MAX_BACKING_HEIGHT = 2400;

export interface GameEvents {
  resize: { w: number; h: number };
  /** Tab hidden/shown, or an ad overlay took focus. Audio and the sim must stop while hidden. */
  visibility: { visible: boolean };
  /** First trusted pointer/keyboard gesture — the moment WebAudio may be unlocked. */
  firstInput: null;
}

export type UpdateFn = (dt: number) => void;

export class Game {
  readonly events = new Emitter<GameEvents>();
  app!: Application;

  /** Everything lives under `root`, which is scaled from design units to CSS pixels. */
  readonly root = new Container();
  /** Receives screen-shake offsets; holds only the scene so popups and HUD overlays stay rock steady. */
  readonly shakeLayer = new Container();
  readonly sceneLayer = new Container();
  readonly popupLayer = new Container();
  /** Toasts, flying currency, full-screen flashes. */
  readonly overlayLayer = new Container();
  readonly transitionLayer = new Container();

  w = DESIGN_W;
  h = DESIGN_MIN_H;
  scale = 1;
  /** Safe-area insets (notch / home indicator) in design units. */
  safeTop = 0;
  safeBottom = 0;

  /** Seconds since boot, unscaled, stops while the tab is hidden. */
  time = 0;
  frame = 0;
  visible = true;

  shakeEnabled = true;
  /** User setting: 1 full, 0.35 reduced motion, 0 off. Multiplies every shake offset. */
  shakeScale = 1;
  private trauma = 0;
  private shakeTarget: Container | null = null;
  private shakeSeed = Math.random() * 1000;

  /**
   * Whether tab visibility pauses the game. Hosts that deliver their own pause/resume signals and
   * forbid the Page Visibility API (YouTube Playables) set this to false and drive
   * setExternalPause() instead.
   */
  pauseOnHidden = true;

  private updaters: UpdateFn[] = [];
  private gotFirstInput = false;
  private externalPause = 0;

  async init(parent: HTMLElement): Promise<void> {
    // Before the first texture is baked: see gpuMemory.ts (the multisample buffers of baked pictures, pool sizes).
    installGpuMemory(() => this.app?.renderer ?? null);
    const app = new Application();
    await app.init({
      width: DESIGN_W,
      height: DESIGN_MIN_H,
      backgroundColor: Color.woodDark,
      antialias: true,
      autoDensity: true,
      resolution: 1,
      preference: 'webgl',
      powerPreference: 'high-performance',
    });
    this.app = app;
    parent.appendChild(app.canvas);
    app.canvas.style.touchAction = 'none';
    app.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // Pixi listens for pointerup but not pointercancel. When the system takes a touch away (Android's screenshot swipe, the notification
    // shade, the edge back gesture) only a cancel comes, and a scroll view or a held button would wait for its finger forever (the
    // owner's report of 2026-11-11: no scrolling after a screenshot). The cancel is handed to Pixi as a release far off the canvas, so
    // everything holding that pointer lets go and nothing under it counts a tap.
    window.addEventListener(
      'pointercancel',
      (e) => {
        window.dispatchEvent(
          new PointerEvent('pointerup', {
            pointerId: e.pointerId,
            pointerType: e.pointerType,
            isPrimary: e.isPrimary,
            clientX: -100000,
            clientY: -100000,
            bubbles: true,
          }),
        );
      },
      true,
    );
    // A lost graphics context empties every baked picture: the game stops, and starts the page again from what is saved (glRecovery.ts).
    watchContext(app.canvas, {
      lost: () => {
        crumb('gl-lost');
        this.setExternalPause(true);
      },
      settled: (reloading) => {
        crumb(reloading ? 'gl-reload' : 'gl-carry-on');
        if (!reloading) this.setExternalPause(false);
      },
    });

    this.shakeLayer.addChild(this.sceneLayer);
    this.root.addChild(this.shakeLayer, this.popupLayer, this.overlayLayer, this.transitionLayer);
    app.stage.addChild(this.root);
    app.stage.eventMode = 'static';

    this.insetProbe = document.createElement('div');
    this.insetProbe.style.cssText =
      'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;height:env(safe-area-inset-top);width:env(safe-area-inset-bottom)';
    document.body.appendChild(this.insetProbe);
    this.layout();
    // A phone fires these in bursts (the address bar sliding, a pinch, the keyboard): each answer is one pass a frame at most, and a pass that finds the
    // same size and density does nothing (it would otherwise rebuild the drawing buffer, 45 MB of it, and every scene's layout, for no change).
    const queue = (): void => this.queueLayout();
    window.addEventListener('resize', queue);
    window.addEventListener('orientationchange', queue);
    window.visualViewport?.addEventListener('resize', queue);
    // The insets change without a resize when the bars do (edge to edge, the window keeps its size).
    new ResizeObserver(queue).observe(this.insetProbe);

    document.addEventListener('visibilitychange', () => {
      // The page itself going away or coming back (not a pause for an ad or a lost graphics context): the trail's "the player left" mark.
      crumb(document.visibilityState === 'hidden' ? 'hidden' : 'visible');
      this.refreshVisibility();
    });
    window.addEventListener('pagehide', () => {
      crumb('hidden');
      this.refreshVisibility();
    });
    window.addEventListener('pageshow', () => this.refreshVisibility());

    const first = () => {
      if (this.gotFirstInput) return;
      this.gotFirstInput = true;
      window.removeEventListener('pointerdown', first, true);
      window.removeEventListener('keydown', first, true);
      this.events.emit('firstInput', null);
    };
    window.addEventListener('pointerdown', first, true);
    window.addEventListener('keydown', first, true);

    app.ticker.add((ticker) => {
      // Clamp so a long hitch (tab switch, GC) can never teleport the simulation.
      const dt = Math.min(ticker.deltaMS / 1000, 0.05);
      this.tick(dt);
    });
  }

  /** Register a per-frame callback (seconds). Returns an unsubscribe function. */
  onUpdate(fn: UpdateFn): () => void {
    this.updaters.push(fn);
    return () => {
      const i = this.updaters.indexOf(fn);
      if (i >= 0) this.updaters.splice(i, 1);
    };
  }

  /**
   * Add screen-shake "trauma" in [0,1]. Offset scales with trauma squared, so small hits barely
   * register while stacked big hits get violent, and it always decays smoothly. Rough guide:
   * 0.25 crit / elite death, 0.4 merge / epic, 0.6 legendary / wave clear, 0.8 boss, 1.0 mythic.
   */
  shake(amount: number): void {
    if (!this.shakeEnabled || this.shakeScale <= 0) return;
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }

  /**
   * Redirect shake offsets to `target` (a container whose resting position is 0,0), or back to
   * the whole scene with null. The battle scene points this at its playfield so the HUD, which
   * must stay readable, never moves.
   */
  setShakeTarget(target: Container | null): void {
    (this.shakeTarget ?? this.shakeLayer).position.set(0, 0);
    this.shakeTarget = target;
  }

  /**
   * Ads and platform overlays call this to freeze the game without touching the tab's real
   * visibility. Calls nest; each pause(true) must be matched by a pause(false).
   */
  setExternalPause(paused: boolean): void {
    this.externalPause = Math.max(0, this.externalPause + (paused ? 1 : -1));
    this.refreshVisibility();
  }

  get hasFirstInput(): boolean {
    return this.gotFirstInput;
  }

  private refreshVisibility(): void {
    const tabVisible = !this.pauseOnHidden || document.visibilityState === 'visible';
    const visible = tabVisible && this.externalPause === 0;
    if (visible === this.visible) return;
    this.visible = visible;
    if (visible) this.app.ticker.start();
    else this.app.ticker.stop();
    this.events.emit('visibility', { visible });
  }

  private tick(dt: number): void {
    this.time += dt;
    this.frame++;
    uiTweens.update(dt);
    for (const fn of this.updaters.slice()) fn(dt);

    const target = this.shakeTarget ?? this.shakeLayer;
    if (this.trauma > 0) {
      const s = this.trauma * this.trauma * this.shakeScale;
      const t = this.time * 38 + this.shakeSeed;
      // Two detuned sines per axis: cheap, smooth, and non-repeating enough to read as noise.
      const nx = Math.sin(t * 1.13) * 0.6 + Math.sin(t * 2.71 + 1.3) * 0.4;
      const ny = Math.sin(t * 1.37 + 4.1) * 0.6 + Math.sin(t * 2.29 + 0.7) * 0.4;
      // 18 px is the ceiling for a phone-sized portrait screen; full trauma fades in about 0.65 s.
      const max = 18;
      target.position.set(nx * max * s, ny * max * s);
      this.trauma = Math.max(0, this.trauma - dt * 1.55);
    } else if (target.x !== 0 || target.y !== 0) {
      target.position.set(0, 0);
    }
  }

  private layoutQueued = false;
  private layoutKey = '';
  /** As tall as the top inset and as wide as the bottom one, so its size says when either changes. */
  private insetProbe!: HTMLElement;

  private queueLayout(): void {
    if (this.layoutQueued) return;
    this.layoutQueued = true;
    requestAnimationFrame(() => {
      this.layoutQueued = false;
      this.layout();
    });
  }

  private layout(): void {
    const vv = window.visualViewport;
    const vw = Math.max(1, Math.floor(vv?.width ?? window.innerWidth));
    const vh = Math.max(1, Math.floor(vv?.height ?? window.innerHeight));
    const density = window.devicePixelRatio || 1;
    const key = `${vw}x${vh}@${density}`;
    if (key === this.layoutKey) {
      // Same window, but the bars over it may have changed (Android: 3 buttons to gestures): only the scenes lay out again.
      if (this.readSafeArea(this.scale)) this.events.emit('resize', { w: this.w, h: this.h });
      return;
    }
    this.layoutKey = key;

    // Fit width first; let height flex inside the supported range; letterbox whatever is left over.
    let scale = vw / DESIGN_W;
    let h = vh / scale;
    if (h < DESIGN_MIN_H) {
      // Viewport wider than 9:16 (desktop, tablets, landscape): fit height and pillarbox.
      h = DESIGN_MIN_H;
      scale = vh / DESIGN_MIN_H;
    } else if (h > DESIGN_MAX_H) {
      h = DESIGN_MAX_H;
    }
    h = Math.round(h);

    const cssW = Math.round(DESIGN_W * scale);
    const cssH = Math.round(h * scale);
    const dpr = window.devicePixelRatio || 1;
    const resolution = Math.max(1, Math.min(dpr, maxResolution(), MAX_BACKING_HEIGHT / cssH));

    // One call: setting the resolution first resized the drawing buffer, and the size then did it again.
    this.app.renderer.resize(cssW, cssH, resolution);
    this.app.canvas.style.width = cssW + 'px';
    this.app.canvas.style.height = cssH + 'px';
    this.root.scale.set(scale);
    this.app.stage.hitArea = new Rectangle(0, 0, cssW, cssH);

    this.scale = scale;
    this.w = DESIGN_W;
    this.h = h;
    this.readSafeArea(scale);
    this.events.emit('resize', { w: this.w, h: this.h });
  }

  /** Read the insets; true when they changed. */
  private readSafeArea(scale: number): boolean {
    const { height: top, width: bottom } = this.insetProbe.getBoundingClientRect();
    // Insets only matter when the canvas actually reaches that screen edge.
    const canvasRect = this.app.canvas.getBoundingClientRect();
    const reachesTop = canvasRect.top <= top;
    const reachesBottom = canvasRect.bottom >= window.innerHeight - bottom;
    const safeTop = reachesTop ? Math.ceil((top - Math.max(0, canvasRect.top)) / scale) : 0;
    const safeBottom = reachesBottom ? Math.ceil(bottom / scale) : 0;
    const changed = safeTop !== this.safeTop || safeBottom !== this.safeBottom;
    this.safeTop = safeTop;
    this.safeBottom = safeBottom;
    return changed;
  }
}

export const game = new Game();
