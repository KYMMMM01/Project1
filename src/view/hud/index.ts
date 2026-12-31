/**
 * Battle HUD: everything around the field plus the popups and screens that belong to a run. Built
 * from the shared contract (../context.ts) only; read-outs follow simulation events, bars and
 * timers follow the frame clock. See docs/handoff/hud.md.
 */
import './strings';
import { Container, Point, Text } from 'pixi.js';
import { debugExpose } from '@/core/debug';
import { onSettled } from '@/core/events';
import { game } from '@/core/game';
import { i18nEvents, t } from '@/core/i18n';
import { closeCodex, openCodex } from '@/codex';
import { closeGuide, GuideProgress, guideProgress, openGuide, setGuideCell, topicTeach, type TopicId, type TryControl } from '@/guide';
import { renderOnce, warm, WARM_PRIO } from '@/fx';
import { CLASS_IDS, isWaveTarget, waveKindOf } from '@/game';
import { clearToasts, confirmDialog, popups, toast } from '@/ui';
import { backGesture } from '@/ui/backGesture';
import type { EnemyId, LossReason, UnitId } from '@/game';
import { FIELD_W, LANE_WIDTH, PATH_BOTTOM, PATH_LEFT, PATH_RIGHT, PATH_TOP } from '@/game/geometry';
import type { BattleContext, BattleLayout, HudAnchor, HudPart } from '../context';
import { BossBar } from './BossBar';
import { BottomPanel } from './BottomPanel';
import { DodgeStickers } from './DodgeSticker';
import type { Weighted } from './bubbleMath';
import { watchCodex } from './codexWatch';
import { cellsRect, watchEncounters } from './encounterWatch';
import { RingWatch } from './ringWatch';
import { EnvImpl } from './env';
import { HintBubble } from './HintBubble';
import { encounterCard, Hints, onScreen } from './hints';
import { LessonBubble } from './LessonBubble';
import { LaserGuide } from './LaserGuide';
import { LaserTeach } from './laserTeach';
import { ClassSheet } from './popups/ClassSheet';
import { PauseMenu, type PauseAction } from './popups/PauseMenu';
import { SummonPickPopup } from './popups/SummonPickPopup';
import { relicOfferWait } from '@/view/staging';
import { info } from '../info';
import { findTwins } from './planMath';
import { canOpenPause, REVEAL_KEYS, REVIVE_MIN_WAVES, revealFlags, type RevealKey } from './policy';
import { canOfferContinue, openContinue } from './screens/ContinueScreen';
import { RelicScreen } from './screens/RelicScreen';
import { warmSheets } from './sheetWarm';
import { openResult, type ResultHandle } from './screens/ResultScreen';
import { openSettings } from './screens/SettingsScreen';
import { ensureSettings } from './settings';
import { TopBar } from './TopBar';
import { Tutorial, TutorialKeep, type TutorialHost } from './Tutorial';
import { sellLocked } from './tutorialFlow';
import { revealedBy, STEP_IDS, type Target } from './tutorialScript';
import { topRects, type Rect } from './layoutMath';
import { unionRect } from './bubbleMath';

/** Tells the pieces one battle's HUD asks of the warm-up queue from those of an earlier battle (the queue remembers what has run). */
let hudSerial = 0;

/** Three cats of three classes: the offer the pick sheet is opened with ahead of time. */
const PICK_SAMPLE: readonly UnitId[] = ['w_paw', 'r_sling', 'm_snow'];

/** Frames to wait for the field to draw a new cat before the pair hint gives up on it. */
const TWINS_WAIT = 90;

/** Seconds no hint bubble comes up after a banner or caption has taken the top of the screen. */
const BANNER_HOLD = 2.6;
/** How much a bubble covering the enemy lane costs next to covering a cat (3) or a pill (1.2): enough to pick the other side when it is free. */
const LANE_WEIGHT = 1.5;
/** What covering each thing costs the "nice!" sticker (see `avoidList`). */
const STICKER_CONTROL = 8;
const STICKER_CAT = 1.2;
const STICKER_LANE = 0.4;

/** True when the container and every ancestor are shown (its alpha may still be on the way up). */
function shownChain(c: Container): boolean {
  for (let p: Container | null = c; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Simulated seconds a single frame can never exceed (3x speed, 0.05 s frame cap, hit-stop aside): a bigger step means skipped events. */
const RESYNC_JUMP = 0.5;

/**
 * The battle's answer to the system Back gesture, asked after the popups and the pages (their handlers were registered when `@/ui`
 * loaded): the pause menu opens. It is registered once; the live HUD is the target.
 */
let backTarget: Hud | null = null;
backGesture().onBack(() => backTarget?.handleBack() ?? false);

/** Entry point of the HUD part. */
export function createHud(ctx: BattleContext): HudPart {
  return new Hud(ctx);
}

class Hud implements HudPart {
  private readonly root = new Container();
  private readonly hints: Hints;
  private env!: EnvImpl;
  private bubble!: HintBubble;
  private top!: TopBar;
  private boss!: BossBar;
  private bottom!: BottomPanel;
  private tutorial: Tutorial | null = null;
  /** What the lessons have done so far, kept when the HUD is rebuilt for another language (see `rebuild`), and the controls they have brought in. */
  private keep = new TutorialKeep();
  private keptReveal: RevealKey[] = [];
  private guide: LaserGuide | null = null;
  /** Asks for the card of the cats' skills the first time a ring is nearly full (null until the HUD is built; it does nothing in a battle without skills). */
  private rings: RingWatch | null = null;
  private readonly progress: GuideProgress;
  private card!: LessonBubble;
  private dodges!: DodgeStickers;
  /** "Try it" in the guidebook asked to point at a control: the pause menu stays closed and the control gets a bubble. */
  private tryControl: { control: TryControl; topic: TopicId } | null = null;
  private readonly teach: LaserTeach;
  private relic: RelicScreen | null = null;
  private pick: SummonPickPopup | null = null;
  private result: ResultHandle | null = null;
  private offLang: () => void;
  /** The page or the app went to the background: the battle comes back with the pause menu open. */
  private offVisibility: () => void;
  /** The system Back gesture stays on a history entry of its own while the battle lives (see ui/backGesture.ts). */
  private releaseBack: () => void;
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && !e.repeat && this.pausable()) void this.openPause();
  };
  /** Waiting to point the first-time "merge identical cats" bubble at a pair, once the field has drawn it. */
  private twinsFrames = 0;
  private lastTime = 0;
  private dragging = false;
  private pauseOpen = false;
  private ending = false;
  private abandoned = false;
  private defeatReason: LossReason | null = null;
  private destroyed = false;
  private readonly serial = ++hudSerial;

  constructor(private readonly ctx: BattleContext) {
    void ensureSettings();
    // The lesson cards name this chapter's special cell.
    setGuideCell(ctx.battle.specialCell);
    // A sandbox run keeps what it teaches in memory only.
    this.progress = ctx.run.sandbox ? new GuideProgress(false) : guideProgress;
    this.hints = new Hints(this.progress);
    // A sandbox run skips the laser's guided first use unless the debug route asks for it (?laserguide=1) or it is the tutorial.
    const lessonRun = ctx.battle.init.mode === 'tutorial';
    this.teach = new LaserTeach(!ctx.run.sandbox, !ctx.run.sandbox || lessonRun || new URLSearchParams(window.location.search).get('laserguide') === '1');
    this.root.eventMode = 'passive';
    ctx.layers.hud.addChild(this.root);
    // QA: what the lessons are doing (debug builds only).
    debugExpose('lessons', {
      topic: () => this.tutorial?.topic ?? null,
      left: () => this.tutorial?.script.remaining.map((s) => s.id) ?? [],
      card: () => this.hints.liveId,
      cardBody: () => this.card.rect,
      noteBody: () => this.tutorial?.noteRect ?? null,
      info: () => (info.visible ? String(info.key) : null),
      /** Lay a first-encounter card of `topic` on a target rectangle and say where its body fell (then take it away, unless `keep`). */
      probeCard: (topic: TopicId, target: Rect, keep = false) => {
        this.card.show(encounterCard(topic, target, this.avoidList()), () => undefined);
        const body = this.card.rect;
        if (!keep) this.card.hide(false);
        return body;
      },
      /** The same for an information bubble with `text`: where its body fell. */
      probeInfo: (text: string, title: string | undefined, target: Rect, prefer: 'above' | 'below') => this.bubble.probe(target, { text, ...(title ? { title } : {}) }, prefer),
      laser: () => this.guide?.flow.step ?? null,
      rectOf: (target: Target) => this.tutorialHost().rectOf(target),
      progress: this.progress,
      /** Build the HUD again with the lessons planned afresh from what has been taught (a language switch goes on with the lessons as they are). */
      rebuild: () => this.rebuild(false),
      /** The lessons and the first-encounter cards themselves (the QA runners count what they repaint). */
      tutorial: () => this.tutorial,
      hints: () => this.hints,
    });
    this.build();
    window.addEventListener('keydown', this.onKey);
    backTarget = this;
    // Chrome skips a history entry a page pushed before the player ever touched it, so on a cold start straight into the tutorial the entry
    // waits for the first touch (else the first Back would leave the app instead of pausing).
    if (navigator.userActivation?.hasBeenActive ?? true) this.releaseBack = backGesture().hold();
    else {
      const first = (): void => {
        if (!this.destroyed) this.releaseBack = backGesture().hold();
      };
      window.addEventListener('pointerdown', first, { once: true, capture: true });
      this.releaseBack = () => window.removeEventListener('pointerdown', first, { capture: true });
    }
    this.offVisibility = game.events.on('visibility', ({ visible }) => {
      if (!visible && this.env.modalCount === 0) void this.openPause();
    });
    // What the player has been taught is read from storage a moment after the scene opens; the lessons and the controls that are out
    // depend on it, so a HUD built before it arrived is built once more (nothing has happened yet).
    if (!this.progress.ready) {
      void this.progress.load().then(() => {
        if (this.destroyed) return;
        this.rebuild(false);
      });
    }
    // A language switch rebuilds every label.
    this.offLang = onSettled(() => this.rebuild(true), (f) => i18nEvents.on('change', f));
  }

  /**
   * Build the HUD again. A language switch (`keepLessons`) goes on with the lessons where they were: the plan with its progress, the player's counts and the
   * controls already brought in; the load of what the player was taught, which comes before anything has happened, starts them from the saved progress.
   */
  private rebuild(keepLessons: boolean): void {
    this.teardown();
    if (!keepLessons) {
      this.keep = new TutorialKeep();
      this.keptReveal = [];
    }
    this.build();
  }

  // ───────────────────────── build / teardown ─────────────────────────

  private build(): void {
    const ctx = this.ctx;
    // The tutorial run starts with only what its lessons have already brought in; every other run (and a skipped tutorial) shows it all.
    const lessons = ctx.battle.init.mode === 'tutorial' && !this.progress.skipped;
    const taught = new Set<TopicId>(STEP_IDS.filter((id) => this.progress.isTaught(id)));
    // The lesson texts name this chapter's special cell (a rebuild has reset it to the sunbeam).
    setGuideCell(ctx.battle.specialCell);
    const reveal = revealFlags(lessons, [...revealedBy(taught), ...this.keptReveal]);
    this.env = new EnvImpl(ctx, reveal, this.progress, this.hints, this.root, this.teach);
    const env = this.env;
    env.userPaused = () => this.pauseOpen;
    this.top = new TopBar(env);
    this.bottom = new BottomPanel(env);
    this.boss = new BossBar(env, this.top);
    this.root.addChild(this.top.root, this.bottom.root, this.boss.root);
    this.top.pauseBtn.onTap(() => void this.openPause());
    this.layoutAll(ctx.layout);
    this.bubble = new HintBubble(env, ctx.layers.overlay, () => this.avoidList());
    this.card = new LessonBubble(env, ctx.layers.overlay);
    this.dodges = new DodgeStickers(env, ctx.layers.overlay);
    // Every information bubble of the battle (this HUD's, the field's special-cell note, the lessons' lines) is drawn by this one view; a lesson's note has the space first.
    info.bind(this.bubble);
    info.canOpen = () => !(this.tutorial?.noteUp ?? false);
    this.hints.bind({
      bubble: this.bubble,
      card: this.card,
      keep: () => this.avoidList(),
      // The field takes the touches a card's window lets through (a drag of the lit pair, a tap on the lit cat) although the battle is held.
      hold: () => {
        const release = env.holdPause();
        ctx.locks.card = true;
        return () => {
          ctx.locks.card = false;
          release();
        };
      },
      openGuide: (id) => this.openGuideAt(id, false),
    });
    env.explainAt = (command) => this.explainTarget(command);
    env.codexAt = (foe) => this.openCodexAt(foe, false);
    watchCodex(env);
    // The tutorial run teaches its own topics (in order, as each control arrives); a card only comes for what it leaves out.
    // (A rebuild keeps the set: the topics whose lessons were given up on are the cards' already.)
    if (!lessons) this.hints.only = null;
    else this.hints.only ??= new Set<TopicId>(['awaken']);

    if (env.tutorial) {
      this.tutorial = new Tutorial(env, this.tutorialHost(), this.progress.skipped, this.keep);
    }
    // A result chip only lies on free paper: the note, the card, the sticker and the class chips are what it makes way for.
    this.bottom.actions.overChips(() => this.tutorial?.noteRect ?? null, () => this.card.rect, () => this.tutorial?.cheerRect ?? null, () => this.bottom.classRowRect());
    // The laser's guided first use: a normal run starts it by itself, the tutorial run when its laser lesson begins.
    this.guide = new LaserGuide(env, () => this.boundsRect(this.bottom.actions.laserRing), !lessons, () => this.avoidList());
    // A lesson that was up when the HUD was rebuilt goes on (the laser's guide is armed again if it was the laser's).
    this.tutorial?.resume();
    this.rings = new RingWatch(env);
    this.bottom.actions.onExplained = () => this.guide?.explained();
    watchEncounters(env, {
      gauge: this.top.gauge, previewLayer: this.top.previewLayer, chips: this.bottom.classes.root,
      waveLabel: () => {
        const r = topRects(this.ctx.layout);
        return { x: r.wave.x, y: r.wave.y, w: r.wave.w, h: r.timer.y + r.timer.h - r.wave.y };
      },
      // The strip with the portrait that hangs off its left end, which begins where the next-wave cards do.
      boss: () => {
        if (!shownChain(this.boss.root)) return null;
        const r = topRects(this.ctx.layout);
        return { x: r.preview.x, y: r.boss.y, w: r.boss.x + r.boss.w - r.preview.x, h: r.boss.h };
      },
    });

    const battle = ctx.battle;
    env.on(ctx.events, 'refused', ({ command, fail }) => {
      if (command === 'summon' && fail === 'not_enough_fish') return;
      env.explain(command, fail);
    });
    env.on(ctx.events, 'drag', ({ from }) => (this.dragging = from !== null));
    env.on(ctx.events, 'finished', ({ victory }) => this.onFinished(victory));
    env.on(battle.events, 'summonOffer', ({ options }) => this.openPick(options));
    env.on(battle.events, 'relicOffer', (e) => {
      // The boss-defeated banner that this offer follows gets to finish first; the field is frozen under it meanwhile. A lucky cat's toy capsule
      // follows no boss banner: its screen waits for the skills' banners that are still playing or queued, and then for the capsule's lid (capsuleToyWait).
      const wait = relicOfferWait(e.source);
      if (wait > 0 && !this.relic?.isOpen) ctx.ui.call(wait, () => this.showRelics());
      else this.showRelics();
    });
    this.defeatReason = ctx.run.lost ?? null;
    env.on(battle.events, 'defeat', ({ reason }) => (this.defeatReason = reason));
    // A banner or caption is about to take the top of the screen: a hint waits until it has gone.
    for (const type of ['waveStart', 'synergy', 'relicGain', 'questDone', 'actClear', 'bossAbility', 'hazardWarn', 'enrage', 'rescued'] as const) {
      env.on(battle.events, type, () => env.hints.hold(BANNER_HOLD));
    }
    env.on(battle.events, 'laser', () => env.hints.used('laser'));
    env.on(battle.events, 'upgrade', ({ kind }) => {
      if (kind === 'summon') env.hints.used('summon_grade');
    });
    env.on(battle.events, 'sell', () => env.hints.used('sell'));
    env.on(battle.events, 'molt', () => env.hints.used('molt'));
    env.on(battle.events, 'awaken', () => env.hints.used('awaken'));
    env.on(ctx.events, 'speed', () => env.hints.used('speed'));
    env.on(battle.events, 'waveStart', ({ wave, kind }) => {
      if (wave >= 1 && env.reveal.speed) env.hints.request('speed', this.top.speedBtn);
      if (wave >= 2 && env.reveal.preview) env.hints.request('preview', this.top.previewLayer);
      // An elite or a boss ends the act, and the toy screen follows it.
      if (kind !== 'normal') this.prepareRelics();
      if (waveKindOf(wave + 1) !== 'normal') this.prepareStrip(wave + 1);
    });
    // Outside the tutorial (which teaches the merge itself) the first pair of identical cats earns one card.
    if (!lessons && !env.hints.has('merge')) {
      env.on(battle.events, 'merge', () => env.hints.used('merge'));
      for (const type of ['summon', 'move', 'swap', 'merge', 'molt', 'awaken'] as const) env.on(battle.events, type, () => (this.twinsFrames = TWINS_WAIT));
    }

    if (battle.waveKind !== 'normal') this.prepareRelics();
    this.warmSheets();
    // A restored run may be waiting on a choice.
    const pending = battle.pending;
    if (pending?.kind === 'summon') this.openPick(pending.options);
    else if (pending?.kind === 'relic') this.showRelics();
  }

  private teardown(): void {
    setGuideCell('sun');
    // The controls the lessons have brought in stay in when the HUD is built again.
    this.keptReveal = REVEAL_KEYS.filter((key) => this.env.reveal[key]);
    this.ctx.locks.laser = false;
    this.ctx.locks.sell = false;
    this.tutorial?.destroy();
    this.tutorial = null;
    this.guide?.destroy();
    this.guide = null;
    this.rings = null;
    this.hints.bind(null);
    info.canOpen = null;
    info.bind(null);
    this.bubble.destroy();
    this.card.destroy();
    this.dodges.destroy();
    this.env.dispose();
    this.top.destroy();
    this.bottom.destroy();
    this.boss.destroy();
  }

  /**
   * Rectangles a hint bubble should not cover: the cats, the summon button, the enemy preview and the chips. For the "nice!" sticker (`sticker`)
   * the order is different: no control or writing is ever to be covered (a high weight), a cat only when nothing else is free, the lane the least.
   */
  private avoidList(sticker = false): Weighted[] {
    const control = (weight: number): number => (sticker ? STICKER_CONTROL : weight);
    const out: Weighted[] = [];
    const add = (c: Container, weight: number): void => {
      // The sticker is placed on the frame a control arrives: it keeps off the control as it will rest (full size, fully shown), not as it pops in.
      if (sticker ? shownChain(c) : onScreen(c)) out.push({ ...(sticker ? this.restingRect(c) : this.bubble.boundsOf(c)), weight });
    };
    add(this.top.previewLayer, control(2));
    add(this.top.waveLabel, control(2));
    add(this.bottom.classes.root, control(1.5));
    add(this.bottom.currency.fish, control(1.2));
    // The small tag with the fish a second sits beside the fish pill: a paw or a bubble is not to lie on its figure either.
    add(this.bottom.currency.income, control(3));
    add(this.bottom.currency.purr, control(1.2));
    add(this.bottom.actions.summon, control(3));
    add(this.bottom.actions.grade, control(2));
    add(this.bottom.actions.laser, control(1));
    add(this.bottom.actions.util, control(1));
    // The call button is an offer that comes and goes: a bubble over it hides the one thing the player may want to press.
    add(this.bottom.actions.callBtn, control(2.5));
    for (const u of this.ctx.battle.units) {
      const view = u ? this.ctx.unitView(u.uid) : null;
      if (view) add(view, sticker ? STICKER_CAT : 3);
    }
    // The enemy lane runs round the board: a bubble over it hides the enemies the player has to watch.
    const { fieldX, fieldY } = this.ctx.layout;
    const half = LANE_WIDTH / 2;
    const side = PATH_BOTTOM - PATH_TOP;
    out.push(
      { x: fieldX, y: fieldY + PATH_TOP - half, w: FIELD_W, h: LANE_WIDTH, weight: sticker ? STICKER_LANE : LANE_WEIGHT },
      { x: fieldX, y: fieldY + PATH_BOTTOM - half, w: FIELD_W, h: LANE_WIDTH, weight: sticker ? STICKER_LANE : LANE_WEIGHT },
      { x: fieldX + PATH_LEFT - half, y: fieldY + PATH_TOP, w: LANE_WIDTH, h: side, weight: sticker ? STICKER_LANE : LANE_WEIGHT },
      { x: fieldX + PATH_RIGHT - half, y: fieldY + PATH_TOP, w: LANE_WIDTH, h: side, weight: sticker ? STICKER_LANE : LANE_WEIGHT },
    );
    return out;
  }

  /** The containers a reveal key brings in (empty for keys with no place of their own). */
  private controlsOf(key: RevealKey): Container[] {
    const a = this.bottom.actions;
    switch (key) {
      case 'chips':
      case 'classUpgrade': return [this.bottom.classes.root];
      case 'preview': return [this.top.previewLayer];
      case 'tracker': return [a.tracker];
      case 'laser': return [a.laser, a.info];
      case 'callWave': return [a.callBtn];
      case 'purr': return [this.bottom.currency.purr];
      case 'odds': return [this.bottom.currency.odds];
      case 'gradeUpgrade': return [a.grade];
      case 'speed': return [this.top.speedBtn];
      default: return [];
    }
  }

  /**
   * Where `c` lies in scene space once its own pop-in scale is 1: its bounds, grown about its origin by the scale it has now. With `hidden` it
   * is measured as if shown (a control that has not arrived yet, which the sticker has to keep off all the same).
   */
  private restingRect(c: Container, hidden = false): Rect {
    const was = c.visible;
    if (hidden) c.visible = true;
    const r = this.boundsRect(c);
    c.visible = was;
    const s = Math.abs(c.scale.x) > 0.05 ? c.scale.x : 1;
    const o = this.env.toHud(c.getGlobalPosition());
    return { x: o.x + (r.x - o.x) / s, y: o.y + (r.y - o.y) / s, w: r.w / s, h: r.h / s };
  }

  /** The control a refusal is about; null when the command lives in a popup (its toast shows above it). */
  private explainTarget(command: string): Container | null {
    switch (command) {
      case 'summon':
        return this.bottom.actions.summon.btn;
      case 'upgradeSummon':
        return this.bottom.actions.grade;
      case 'callNextWave':
        return this.bottom.actions.callBtn;
      case 'laser':
        return this.bottom.actions.laser;
      case 'awaken':
      case 'sell':
        return this.bottom.sheet.buttonFor(command);
      default:
        return null;
    }
  }

  // ───────────────────────── tutorial host and the guidebook ─────────────────────────

  /** Scene-space rectangle of a container: getBounds() is in screen pixels, so both corners go through the HUD's own transform. */
  private boundsRect(c: Container): Rect {
    const b = c.getBounds();
    const tl = this.env.toHud(new Point(b.x, b.y));
    const br = this.env.toHud(new Point(b.x + b.width, b.y + b.height));
    return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y };
  }

  /** The rectangles (scene space) of the visible writing inside `c`, each a few px wider than the letters. */
  private textRects(c: Container): Rect[] {
    const out: Rect[] = [];
    const walk = (o: Container): void => {
      if (!o.visible || o.alpha <= 0) return;
      if (o instanceof Text && o.text !== '') {
        const r = this.boundsRect(o);
        out.push({ x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 });
      }
      for (const child of o.children) walk(child);
    };
    walk(c);
    return out;
  }

  private rectOfContainer(c: Container): Rect | null {
    return onScreen(c) ? this.boundsRect(c) : null;
  }

  /**
   * Where a control the lessons point at lies once it has arrived: shown (it may still be fading in) with its own pop-in or breathing scale taken
   * out, so a control that is arriving does not move the lit window, the note and the paw for a third of a second.
   */
  private restRectOf(c: Container): Rect | null {
    if (c.destroyed || !shownChain(c)) return null;
    const r = this.restingRect(c);
    return r.w > 0 && r.h > 0 ? r : null;
  }

  /** What the tutorial needs from the screen: where each thing it points at is, and the few things that are not its own. */
  private tutorialHost(): TutorialHost {
    const previewRect = (): Rect => topRects(this.ctx.layout).preview;
    const control = (target: Target): Container | null => {
      switch (target) {
        case 'summon': return this.bottom.actions.summon.btn;
        case 'gauge': return this.top.gauge;
        case 'chips': return this.bottom.classes.root;
        case 'laser': return this.bottom.actions.laserRing;
        case 'bossbar': return this.boss.root;
        case 'purr': return this.bottom.currency.purr;
        case 'molt': return this.bottom.sheet.buttonFor('molt');
        case 'awaken': return this.bottom.sheet.buttonFor('awaken');
        case 'sell': return this.bottom.sheet.buttonFor('sell');
        case 'grade': return this.bottom.actions.grade;
        case 'call': return this.bottom.actions.callBtn;
        case 'speed': return this.top.speedBtn;
        default: return null;
      }
    };
    return {
      rectOf: (target) => {
        if (target === 'wave') {
          const label = this.rectOfContainer(this.top.waveLabel);
          return label ? unionRect(label, previewRect()) : null;
        }
        // The strip of an elite or a boss rises and fades in on arrival: the lesson points at where it rests.
        if (target === 'bossbar') return shownChain(this.boss.root) ? { ...topRects(this.ctx.layout).boss } : null;
        const c = control(target);
        return c ? this.restRectOf(c) : null;
      },
      rectOfReveal: (key: RevealKey) => {
        switch (key) {
          case 'chips': {
            // The whole row arrives; the burst opens round the first chip.
            const row = this.rectOfContainer(this.bottom.classes.root);
            return row ? { x: row.x + 20, y: row.y, w: 150, h: row.h } : null;
          }
          case 'preview': return previewRect();
          case 'laser': return this.rectOfContainer(this.bottom.actions.laserRing);
          case 'purr': return this.rectOfContainer(this.bottom.currency.purr);
          case 'gradeUpgrade': return this.rectOfContainer(this.bottom.actions.grade);
          case 'speed': return this.rectOfContainer(this.top.speedBtn);
          default: return null;
        }
      },
      pulse: (on) => this.bottom.actions.summon.attention(on),
      keepClear: () => this.avoidList(),
      stickerKeep: () => this.avoidList(true),
      laserGuided: () => this.teach.guided,
      laserHolds: () => this.guide?.holdsClock ?? false,
      startLaserGuide: () => this.guide?.arm(),
      settlePurr: () => this.bottom.currency.settlePurr(),
      endLaserGuide: (again) => this.guide?.stand(again),
      chipColumn: () => this.bottom.actions.chipColumn(),
      restingRects: (keys) => {
        const out: Rect[] = [];
        for (const key of keys) {
          for (const c of this.controlsOf(key)) out.push(this.restingRect(c, true));
        }
        return out;
      },
      labelsOf: (target) => {
        // The seconds under the laser button are writing the paw keeps off; the ring marker is only a measure.
        const c = target === 'laser' ? this.bottom.actions.laser : control(target);
        return c ? this.textRects(c) : [];
      },
    };
  }

  /** The guidebook, from the pause menu (`fromPause`: the menu comes back after it) or from a lesson card's "more". The battle stands still meanwhile. */
  private openGuideAt(topic: TopicId | undefined, fromPause: boolean): void {
    if (this.destroyed || (!fromPause && this.pauseOpen)) return;
    if (!fromPause) {
      this.pauseOpen = true;
      this.ctx.setPaused('user', true);
    }
    info.close();
    openGuide({
      ...(topic ? { topic } : {}),
      progress: this.progress,
      host: { tryControl: (control, id) => (this.tryControl = { control, topic: id }) },
      onClose: () => this.afterGuide(fromPause),
    });
  }

  /**
   * The codex, from the pause menu (`fromPause`: the menu comes back after it) or from the link of an enemy bubble (`foe`: straight onto
   * its page). The battle stands still meanwhile, and the numbers start at this run's own chapter and butler level.
   */
  private openCodexAt(foe: EnemyId | undefined, fromPause: boolean): void {
    if (this.destroyed || (!fromPause && this.pauseOpen)) return;
    if (!fromPause) {
      this.pauseOpen = true;
      this.ctx.setPaused('user', true);
    }
    info.close();
    const init = this.ctx.battle.init;
    openCodex({
      ...(foe ? { foe } : {}),
      level: { chapter: init.chapter, stake: init.stake },
      progress: this.progress,
      onClose: () => this.afterCodex(fromPause),
    });
  }

  private afterCodex(fromPause: boolean): void {
    if (this.destroyed) return;
    if (fromPause) {
      void this.pauseMenu().then((a) => this.afterPause(a));
      return;
    }
    this.pauseOpen = false;
    this.ctx.setPaused('user', false);
  }

  private afterGuide(fromPause: boolean): void {
    if (this.destroyed) return;
    const tryIt = this.tryControl;
    this.tryControl = null;
    if (fromPause && !tryIt) {
      void this.pauseMenu().then((a) => this.afterPause(a));
      return;
    }
    this.pauseOpen = false;
    this.ctx.setPaused('user', false);
    if (tryIt) this.pointAt(tryIt.control, tryIt.topic);
  }

  /** "Try it": the game goes on and a bubble on the control says what it is for (a toast when the control is not on screen). */
  private pointAt(control: TryControl, topic: TopicId): void {
    const target = this.controlOf(control);
    const text = topicTeach(topic);
    if (!target || !this.env.hints.explain(target, text)) toast(text, 'info');
  }

  private controlOf(control: TryControl): Container | null {
    switch (control) {
      case 'summon': return this.bottom.actions.summon.btn;
      case 'grade': return this.bottom.actions.grade;
      case 'laser': return this.bottom.actions.laser;
      case 'call': return this.bottom.actions.callBtn;
      case 'speed': return this.top.speedBtn;
      case 'chips': return this.bottom.classes.root;
      case 'odds': return this.bottom.currency.root;
      case 'gauge': return this.top.gauge;
      case 'purr': return this.bottom.currency.purr;
      case 'toys': return this.top.toyLayer;
      case 'preview': return this.top.previewLayer;
    }
  }

  private layoutAll(l: BattleLayout): void {
    this.top.layout(l);
    this.bottom.layout(l);
    this.boss.layout();
  }

  // ───────────────────────── choices ─────────────────────────

  private openPick(options: readonly UnitId[]): void {
    if (this.pick) return;
    const popup = new SummonPickPopup(this.env, options, this.env.lessonOn('pick3'));
    this.pick = popup;
    void this.env.modal(popup).then(() => {
      if (this.pick === popup) this.pick = null;
    });
  }

  private showRelics(): void {
    this.relic ??= new RelicScreen(this.env, undefined, true);
    this.relic.open();
  }

  /** The sheets a tap opens (a class sheet, the pick of three, the pause menu) are each opened once out of sight, a piece a frame (sheetWarm.ts). */
  private warmSheets(): void {
    const env = this.env;
    warmSheets(
      `sheets:${this.serial}`,
      [
        ...CLASS_IDS.map((id) => ({ name: `class:${id}`, make: () => new ClassSheet(env, id) })),
        { name: 'pick', make: () => new SummonPickPopup(env, PICK_SAMPLE, false) },
        { name: 'pause', make: () => new PauseMenu(env) },
      ],
      WARM_PRIO.later,
      () => !this.destroyed,
    );
  }

  /**
   * The act's last wave is on, so the toy screen comes next: it is built asleep and its parts drawn once, a piece a frame (src/fx/warm.ts), so
   * the offer only has three cards to fill. It stays for the battle: the next act's offer wakes the same screen.
   */
  private prepareRelics(): void {
    const key = `toys:${this.serial}`;
    warm.request(`${key}:build`, WARM_PRIO.next, 6, () => {
      if (this.destroyed) return;
      const screen = (this.relic ??= new RelicScreen(this.env, undefined, true));
      screen.prewarm().forEach((step, i) => warm.request(`${key}:${i}`, WARM_PRIO.next, 5, () => {
          if (!this.destroyed) step();
        }));
    });
  }

  /** The wave after this one brings an elite or a boss: its strip is drawn once, out of sight, while this one is played (src/fx/warm.ts). */
  private prepareStrip(wave: number): void {
    const target = this.ctx.battle.previewWave(wave).find((p) => isWaveTarget(p.enemy));
    if (!target) return;
    warm.request(`strip:${this.serial}:${wave}`, WARM_PRIO.coming, 4, () => {
      const strip = this.destroyed ? null : this.boss.dress(target.enemy);
      if (strip) renderOnce(strip);
    });
  }

  /** Ask for the "identical cats merge" bubble on one cat of the first pair, as soon as that cat has a view. */
  private pointAtTwins(): void {
    const units = this.ctx.battle.units;
    const pair = findTwins(units);
    if (!pair) {
      this.twinsFrames = 0;
      return;
    }
    const uids = pair.map((cell) => (units[cell] as NonNullable<(typeof units)[number]>).uid);
    if (uids.some((uid) => !this.ctx.unitView(uid))) {
      this.twinsFrames--;
      return;
    }
    this.twinsFrames = 0;
    // The one hint that explains the merge rule goes before whatever else is waiting; it points at both cats of the pair.
    // Where the two stand now; nothing once either has left the board.
    this.env.hints.request('merge', () => {
      const cells = uids.map((uid) => this.ctx.battle.units.findIndex((u) => u?.uid === uid));
      return cells.includes(-1) ? null : cellsRect(this.ctx, cells);
    }, false, true);
  }

  // ───────────────────────── pause ─────────────────────────

  /** Back with nothing else open: the pause menu (the result screen and a staging that has ended leave it shut). True: the battle never lets Back leave the page. */
  handleBack(): boolean {
    if (this.pausable()) void this.openPause();
    return true;
  }

  /** Nothing holds the battle but, at most, the toy screen: Back and Escape open the pause menu over it (the screen holds one pause of its own). */
  private pausable(): boolean {
    return this.env.modalCount === (this.relic?.isOpen ? 1 : 0);
  }

  private async openPause(): Promise<void> {
    if (this.pauseOpen || this.destroyed || !canOpenPause(this.ctx.battle.phase, this.ending)) return;
    this.pauseOpen = true;
    this.ctx.setPaused('user', true);
    this.afterPause(await this.pauseMenu());
  }

  private pauseMenu(): Promise<PauseAction> {
    // An enemy card the player left open must not stay under the menu.
    info.close();
    return popups.open(new PauseMenu(this.env));
  }

  private afterPause(action: PauseAction): void {
    if (this.destroyed) return;
    if (action === 'settings') {
      openSettings(() => {
        if (this.destroyed) return;
        void this.pauseMenu().then((a) => this.afterPause(a));
      });
      return;
    }
    if (action === 'guide') {
      this.openGuideAt(undefined, true);
      return;
    }
    if (action === 'codex') {
      this.openCodexAt(undefined, true);
      return;
    }
    this.pauseOpen = false;
    this.ctx.setPaused('user', false);
    if (action === 'restart') {
      this.ctx.retry();
    } else if (action === 'quit') {
      // A tutorial quit before its first wave is cleared is not a run (profile.finishRun), so mark it skipped: the next start opens the
      // lobby, as the skip button does, instead of the tutorial again.
      if (this.ctx.run.init.mode === 'tutorial' && this.ctx.battle.getStats().wavesCleared === 0) this.progress.markSkipped();
      this.abandoned = true;
      this.ending = true;
      this.ctx.battle.abandon();
      this.showResult(false);
    }
  }

  // ───────────────────────── end of run ─────────────────────────

  private onFinished(victory: boolean): void {
    if (this.ending || this.destroyed) return;
    this.ending = true;
    const env = this.env;
    const waves = this.ctx.battle.getStats().wavesCleared;
    const mayContinue = env.sandbox || (this.ctx.run.runsPlayed >= 1 && waves >= REVIVE_MIN_WAVES);
    if (!victory && !this.abandoned && mayContinue && canOfferContinue(env)) {
      openContinue(env, this.defeatReason, (continued) => {
        if (this.destroyed) return;
        if (continued) this.ending = false;
        else this.showResult(false);
      });
      return;
    }
    if (victory && env.tutorial) {
      void this.tutorialEnd();
      return;
    }
    this.showResult(victory);
  }

  /** The tutorial is won: one note that the guidebook is in the settings, then the result. */
  private async tutorialEnd(): Promise<void> {
    const open = await confirmDialog({
      title: t('guide.end.title'),
      message: t('guide.end.body'),
      confirmLabel: t('guide.end.open'),
      cancelLabel: t('guide.end.go'),
    });
    if (this.destroyed) return;
    if (!open) {
      this.showResult(true);
      return;
    }
    openGuide({ progress: this.progress, onClose: () => !this.destroyed && this.showResult(true) });
  }

  private showResult(victory: boolean): void {
    this.result?.destroy();
    this.result = openResult(this.env, victory, this.abandoned, {
      retry: () => this.ctx.retry(),
      exit: () => this.ctx.exit(),
    });
  }

  // ───────────────────────── part interface ─────────────────────────

  anchor(name: HudAnchor): { x: number; y: number } {
    switch (name) {
      case 'fish':
      case 'purr':
        return this.bottom.currency.iconCentre(name);
      case 'enemyGauge':
        return this.top.anchorOf('enemyGauge');
      case 'wave':
        return this.top.anchorOf('wave');
      case 'relics':
        return this.top.anchorOf('relics');
      case 'summon':
        return this.env.centreOf(this.bottom.actions.summon.btn);
      case 'laser':
        return this.env.centreOf(this.bottom.actions.laser);
    }
  }

  resize(layout: BattleLayout): void {
    // A bubble points at where its source was: after a re-layout it would point at nothing. A card and its window come back in the new places.
    info.close();
    this.hints.interrupt();
    this.layoutAll(layout);
    this.tutorial?.resize(layout);
    this.guide?.resize(layout);
  }

  update(dt: number): void {
    // The simulation clock jumped further than any frame can move it: events were skipped, so re-read everything.
    const time = this.env.battle.time;
    if (time - this.lastTime > RESYNC_JUMP) {
      this.top.invalidate();
      this.bottom.invalidate();
    }
    this.lastTime = time;
    // An information bubble runs out by itself, and gives way to whatever takes the screen (a popup, the pause menu, the result).
    if (this.env.modalCount > 0 || this.pauseOpen || this.ending) info.close();
    info.update(dt);
    this.top.update();
    this.boss.update();
    this.bottom.update(dt);
    this.dodges.update(dt);
    this.tutorial?.update(dt);
    // The field keeps two gestures from the player in the tutorial run: the road before the laser's button is out, the sell strip while a lesson holds the clock.
    this.ctx.locks.laser = !this.env.reveal.laser;
    this.ctx.locks.sell = sellLocked(this.tutorial?.holding ?? false, this.tutorial?.topic ?? null);
    this.rings?.update(dt);
    if (this.twinsFrames > 0) this.pointAtTwins();
    // A choice resolved from outside (a bot, a restored run) must not leave its popup behind.
    if (this.pick && !this.pick.picking && this.env.battle.pending?.kind !== 'summon') this.pick.close();
    // The same for a toy choice that is folded away: it would leave a shield over the board and a button that leads nowhere.
    if (this.relic?.peeking && this.env.battle.pending?.kind !== 'relic') this.relic.render();
    // A bubble never shows over a popup, a staged moment or a drag; while a cat is selected only the selection bar's own hints may.
    // A card that is up holds the battle and counts as a modal itself; it must not make its own stage look busy.
    const cardUp = this.hints.holding;
    // The clock held by a lesson alone (waiting for a touch) is not another thing taking the screen.
    const calm = (!this.ctx.paused || cardUp || this.ctx.lessonHold) && this.env.modalCount - (cardUp ? 1 : 0) === 0 && !this.dragging && !this.pauseOpen && !this.ending;
    const lesson = this.tutorial?.active ?? false;
    this.hints.update(dt, calm && !lesson, this.ctx.selected !== null);
    // The tutorial's laser lesson is the guide's own: any other lesson makes the guide wait.
    this.guide?.update(dt, !calm || (lesson && this.tutorial?.topic !== 'laser'));
  }

  destroy(): void {
    this.destroyed = true;
    debugExpose('lessons', null);
    closeGuide();
    closeCodex();
    window.removeEventListener('keydown', this.onKey);
    if (backTarget === this) backTarget = null;
    this.releaseBack();
    this.offVisibility();
    this.offLang();
    this.teardown();
    this.relic?.destroy();
    this.relic = null;
    this.result?.destroy();
    this.result = null;
    this.hints.destroy();
    this.teach.destroy();
    popups.closeAll();
    clearToasts();
    for (const reason of ['user', 'tutorial', 'popup'] as const) this.ctx.setPaused(reason, false);
    this.ctx.locks.laser = false;
    this.ctx.locks.sell = false;
    this.root.destroy({ children: true });
  }
}
