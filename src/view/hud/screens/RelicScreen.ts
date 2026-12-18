/**
 * The toy choice between acts (and before the first wave): a full screen with three large toy cards, each a
 * paper photo frame pinned down with tape, each with its own "swap" control when the cards can be swapped
 * (`pending.swaps`) that never picks the card it sits on, the "see the board" button under them, and one inline
 * reroll offer in the action bar (free first, then an ad or gems through the meta layer; with card swaps the paid
 * one gives every card one more swap). The card list always mirrors battle.pending, so rerolls, swaps, multi-picks
 * and restored runs need no special cases.
 *
 * The screen lives as long as the battle: the HUD builds it hidden while the act's last wave is on (`idle`), draws its parts and a photo frame
 * for every rarity once into a target nobody sees (`prewarm`), and shows it when the offer comes, so the offer has only three cards to fill
 * (the toy, its name, tag and text) and a first opening is not 80 ms of paper, glyphs and uploads in one frame. Between acts it goes back to
 * sleep instead of being destroyed. The pick before the first wave comes with the battle, so that one is built in the frame that builds the scene
 * (under the transition's cover) and the act offers after it find the same screen.
 */
import { Container, Graphics, type FederatedPointerEvent, type Rectangle } from 'pixi.js';
import { audio } from '@/audio';
import { game } from '@/core/game';
import { mixColor } from '@/core/math';
import { t } from '@/core/i18n';
import { Ease } from '@/core/tween';
import { flyTo, renderOnce } from '@/fx';
import { relicDef, stakeRules, type ClassId, type PendingChoice } from '@/game';
import { topicTeach } from '@/guide';
import { errorKey, profile } from '@/meta';
import { ads } from '@/platform';
import {
  Button,
  Color,
  drawDashedInset,
  drawPaper,
  drawIcon,
  drawPaperFace,
  fitLabel,
  motion,
  PaperLabel,
  paperOutline,
  paperSeed,
  Rarity,
  rarityName,
  RARITY_GOLD,
  ScreenScaffold,
  tapeStrip,
  Tag,
  TweenBag,
  toast,
  uiLabel,
  type TapeName,
} from '@/ui';
import { photoCorners } from '@/ui/cardMath';
import { computeBattleLayout } from '../../layout';
import type { HudEnv } from '../env';
import { PressCard, relicIcon } from '../kit';
import type { Point } from '../layoutMath';
import { foldPose } from '../peekMath';
import { PeekDock } from '../PeekDock';
import { offerRoute } from '../policy';
import { RibbonClassPopup } from '../popups/RibbonClassPopup';

import { TOY_BURST, TOY_FLY, TOY_HANG } from '@/view/timing';

const CARD_W = 672;
const CARD_H = 216;
const GAP = 18;
const TOP = 152;
/** Seconds the old cards of a reroll take to leave before the new ones are dealt. */
const FAREWELL = 0.14;
/** Seconds between building one card and the next of a new offer (a few frames: the deal is 0.08 s apart); the reroll offer comes a gap after the last card. */
const BUILD_GAP = 0.04;
/** The mat the toy lies on: a square window at the card's left. */
const MAT = 176;
const MAT_PAD = 20;
/** Corner radius of the mat, and how far a photo-corner mount runs along the straight edge past the end of that arc. */
const MAT_RADIUS = 26;
const MOUNT_LEG = 10;
/** The "see the board" button under the cards: its height and the gap above it. */
const ROW_H = 84;
const ROW_GAP = 24;
/** A card's swap tab: hung from its bottom edge, `TAB_IN` of it over the card. */
const TAB_W = 216;
const TAB_H = 64;
const TAB_IN = 18;

type RelicPending = Extract<PendingChoice, { kind: 'relic' }>;
type ToyRarity = 'common' | 'rare' | 'epic' | 'legendary';
const RARITIES: readonly ToyRarity[] = ['common', 'rare', 'epic', 'legendary'];
/** The places a card can have on the screen: an offer has three. */
const SLOTS: readonly number[] = [0, 1, 2];

/** What the first offer of a run looks like to the header and the reroll bar, drawn ahead of time: one free reroll, or with card swaps (`BattleInit.startPick`) none and a swap on every card. */
const FIRST_OFFER: RelicPending = { kind: 'relic', options: [], freeRerolls: 1, picksLeft: 1, paidRerollUsed: false };
const FIRST_SWAP_OFFER: RelicPending = { ...FIRST_OFFER, freeRerolls: 0, swaps: [1, 1, 1], spare: 1 };

/** One strip of tape per card, a different print for each rarity so a row of cards is never one flat colour. */
const TAPE: Record<ToyRarity, { name: TapeName; pattern: 'dots' | 'gingham' | 'stripes' }> = {
  common: { name: 'sky', pattern: 'dots' },
  rare: { name: 'green', pattern: 'gingham' },
  epic: { name: 'pink', pattern: 'dots' },
  legendary: { name: 'yellow', pattern: 'stripes' },
};

export class RelicScreen {
  private readonly scaffold: ScreenScaffold;
  /** Folds the screen into a button so the board can be read before a toy is chosen. */
  private readonly dock: PeekDock;
  private readonly bag = new TweenBag();
  private readonly seed = paperSeed();
  private release: (() => void) | null = null;
  private cards: PressCard[] = [];
  /** "Act n cleared" and the line under it, built once and re-worded when the act or the line changes. */
  private head: { root: Container; act: PaperLabel; line: PaperLabel; texts: [string, string] } | null = null;
  private busy = false;
  /** The ribbon's class choice is up: a second tap on a card must not open another. */
  private choosing = false;
  private shown = false;
  private dead = false;
  private optionKey = '';
  /** What the reroll bar was built for (the button, its text): the bar is rebuilt only when the offer wants something else. */
  private rerollSig = '';
  /** Counts the renders: a card whose building was put off belongs to the render that asked for it, not to a later one. */
  private generation = 0;
  /** The photo frames made so far, by rarity and slot: the part of a card that does not depend on the toy, kept between offers. */
  private readonly frames = new Map<string, Container>();
  private readonly pooled = new Set<Container>();
  private readonly frameOf = new WeakMap<PressCard, Container>();
  private readonly offResize: () => void;
  /** The cards' scale: below 1 on a screen too short for them and the row under them. */
  private k = 1;
  /** The gap between cards: wider while the swap tabs hang between them. */
  private gap = GAP;
  /** "See the board", under the cards. */
  private readonly peekBtn: Button;

  /**
   * `idle` builds the screen hidden and waits for `open()`; otherwise it opens at once.
   * `onClose` runs each time the offer is answered and the screen goes back to sleep.
   */
  constructor(
    private readonly env: HudEnv,
    private readonly onClose?: () => void,
    idle = false,
  ) {
    this.scaffold = new ScreenScaffold({ title: t('hud.relic.title'), scroll: false, actionBarHeight: 150, padding: 24 });
    this.scaffold.visible = false;
    this.dock = new PeekDock({
      layout: () => computeBattleLayout(game.w, game.h, game.safeTop, game.safeBottom),
      fold: (k, to) => this.fold(k, to),
      live: (on) => (this.scaffold.interactiveChildren = on),
    });
    // Under the cards, large and yellow: a corner of the header was too easy to miss.
    this.peekBtn = this.dock.toggle({ style: 'mustard', height: ROW_H, font: 32 });
    this.scaffold.content.addChild(this.peekBtn);
    game.popupLayer.addChild(this.scaffold, this.dock.layer);
    this.offResize = game.events.on('resize', () => {
      this.dock.layout();
      this.render();
    });
    if (!idle) this.open();
  }

  /** True from the moment an offer is shown until it is answered. */
  get isOpen(): boolean {
    return this.shown;
  }

  /** The screen is folded away so the board can be read. */
  get peeking(): boolean {
    return this.dock.peeking;
  }

  /** Show the screen for the pending offer (a second offer while it is up, a reroll or a second pick, only re-reads it). */
  open(): void {
    if (this.dead) return;
    if (this.shown) {
      this.render();
      return;
    }
    this.shown = true;
    // On top of whatever was added to the popup layer while the screen slept.
    game.popupLayer.addChild(this.scaffold, this.dock.layer);
    this.dock.layout();
    this.release = this.env.holdPause();
    void this.scaffold.show(true);
    this.render();
  }

  /**
   * The work that makes the first opening cheap, as pieces small enough for the warm-up queue (src/fx/warm.ts), each safe to run at any time before
   * the offer or never: the screen's own paper and header, the reroll bar, one photo frame per rarity and slot (4 x 3), each drawn once into
   * a hidden target, and with card swaps the two kinds of swap tab, drawn once and let go.
   */
  prewarm(): Array<() => void> {
    const { init } = this.env.battle;
    // At the stakes with no free reroll the cards come with no swap either (the simulation's free swaps), and the header does not offer one.
    const first = !init.startPick ? FIRST_OFFER : stakeRules(init.stake).freeRerolls > 0 ? FIRST_SWAP_OFFER : { ...FIRST_SWAP_OFFER, swaps: [0, 0, 0] };
    const steps: Array<() => void> = [
      () => {
        if (this.dead || this.shown) return;
        this.ensureHead(first);
        renderOnce(this.scaffold);
      },
      () => {
        if (this.dead || this.shown) return;
        // The bar an earlier offer of this battle left is the one the next offer wants (free rerolls and the paid one count for the whole run); a capsule's left none.
        if (!this.rerollSig || this.rerollSig === 'capsule') this.buildReroll(first);
        renderOnce(this.scaffold.actionBar);
      },
    ];
    if (init.startPick) {
      // A label's text is cached per button (its style is its own), so the tabs are let go: their icon and font are ready, and their textures
      // go back to the pool for the offer's own tabs.
      steps.push(() => {
        if (this.dead) return;
        for (const left of [1, 0]) {
          const tab = swapTab(left);
          renderOnce(tab);
          tab.destroy({ children: true });
        }
      });
    }
    for (const rarity of RARITIES) {
      for (const slot of SLOTS) {
        steps.push(() => {
          // A frame a card is wearing has been drawn.
          if (this.dead || this.frames.get(`${rarity}:${slot}`)?.parent) return;
          renderOnce(this.takeFrame(rarity, slot));
        });
      }
    }
    return steps;
  }

  private pending(): RelicPending | null {
    const p = this.env.battle.pending;
    return p && p.kind === 'relic' ? p : null;
  }

  /** The header: built the first time, then only re-worded when the act or the line changed. */
  private ensureHead(p: RelicPending | null): Container {
    const act = this.env.battle.act;
    // The tutorial's first toy choice says what toys are in the line under the title.
    const line = this.env.lessonOn('toys')
      ? topicTeach('toys')
      : p && p.picksLeft > 1
        ? t('hud.relic.many', { n: p.picksLeft })
        : t(p?.spare && p.swaps?.some((n) => n > 0) ? 'hud.relic.oneSwap' : 'hud.relic.one');
    // A lucky cat's toy capsule opens this screen in the middle of a wave: its heading is the capsule's cry, not "stage cleared", and the line under it names the skill.
    // The pick before the first wave follows no stage.
    const texts: [string, string] =
      p?.source === 'capsule'
        ? [`${t('sp.capsule.toy.a')} ${t('sp.capsule.toy.b')}`, t('sp.capsule.name')]
        : [p?.source === 'start' ? t('hud.relic.start') : t('hud.relic.cleared', { act }), line];
    const w = this.scaffold.contentWidth;
    let head = this.head;
    if (!head) {
      const root = new Container();
      const a = new PaperLabel({ text: texts[0], size: 44, paper: 'primary', padX: 44, padY: 12, maxWidth: w - 20, seed: this.seed });
      const b = new PaperLabel({ text: texts[1], size: 28, paper: Color.paper, padX: 28, padY: 8, maxWidth: w - 20, seed: this.seed + 1 });
      root.addChild(a, b);
      this.scaffold.content.addChild(root);
      head = { root, act: a, line: b, texts };
      this.head = head;
    } else {
      const labels = [head.act, head.line];
      for (let i = 0; i < labels.length; i++) {
        const label = labels[i] as PaperLabel;
        label.setMaxWidth(w - 20);
        if (head.texts[i] !== texts[i]) label.setText(texts[i] as string);
      }
      head.texts = texts;
    }
    head.act.position.set(w / 2, 42);
    head.line.position.set(w / 2, 100);
    return head.root;
  }

  /** Rebuild from battle.pending. Call after a reroll or a pick. */
  render(): void {
    if (!this.shown) return;
    const p = this.pending();
    if (!p) {
      this.close();
      return;
    }
    this.dock.setLock('lesson', this.env.lessonOn('toys'));
    const key = p.options.join(',');
    const fresh = key !== this.optionKey;
    // A card whose toy is the one it showed before (the others of a swap) is rebuilt where it stands, not dealt again.
    const before = this.optionKey.split(',');
    const moved = (i: number): boolean => fresh && p.options[i] !== before[i];
    this.optionKey = key;
    // A card still being dealt must lose its tween with it: a tween writing to a destroyed container throws on every frame.
    // A reroll sends the old cards off before the new ones are dealt; any other rebuild just replaces them.
    const sendOff = fresh && this.cards.length > 0 && !motion.reduced;
    this.cards.forEach((c, i) => {
      this.bag.killKeyed(c);
      if (sendOff && moved(i)) this.farewell(c);
      else this.dropCard(c);
    });
    this.cards = [];

    // The cards shrink on a short screen so the row under them fits; tall screens: the stack and the row sit a little above the middle
    // instead of leaving a hole under them.
    // Swap tabs hang below each card, so the cards spread to make room for them.
    const tab = p.swaps && p.spare ? TAB_H - TAB_IN : 0;
    this.gap = GAP + tab;
    const stack = 3 * CARD_H + 2 * this.gap + tab;
    const room = this.scaffold.viewportHeight - 48 - TOP - ROW_GAP - ROW_H;
    const k = Math.min(1, room / stack);
    this.k = k;
    const dy = Math.round(Math.max(0, room - stack * k) * 0.4);
    this.ensureHead(p).y = dy;
    this.peekBtn.position.set(this.scaffold.contentWidth / 2, dy + TOP + stack * k + ROW_GAP + ROW_H / 2);

    const best = this.bestIndex(p);
    const generation = ++this.generation;
    const wait = sendOff ? FAREWELL : 0;
    const spread = fresh && !motion.reduced;
    // A new offer is dealt card by card (0.08 s apart), so each card is also BUILT just ahead of its own deal, and the reroll offer after the last:
    // three cards of text and the buttons built in one frame are a hitch, one a frame is a third of it each.
    p.options.forEach((id, i) => {
      const deal = moved(i);
      if (i === 0 || !spread || !deal) {
        this.buildCard(id, i, best, dy, wait, deal);
        return;
      }
      this.bag.call(i * BUILD_GAP, () => {
        if (this.shown && this.generation === generation) this.buildCard(id, i, best, dy, wait, deal);
      });
    });
    if (!spread) {
      this.buildReroll(p);
      return;
    }
    this.bag.call(p.options.length * BUILD_GAP, () => {
      const now = this.pending();
      if (this.shown && this.generation === generation && now) this.buildReroll(now);
    });
  }

  /** One toy card: the photo frame, the toy on its mat, the name, the rarity tag, the description, and the tutorial's "recommended" flag. */
  private buildCard(id: RelicPending['options'][number], i: number, best: number, dy: number, wait: number, fresh: boolean): void {
    const content = this.scaffold.content;
    const w = this.scaffold.contentWidth;
    const def = relicDef(id);
    const card = new PressCard(CARD_W, CARD_H, () => this.pick(i), { holdLimit: Infinity });
    card.position.set(w / 2, dy + TOP + (CARD_H / 2 + i * (CARD_H + this.gap)) * this.k);
    card.scale.set(this.k);
    const frame = this.takeFrame(def.rarity, i);
    this.frameOf.set(card, frame);
    card.addChild(frame);
    const p = this.pending();
    const left = p?.swaps && p.spare ? (p.swaps[i] ?? 0) : null;
    const icon = relicIcon(id, 134, def.rarity);
    icon.position.set(-CARD_W / 2 + MAT_PAD + MAT / 2, 4);
    const rar = Rarity[def.rarity];
    const textX = -CARD_W / 2 + MAT_PAD + MAT + 26;
    const name = uiLabel(t(def.nameKey), { size: 40, anchorX: 0, align: 'left' });
    name.position.set(textX, -52);
    fitLabel(name, CARD_W / 2 - 20 - textX - 150, 40, 0.7);
    const tag = new Container();
    const tagLabel = uiLabel(rarityName(def.rarity), { size: 24, color: Color.inkDeep });
    const tagW = tagLabel.width + 28;
    const tagBg = new Graphics();
    drawPaper(tagBg, -tagW / 2, -17, { w: tagW, h: 34, kind: 'pill', fill: rar.color, edge: rar.dark, shadow: 3, grain: false, seed: this.seed + 20 + i });
    tag.addChild(tagBg, tagLabel);
    tag.position.set(CARD_W / 2 - 34 - tagW / 2, -52);
    const text = def.descText();
    const desc = uiLabel(text, { size: 27, wrap: CARD_W / 2 - 30 - textX, lineHeight: 34, anchorX: 0, anchorY: 0, align: 'left' });
    desc.position.set(textX, -22);
    card.addChild(icon, name, tag, desc);
    // "Purr +2" means nothing to a new player (tester feedback): a toy that pays in purr shows its picture and what it is for under the text.
    if (text.toLowerCase().includes(t('guide.purr.title').toLowerCase())) {
      const purr = drawIcon('purr', 34);
      const note = uiLabel(t('hud.relic.purrNote'), { size: 22, color: Color.inkSoft, anchorX: 0, align: 'left' });
      fitLabel(note, CARD_W / 2 - 30 - textX - 42, 22, 0.8);
      const y = Math.min(CARD_H / 2 - 30, desc.y + desc.height + 26);
      purr.position.set(textX + 17, y);
      note.position.set(textX + 42, y);
      card.addChild(purr, note);
    }
    if (this.env.tutorial && i === best) {
      const rec = new Tag({ text: t('hud.recommend'), style: 'mustard', shape: 'flag', fontSize: 24, tilt: 0.1 });
      rec.position.set(CARD_W / 2 - 90, CARD_H / 2 - 20);
      card.addChild(rec);
    }
    if (left !== null) this.swapControl(card, i, left);
    content.addChild(card);
    // By slot, not in build order: after a swap the moved card is built last, and a pick reads its card by slot.
    this.cards[i] = card;
    if (fresh && !motion.reduced) this.deal(card, i, wait);
  }

  /**
   * A card's own swap control, a tab hung from the card's bottom edge, which never picks the card. A card with two swaps (after the paid one)
   * wears the count; one with none keeps the tab greyed, so a spent swap reads as spent and not as gone.
   */
  private swapControl(card: PressCard, i: number, left: number): void {
    const btn = swapTab(left);
    btn.position.set(CARD_W / 2 - 40 - TAB_W / 2, CARD_H / 2 + TAB_H / 2 - TAB_IN);
    // The card's hit area would prune the half of the tab below it.
    const own = card.hitArea as Rectangle;
    const hit = btn.hitArea as Rectangle;
    card.hitArea = { contains: (px: number, py: number) => own.contains(px, py) || hit.contains(px - btn.x, py - btn.y) };
    const keep = (e: FederatedPointerEvent): void => e.stopPropagation();
    btn.on('pointerdown', keep).on('pointerup', keep);
    btn.onTap(() => this.swap(i));
    card.addChild(btn);
  }

  /** The photo frame a card of this rarity in this slot wears: the one kept from before when it is free, else a new one (kept when the slot had none). */
  private takeFrame(rarity: ToyRarity, slot: number): Container {
    const key = `${rarity}:${slot}`;
    const kept = this.frames.get(key);
    if (kept && !kept.destroyed && !kept.parent) return kept;
    const made = this.frame(rarity, slot);
    if (!kept) {
      this.frames.set(key, made);
      this.pooled.add(made);
    }
    return made;
  }

  /** A card is going: its frame goes back to the shelf, everything else on it is destroyed. */
  private dropCard(card: PressCard): void {
    const frame = this.frameOf.get(card);
    if (frame && this.pooled.has(frame)) card.removeChild(frame);
    this.frameOf.delete(card);
    card.destroy({ children: true });
  }

  /** The photo frame: cream border, a mat in the rarity colour holding the toy, and the ornaments that pile up with rarity. */
  private frame(rarity: ToyRarity, i: number): Container {
    const c = new Container();
    const g = new Graphics();
    const rar = Rarity[rarity];
    const idx = RARITIES.indexOf(rarity);
    const seed = this.seed + 10 + i * 4;
    const x = -CARD_W / 2;
    const y = -CARD_H / 2;
    const card = { w: CARD_W, h: CARD_H, radius: 34, fill: Color.paperLight, edge: Color.kraftDark, shadow: 7, seed } as const;
    drawPaper(g, x, y, card);
    const mx = x + MAT_PAD;
    const my = -MAT / 2 + 4;
    const mat = { w: MAT, h: MAT, radius: MAT_RADIUS, fill: rar.color, edge: rar.dark, grain: false, seed: seed + 1, wobble: 0.7 } as const;
    drawPaperFace(g, mx, my, mat);
    drawPaperFace(g, mx + 14, my + 14, { w: MAT - 28, h: MAT - 28, radius: 18, fill: mixColor(rar.light, Color.paper, 0.62), edge: rar.dark, grain: false, seed: seed + 2, wobble: 0.6 });
    if (idx >= 1) drawDashedInset(g, x, y, card, 8, { color: rar.dark, width: 2.5, dash: 12, gap: 9, alpha: 0.8, seed: seed + 3 });
    if (idx >= 2) {
      // Photo-corner mounts, cut from the mat's own outline so none can poke out of its rounded corners.
      const mount = idx === 3 ? RARITY_GOLD : rar.dark;
      for (const cap of photoCorners(paperOutline(mx, my, mat), MAT_RADIUS, MOUNT_LEG)) g.poly(cap).fill(mount);
    }
    c.addChild(g);
    const pin = TAPE[rarity];
    const tape = tapeStrip({ name: pin.name, pattern: pin.pattern, w: 124, h: 32, angle: i % 2 === 0 ? -3 : 3, seed });
    tape.position.set(0, y + 2);
    c.addChild(tape);
    return c;
  }

  /** Highest rarity first: the card the tutorial points at. */
  private bestIndex(p: RelicPending): number {
    let best = 0;
    p.options.forEach((id, i) => {
      if (RARITIES.indexOf(relicDef(id).rarity) > RARITIES.indexOf(relicDef(p.options[best] ?? id).rarity)) best = i;
    });
    return best;
  }

  /** A card that is not wanted any more slips down and fades, then goes; it takes no taps meanwhile. */
  private farewell(card: PressCard): void {
    const y0 = card.y;
    card.eventMode = 'none';
    this.bag.runKeyed(card, {
      duration: FAREWELL,
      ease: Ease.cubicIn,
      onUpdate: (k) => {
        if (card.destroyed) return;
        card.alpha = 1 - k;
        card.y = y0 + 30 * k;
      },
      onComplete: () => {
        if (!card.destroyed) this.dropCard(card);
      },
    });
  }

  private deal(card: PressCard, i: number, wait = 0): void {
    const y1 = card.y;
    card.y = y1 + 140;
    card.alpha = 0;
    this.bag.runKeyed(card, {
      duration: 0.28,
      delay: wait + 0.05 + i * 0.08,
      ease: Ease.backOut,
      onUpdate: (k) => {
        card.y = y1 + 140 * (1 - k);
        card.alpha = Math.min(1, k * 3);
      },
      onComplete: () => {
        card.y = y1;
        card.alpha = 1;
      },
    });
  }

  // ───────────────────────── peeking ─────────────────────────

  /** The screen `k` of the way into the way-back button: it shrinks into it about its own centre, and what is under it shows. */
  private fold(k: number, to: Point): void {
    const centre = { x: game.w / 2, y: game.h / 2 };
    const pose = foldPose(k, centre, to);
    const sc = this.scaffold;
    sc.pivot.set(k > 0 ? centre.x : 0, k > 0 ? centre.y : 0);
    sc.position.set(k > 0 ? pose.x : 0, k > 0 ? pose.y : 0);
    sc.scale.set(pose.scale);
    sc.alpha = pose.alpha;
    // The screen's baked parts (header paper, buttons) keep drawing at their last pose once alpha reaches 0: switch it off instead.
    sc.visible = k < 1;
  }

  // ───────────────────────── picking ─────────────────────────

  private pick(index: number): void {
    if (this.busy || this.choosing || !this.shown || !this.dock.state.answerable) return;
    // The purebred ribbon is tied to a class chosen with the pick: Back from that sheet returns to the offer with nothing taken.
    if (this.pending()?.options[index] === 'purebred_ribbon') {
      this.choosing = true;
      void this.env.modal(new RibbonClassPopup(this.env)).then((cls) => {
        this.choosing = false;
        if (cls && this.shown) this.take(index, cls);
      });
      return;
    }
    this.take(index);
  }

  /** Takes the card `index` (the ribbon with its class) and flies the toy to the shelf. */
  private take(index: number, cls?: ClassId): void {
    const { ctx, battle } = this.env;
    const p = this.pending();
    const id = p?.options[index];
    const card = this.cards[index];
    const def = id ? relicDef(id) : null;
    const fail = ctx.command('pickRelic', () => battle.pickRelic(index, cls ? { cls } : undefined));
    if (fail !== null || !id || !def || !card) return;
    flyTo({
      from: card,
      to: ctx.anchor('relics'),
      count: 1,
      make: () => relicIcon(id, 80, def.rarity),
      burstSeconds: TOY_BURST,
      flight: [TOY_FLY, TOY_FLY],
      hang: [TOY_HANG, TOY_HANG],
    });
    this.cards.forEach((c, i) => {
      if (i !== index) this.bag.runKeyed(c, { duration: 0.18, ease: Ease.cubicIn, onUpdate: (k) => (c.alpha = 1 - k) });
    });
    // The toy flies from its card for the next 0.2 s: the screen is not to be folded away from under it.
    this.dock.setLock('deciding', true);
    this.bag.call(0.2, () => {
      this.dock.setLock('deciding', false);
      this.render();
    });
  }

  /** One card swapped for another toy; the new offer reaches the HUD as an event, which deals only that card again. */
  private swap(index: number): void {
    if (this.busy || !this.shown || !this.dock.state.answerable) return;
    const { ctx, battle } = this.env;
    if (ctx.command('swapRelic', () => battle.swapRelic(index)) === null) audio.play('whoosh');
  }

  // ───────────────────────── reroll ─────────────────────────

  private buildReroll(p: RelicPending): void {
    const bar = this.scaffold.actionBar;
    const { battle, sandbox } = this.env;
    // A toy capsule's pick cannot be rerolled (the simulation refuses it too): no reroll row at all, and the next stage's pick builds its own again.
    if (p.source === 'capsule') {
      if (this.rerollSig !== 'capsule') bar.removeChildren().forEach((c) => c.destroy({ children: true }));
      this.rerollSig = 'capsule';
      return;
    }
    const free = p.freeRerolls;
    // With card swaps the paid offer is "one more swap for every card": nothing to buy when no toy is left to swap in.
    const paidUsed = p.paidRerollUsed || battle.init.mode === 'daily' || (p.swaps !== undefined && !p.spare);
    const label = t(p.swaps ? 'hud.relic.more' : 'hud.relic.reroll');
    const route = free > 0 || paidUsed || sandbox || this.env.tutorial ? 'none' : offerRoute(ads.status('relic_reroll').reason, false);
    // With card swaps a spent paid reroll leaves the bar empty: "the reroll is used" would read as if the swaps were gone too.
    const sig = `${free > 0 ? `free ${t('hud.relic.free', { n: free })}` : paidUsed ? (p.swaps ? 'swaps' : 'used') : sandbox ? 'test' : `paid ${route}`}|${label}`;
    if (sig === this.rerollSig) return;
    this.rerollSig = sig;
    bar.removeChildren().forEach((c) => c.destroy({ children: true }));

    if (free > 0) {
      const btn = new Button({ label: t('hud.relic.reroll'), sublabel: t('hud.relic.free', { n: free }), icon: 'reroll', style: 'info', width: 420, height: 104, fontSize: 40 });
      btn.onTap(() => this.reroll(false));
      bar.addChild(btn);
      return;
    }
    if (paidUsed) {
      if (!p.swaps) bar.addChild(uiLabel(t('hud.relic.noMore'), { size: 28 }));
      return;
    }
    if (sandbox) {
      const btn = new Button({ label, sublabel: t('hud.relic.test'), icon: 'reroll', style: 'info', width: 420, height: 104, fontSize: 40 });
      btn.onTap(() => this.reroll(true));
      bar.addChild(btn);
      return;
    }
    if (route === 'none') return;
    const gems = new Button({ label, sublabel: '10', sublabelIcon: 'gem', icon: 'reroll', style: 'mustard', width: route === 'ad' ? 300 : 420, height: 104, fontSize: 36 });
    gems.onTap(() => this.pay('gems', gems));
    if (route === 'ad') {
      const ad = new Button({ label, sublabel: t('hud.ad'), icon: 'ad', style: 'success', width: 340, height: 104, fontSize: 36 });
      ad.onTap(() => this.pay('ad', ad));
      ad.position.set(-170 - 8, 0);
      gems.position.set(150 + 8, 0);
      bar.addChild(ad);
    }
    bar.addChild(gems);
  }

  private reroll(paid: boolean): void {
    if (this.busy || !this.dock.state.answerable) return;
    const { ctx, battle } = this.env;
    const fail = ctx.command('rerollRelics', () => battle.rerollRelics(paid));
    // The new offer reaches the HUD as an event, which rebuilds this screen: a second render here would redo the cards undealt.
    if (fail === null) audio.play('whoosh');
  }

  private async pay(via: 'ad' | 'gems', btn: Button): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    btn.setBusy(true);
    // The offer is not to be folded away while a payment is on its way: the reroll it buys lands on the screen the player is looking at.
    this.dock.setLock('deciding', true);
    const r = await profile.pay('relic_reroll', via);
    this.busy = false;
    this.dock.setLock('deciding', false);
    if (!this.shown) return;
    btn.setBusy(false);
    if (!r.ok) {
      toast(t(errorKey(r.error)), 'warning');
      return;
    }
    // Paid for: a resume from a save older than this reroll gives it back.
    void profile.notePaidReroll();
    this.reroll(true);
  }

  /** The offer is answered: the screen fades out and sleeps, keeping its paper, its header and its frames for the next act. */
  private close(): void {
    if (!this.shown) return;
    this.shown = false;
    this.optionKey = '';
    this.release?.();
    this.release = null;
    this.bag.killAll();
    this.onClose?.();
    // A screen that is folded away has nothing to fade out: it comes back to rest and goes in the same breath.
    const folded = this.dock.peeking;
    this.dock.reset();
    void this.scaffold.hide(!folded).then(() => {
      if (this.shown || this.dead) return;
      // forEach: a card still waiting for its build leaves a hole.
      this.cards.forEach((c) => this.dropCard(c));
      this.cards = [];
    });
  }

  destroy(): void {
    if (this.dead) return;
    this.dead = true;
    this.shown = false;
    this.offResize();
    this.release?.();
    this.release = null;
    this.bag.killAll();
    this.dock.destroy();
    // Frames on the shelf are not in the tree and would not be destroyed with the screen.
    for (const frame of this.pooled) if (!frame.parent && !frame.destroyed) frame.destroy({ children: true });
    this.pooled.clear();
    this.frames.clear();
    if (!this.scaffold.destroyed) this.scaffold.destroy({ children: true });
  }
}

/** A card's swap tab on its own: `left` swaps on it. */
function swapTab(left: number): Button {
  const on = left > 0;
  return new Button({
    icon: 'reroll', style: 'info', enabled: on, disabledMark: 'none', badge: left > 1 ? left : undefined,
    label: t(on ? 'hud.relic.swapTap' : 'hud.relic.swapUsed'), width: TAB_W, height: TAB_H, fontSize: 28,
  });
}
