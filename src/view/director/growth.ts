/**
 * Summon, merge and growth: the rarity-escalating reveal, merge bursts with a rising chain pitch,
 * moulting, the guardian awakening cut-in, synergy and upgrade sparkles, the special cells' arrival, and the
 * flourish of a new toy flying to the HUD.
 */
import { tex } from '@/core/assets';
import { t } from '@/core/i18n';
import { audio, soundPass } from '@/audio';
import { CELL_ARRIVE_GAP, CELL_LOOKS, CELL_TOUCHDOWN, awakeningCutIn } from '@/fx';
import type { ClassId, SummonSource } from '@/game';
import { classDef, relicDef, unitClass, unitDef, unitRarityIndex } from '@/game';
import { CELL_COUNT, cellCenterX, cellCenterY } from '@/game/geometry';
import type { IconName } from '@/ui/icons';
import { Color, RARITY_ORDER, Rarity } from '@/ui/theme';
import type { SfxId } from '@/audio/api';
import type { BannerService } from './banners';
import type { CurrencyService } from './currency';
import { SOFT_RING, SPARKLE_UP, STAR_POP } from './defs';
import type { MusicService } from './music';
import { CLASS_COLOR, themeOf } from './palette';
import { playTheme, themeLead } from './summonTheme';
import { DUCK_BY_TIER, SummonRate, specialRing, summonPlan } from './policy';
import type { Bus, Stage } from './stage';
import { Hue } from '@/fx/palette';
import { MERGE_SECONDS, MOLT_SECONDS, REVEAL_DELAY, SLIDE_SECONDS } from '@/view/timing';
import { tossFor } from '@/view/toss';
import { motion } from '@/ui/motion';

/** The cry of a newborn 대왕, by the first letter of the unit's id (its class: warrior, ranger, mage, trickster). */
const KING_CRY: Readonly<Record<string, SfxId>> = { w: 'cat_king_w', r: 'cat_king_r', m: 'cat_king_m', t: 'cat_king_t' };
/** The cry of a cat that awakens into a guardian, the same way. */
const GUARD_CRY: Readonly<Record<string, SfxId>> = { w: 'cat_guard_w', r: 'cat_guard_r', m: 'cat_guard_m', t: 'cat_guard_t' };

const W = Hue.cream;
const GOLD = Color.mustard;

const SUMMON_SFX: readonly SfxId[] = ['summon_common', 'summon_rare', 'summon_epic', 'summon_legendary', 'summon_mythic'];
const SUMMON_VOLUME: readonly number[] = [0.55, 0.65, 0.8, 0.95, 1];

/** Seconds an awakening or a crowning keeps the next crowning quiet (a stinger is about 1.5 s long). */
const KING_CLEAR = 3;

const CLASS_ICON: Record<ClassId, IconName> = {
  warrior: 'class_warrior',
  ranger: 'class_ranger',
  mage: 'class_mage',
  trickster: 'class_trickster',
};

export function mountGrowth(stage: Stage, on: Bus, banners: BannerService, music: MusicService, currency: CurrencyService): void {
  const ctx = stage.ctx;
  const fx = stage.fx;
  const ps = fx.ps;
  const rate = new SummonRate();
  const theme = themeOf(ctx.run.fxTheme);
  let lastBig = -99;
  let awakenCount = 0;
  /** When the last awakening and the last crowning began (director clock): the king's stinger is not played over an awakening or over another crowning. */
  let lastAwaken = -99;
  let lastKing = -99;
  let litCells: readonly number[] = [];

  /** Cosmetic summon-effect theme: a show on top of the rarity colours, never instead of them. It is timed to the cat's landing, `wait` seconds from now. */
  const themeShow = (wait: number, x: number, y: number, tier: number, lite = false): void => {
    const start = wait - themeLead(theme);
    if (start > 0) stage.laterReal(start, () => playTheme(ps, theme, x, y, tier, lite));
    else playTheme(ps, theme, x, y, tier, lite, 1, -start);
  };

  /** Reveal of the tier's recipe; legendary and better share one short version when they come close together. */
  const reveal = (x: number, y: number, tier: number, scale: number): void => {
    const plan = summonPlan(tier, false, stage.now - lastBig);
    if (tier >= 3) lastBig = stage.now;
    fx.summonReveal(x, y, tier, { quick: plan.quick || tier >= 4, scale });
    const duck = DUCK_BY_TIER[tier];
    if (duck) music.duck(duck.depth, duck.seconds);
  };

  on('summon', (e) => {
    const u = e.unit;
    const x = cellCenterX(u.cell);
    const y = cellCenterY(u.cell) - 10;
    const tier = unitRarityIndex(u.id);
    const rapid = rate.note(stage.now);
    const plan = summonPlan(tier, rapid, stage.now - lastBig);
    // Every summon sound opens with the pop of the sticker landing, so it waits for the reveal (the effect charges in silence).
    const lag = plan.thin ? 0 : (REVEAL_DELAY[plan.quick ? 2 : tier] ?? 0);
    const play = (): void => {
      if (plan.thin) {
        // Rapid tapping: the colour and the pop stay, the extra layers go.
        fx.summonReveal(x, y, 0, { color: Rarity[RARITY_ORDER[tier] ?? 'common'].color, scale: 0.9 });
      } else {
        if (tier >= 3) lastBig = stage.now;
        fx.summonReveal(x, y, tier, { quick: plan.quick });
        const duck = DUCK_BY_TIER[tier];
        if (duck) music.duck(duck.depth, duck.seconds);
      }
      const sfx = plan.popOnly ? SUMMON_SFX[0] : SUMMON_SFX[tier];
      const volume = SUMMON_VOLUME[plan.popOnly ? 0 : tier] ?? 0.6;
      if (sfx && lag > 0) stage.laterReal(lag, () => stage.play(stage.rules.summon, sfx, volume, 1, 0.03));
      else if (sfx) stage.play(stage.rules.summon, sfx, volume, 1, 0.03);
      sourceCue(e.source, x, y);
    };
    // The cat's sticker is tossed from the button first (the field flies it): the reveal starts on the frame it lands.
    const lead = tossFor(e.source, motion.reduced);
    if (lead > 0) stage.laterReal(lead, play);
    else play();
    themeShow(lead + lag, x, y, tier, plan.thin);
  });

  /** Free summons (relic, twin bells, offer picks) get a small sparkle so they read as a gift. */
  function sourceCue(source: SummonSource, x: number, y: number): void {
    if (source === 'button') return;
    ps.burst(SPARKLE_UP, x, y - 20, { colors: [W, GOLD], count: 0.8 });
  }

  on('merge', (e) => {
    const r = e.result;
    const tier = unitRarityIndex(r.id);
    const color = Rarity[RARITY_ORDER[tier] ?? 'common'].color;
    const x = cellCenterX(e.cell);
    const y = cellCenterY(e.cell) - 8;
    const step = stage.mergeLadder.next(stage.now);
    // The burst opens with a short suck that lines up with the materials travelling in (MERGE_SECONDS).
    fx.mergeBurst(x, y, color, 1 + tier * 0.08);
    stage.laterReal(MERGE_SECONDS, () => {
      stage.playStep(stage.rules.merge, tier >= 2 ? 'merge_big' : 'merge', step + tier, tier >= 2 ? 0.85 : 0.75);
    });
    if (tier >= 2) stage.laterReal(MERGE_SECONDS, () => reveal(x, y, tier, 1.15));
    // The merge that makes the top rank (대왕, 'legendary': a guardian comes only by awakening) gets its own stinger, unless an awakening is under way (its `mythic` rings then).
    if (RARITY_ORDER[tier] === 'legendary' && stage.now - lastAwaken > KING_CLEAR && stage.now - lastKing > KING_CLEAR) {
      lastKing = stage.now;
      stage.laterReal(MERGE_SECONDS, () => {
        audio.stinger('king');
        // the new 대왕 cries out in the voice of its class (2026-11-27)
        if (!soundPass.old) audio.play(KING_CRY[r.id.charAt(0)] ?? 'cat_king_w', { volume: 0.9, delay: 0.15 });
      });
    }
    themeShow(MERGE_SECONDS, x, y, tier);
    if (e.jumped) {
      // Snack stick: the unit skipped a rarity, so it gets a second ring, a rising flourish and a gold chime.
      stage.laterReal(0.2, () => {
        fx.levelUp(x, y, { color: GOLD, scale: 0.8 });
        ps.burst(STAR_POP, x, y, { colors: [W, GOLD], count: 2, scale: 1.3 });
        stage.direct('level_up', 0.55);
      });
    }
  });

  on('molt', (e) => {
    const x = cellCenterX(e.cell);
    const y = cellCenterY(e.cell) - 8;
    fx.moltPuff(x, y, { color: CLASS_COLOR[unitClass(e.result.id)] });
    // The sound peaks 0.22 s in (audio.md): started that much ahead of the sticker's pop.
    stage.laterReal(MOLT_SECONDS - 0.22, () => stage.direct('molt', 0.8));
    stage.laterReal(MOLT_SECONDS, () => stage.buzz('light'));
  });

  on('awaken', (e) => {
    // The lucky cat's guardian capsule awakens a cat for free (`e.free`): always the short banner, never the slow motion, and it does not use up
    // the long first banner that the player's own first awakening gets.
    if (!e.free) awakenCount++;
    lastAwaken = stage.now;
    const id = e.result.id;
    const x = cellCenterX(e.cell);
    const y = cellCenterY(e.cell) - 10;
    const short = e.free === true || awakenCount > 1;
    if (!short) stage.slow(0.25, 400);
    stage.direct('awaken', 0.9);
    // the new guardian cries out in its own voice (2026-11-27)
    if (!soundPass.old) audio.play(GUARD_CRY[id.charAt(0)] ?? 'cat_guard_w', { volume: 0.9, delay: 0.45 });
    fx.awakening(tex(`unit_${id}`), t(`unit.${id}.name`), {
      short,
      // A free awakening arrives uninvited, in the middle of whatever the player is doing, like a skill's own banner: it takes no taps, so the
      // pause, speed and summon buttons under it stay alive. The player's own awakening follows his action and still takes the tap that skips it.
      passThrough: e.free === true,
      tag: t('rarity.mythic'),
      color: CLASS_COLOR[unitClass(id)],
      onImpact: () => {
        fx.summonReveal(x, y, 4, { quick: true });
        themeShow(REVEAL_DELAY[2] ?? 0, x, y, 4);
        audio.stinger('mythic');
        music.duck(DUCK_BY_TIER[4]!.depth, DUCK_BY_TIER[4]!.seconds);
      },
    });
  });

  on('synergy', (e) => {
    if (e.tier <= e.previous) return;
    const color = CLASS_COLOR[e.classId];
    let n = 0;
    for (let c = 0; c < CELL_COUNT; c++) {
      const u = ctx.battle.units[c];
      if (!u || unitClass(u.id) !== e.classId) continue;
      const x = cellCenterX(c);
      const y = cellCenterY(c) - 6;
      stage.later(n * 0.04, () => {
        fx.shockwave(x, y, { color, radius: 70 + e.tier * 14 });
        ps.burst(SPARKLE_UP, x, y, { colors: [W, color], count: 1 + e.tier * 0.3 });
      });
      n++;
    }
    stage.playStep(stage.rules.ui, 'upgrade', e.tier, 0.75);
    stage.buzz('light');
    banners.push(
      'caption',
      'synergy' + e.classId,
      1,
      { title: t('director.synergy', { class: t(classDef(e.classId).nameKey), tier: e.tier }), color, icon: CLASS_ICON[e.classId] },
      0.9,
      0.15,
      0.2,
    );
  });

  /** The third step's abilities: a ring of the class's colour where the warriors roar and where a fallen enemy bursts (the stun and the damage show on the enemies). */
  on('special', (e) => {
    fx.shockwave(e.x, e.y, { color: CLASS_COLOR[e.classId], radius: specialRing(e.kind, e.radius) });
    if (e.kind === 'cry') stage.buzz('light');
  });

  // Retirement raises every class in one tick: one chime and one buzz for the lot, the sparkles still go to each class's cats.
  let classUpAt = -1;
  on('upgrade', (e) => {
    if (e.kind !== 'class' || classUpAt !== stage.now) {
      stage.direct(e.kind === 'class' ? 'upgrade' : 'level_up', 0.7);
      stage.buzz('light');
    }
    if (e.kind === 'class') classUpAt = stage.now;
    if (e.kind === 'summon') {
      fx.levelUp(360, 330, { scale: 0.9 });
      return;
    }
    if (e.classId === null) return;
    const color = CLASS_COLOR[e.classId];
    for (let c = 0; c < CELL_COUNT; c++) {
      const u = ctx.battle.units[c];
      if (u && unitClass(u.id) === e.classId) ps.burst(SPARKLE_UP, cellCenterX(c), cellCenterY(c) - 6, { colors: [W, color], count: 1.2 });
    }
  });

  /**
   * The act's special cells arrive: each new one drops in after the one before it (the field draws that, `FieldEffects`), and as it touches
   * down it throws sparkles and a ring in its own colour; one chime for the lot. Cells that were already there stay quiet.
   */
  const lightCells = (cells: readonly number[]): void => {
    const glow = CELL_LOOKS[ctx.battle.specialCell].glow;
    let fresh = 0;
    for (const c of cells) {
      if (litCells.includes(c)) continue;
      const x = cellCenterX(c);
      const y = cellCenterY(c);
      stage.later(fresh * CELL_ARRIVE_GAP + CELL_TOUCHDOWN, () => {
        ps.burst(SOFT_RING, x, y, { colors: [W, glow], scale: 0.9 });
        ps.burst(SPARKLE_UP, x, y, { colors: [W, glow, GOLD], count: 1.4, scale: 1.2 });
      });
      fresh++;
    }
    litCells = cells.slice();
    if (fresh > 0) stage.later(CELL_TOUCHDOWN, () => stage.direct('sunbeam', 0.5));
  };
  /** The cells move when an act ends, under the boss-defeated banner and the toy screen: they show when the next wave starts. */
  let cellsLater: readonly number[] | null = null;

  on('sunbeams', (e) => {
    if (stage.bossSeqActive) cellsLater = e.cells.slice();
    else lightCells(e.cells);
  });

  on('waveStart', () => {
    if (!cellsLater) return;
    const cells = cellsLater;
    cellsLater = null;
    lightCells(cells);
  });

  // The toy's icon flies from the choice card (the HUD owns that flight), so only the caption and the sound live here.
  on('relicGain', (e) => {
    stage.direct('relic_pick', 0.8);
    banners.push('caption', 'relic', 1, { title: t('director.relic', { name: t(relicDef(e.relic).nameKey) }), color: GOLD }, 0.9, 0.15, 0.2);
    // Retirement raises every class at once (the upgrade events come with it): one line says so.
    if (e.relic === 'retirement') banners.push('caption', 'retire', 1, { title: t('director.retire'), color: GOLD, icon: 'arrow_up' }, 0.9, 0.15, 0.2);
  });

  // A class quest is done (the King comes at the start of the next tick, with its own summon picture): the toy's name and the new form's.
  on('questDone', (e) => {
    const classId = unitClass(e.unit);
    const skill = unitDef(e.unit).spSkill?.id;
    stage.direct('relic_pick', 0.8);
    stage.buzz('light');
    const title = t('director.quest', { name: t(relicDef(e.relic).nameKey), skill: skill ? t(`sp.${skill}.form.name`) : '' });
    banners.push('caption', 'quest', 1, { title, color: CLASS_COLOR[classId], icon: CLASS_ICON[classId] }, 0.9, 0.15, 0.2);
  });

  on('sell', (e) => {
    // A sticker sold on the strip is far from its cell: the dust and the pay leave from where it is.
    const view = ctx.unitView(e.unit.uid);
    const g = view ? view.getGlobalPosition() : null;
    const at = g ? ctx.layers.fxFront.toLocal(g) : null;
    const x = at ? at.x : cellCenterX(e.cell);
    const y = at ? at.y : cellCenterY(e.cell);
    fx.dustPuff(x, y, { scale: 0.9 });
    fx.coinBurst(x, y - 10, { count: 6, scale: 0.8 });
    if (g) {
      const scene = ctx.layers.overlay.toLocal(g);
      currency.claimSale(scene.x, scene.y);
    } else currency.claimSale(ctx.toSceneX(x), ctx.toSceneY(y));
    stage.direct('sell', 0.8);
    stage.buzz('light');
  });

  // The sticker hops for SLIDE_SECONDS and lands with a squash: the dust, the sound and the buzz belong to the landing.
  on('move', (e) => {
    stage.laterReal(SLIDE_SECONDS * 0.85, () => {
      fx.dustPuff(cellCenterX(e.to), cellCenterY(e.to) + 18, { scale: 0.7 });
      stage.play(stage.rules.ui, 'place', 0.5, 1, 0.04);
      stage.buzz('tap');
    });
  });

  on('swap', (e) => {
    // A trade is a double slide (the page-turn sound), so it is told apart from a plain move by ear.
    stage.laterReal(SLIDE_SECONDS * 0.85, () => {
      fx.dustPuff(cellCenterX(e.a.cell), cellCenterY(e.a.cell) + 18, { scale: 0.6 });
      fx.dustPuff(cellCenterX(e.b.cell), cellCenterY(e.b.cell) + 18, { scale: 0.6 });
      stage.play(stage.rules.ui, 'ui_tab', 0.8, 1, 0.03);
      stage.buzz('tap');
    });
  });

  stage.onDestroy(() => {
    if (awakeningCutIn.playing) awakeningCutIn.destroy();
  });
}
