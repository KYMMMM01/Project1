/**
 * "Continue?": offered once after a defeat that can still be revived. A full screen with the effect
 * spelled out on one paper page, one ad button, one gem button and a plain way out. Sandbox runs
 * continue for free, and so does a run whose revive was paid for and then lost with the app (PendingRun.paidRevive).
 */
import { Container, Graphics } from 'pixi.js';
import { game } from '@/core/game';
import { t } from '@/core/i18n';
import { Ease } from '@/core/tween';
import { errorKey, profile } from '@/meta';
import { ads } from '@/platform';
import { Button, Color, drawDashedInset, drawIcon, drawPaintFill, motion, paperShape, paperSeed, ScreenScaffold, tapeStrip, toast, TweenBag, uiLabel } from '@/ui';
import type { HudEnv } from '../env';
import { offerRoute, wavesReached } from '../policy';
import type { LossReason } from '@/game';

/** Gems the continue costs when no ad is used (the meta layer owns the real price). */
const GEMS = 30;

/** Nothing to pay: a sandbox run, or a revive already paid for. */
function free(env: HudEnv): boolean {
  return env.sandbox || profile.pendingRun?.paidRevive === true;
}

/** True when the screen should be shown at all: a revive exists and an offer route is open. */
export function canOfferContinue(env: HudEnv): boolean {
  if (!env.battle.canRevive()) return false;
  if (free(env)) return true;
  return offerRoute(ads.status('revive').reason, false) !== 'none';
}

/** Show the screen. `onDone(true)` once the run was revived, `onDone(false)` when the player gave up. */
export function openContinue(env: HudEnv, reason: LossReason | null, onDone: (continued: boolean) => void): void {
  const scaffold = new ScreenScaffold({ title: t('hud.cont.title'), scroll: false, actionBarHeight: 0 });
  game.popupLayer.addChild(scaffold);
  const release = env.holdPause();
  const bag = new TweenBag();
  let finished = false;
  const w = scaffold.contentWidth;

  const finish = (continued: boolean): void => {
    if (finished) return;
    finished = true;
    release();
    bag.killAll();
    void scaffold.hide(true).then(() => {
      scaffold.destroy({ children: true });
      onDone(continued);
    });
  };

  // Everything hangs from one column, which is set lower once its height is known: the page and its buttons sit in the middle of the screen, not at the top.
  const c = new Container();
  scaffold.content.addChild(c);
  const stats = env.battle.getStats();
  const heart = drawIcon('heart', 150);
  heart.position.set(w / 2, 150);
  const where = uiLabel(t('hud.cont.where', { n: wavesReached(env.battle.wave, stats.wavesCleared, stats.totalWaves), total: stats.totalWaves || '-' }), { size: 34 });
  where.position.set(w / 2, 280);
  const why = uiLabel(t(reason === 'boss_timeout' ? 'hud.cont.why.boss' : 'hud.cont.why.over'), {
    size: 30, wrap: w - 100, lineHeight: 40, color: Color.inkSoft,
  });
  why.position.set(w / 2, 344);
  const again = env.ctx.run.lost !== undefined;
  const fix = uiLabel(t(again ? 'hud.cont.fix.again' : reason === 'boss_timeout' ? 'hud.cont.fix.boss' : 'hud.cont.fix.over'), { size: 32, wrap: w - 160, lineHeight: 42 });
  fix.position.set(w / 2, 444);

  // One cream page holds the story; the effect of continuing is marked with a stroke of yellow marker.
  const pageH = Math.round(fix.y + fix.height / 2 + 54);
  const page = new Container();
  const paper = { w: w - 16, h: pageH - 16, radius: 28, fill: Color.paper, seed: paperSeed() } as const;
  page.addChild(paperShape(paper));
  page.position.set(w / 2, pageH / 2 + 8);
  const marker = new Graphics();
  drawPaintFill(marker, 56, fix.y - fix.height / 2 - 14, w - 112, fix.height + 28, Color.mustard);
  marker.alpha = 0.8;
  const cut = new Graphics();
  // The page is 8 px in from the screen's sides and top: the line is its cut edge moved 14 px inward.
  drawDashedInset(cut, 8, 8, paper, 14);
  const tape = tapeStrip({ name: 'sky', w: 120, h: 30, angle: -3, pattern: 'dots' });
  tape.position.set(w / 2, 16);
  c.addChild(page, cut, tape, marker, heart, where, why, fix);

  const revive = (btn: Button, via: 'ad' | 'gems' | null): void => {
    void (async () => {
      btn.setBusy(true);
      if (via) {
        const r = await profile.pay('revive', via);
        // Paid for: a resume from a save older than this revive gives it back.
        if (r.ok) void profile.notePaidRevive();
        if (finished) return;
        if (!r.ok) {
          btn.setBusy(false);
          toast(t(errorKey(r.error)), 'warning');
          return;
        }
      }
      btn.setBusy(false);
      const fail = env.ctx.command('revive', () => env.battle.revive());
      if (fail === null) finish(true);
    })();
  };

  let y = pageH + 120;
  if (free(env)) {
    if (!env.sandbox) {
      const paid = uiLabel(t('hud.cont.paid'), { size: 28, wrap: w - 100, color: Color.inkSoft });
      paid.position.set(w / 2, pageH + 36);
      c.addChild(paid);
    }
    const go = new Button({ label: t('hud.cont.go'), icon: 'play', style: 'success', width: 560, height: 120, fontSize: 46 });
    go.position.set(w / 2, y);
    go.onTap(() => revive(go, null));
    c.addChild(go);
    y += 150;
  } else {
    const adReason = ads.status('revive').reason;
    // A lost run opens here right after the app starts, before the first ad has loaded: its button waits for the ad instead of being left out.
    const loading = again && adReason === 'unavailable';
    if (loading || offerRoute(adReason, false) === 'ad') {
      const ad = new Button({ label: t('hud.cont.ad'), icon: 'ad', style: 'success', width: 560, height: 120, fontSize: 42, disabledMark: 'none' });
      ad.position.set(w / 2, y);
      ad.onTap(() => revive(ad, 'ad'));
      c.addChild(ad);
      if (loading) {
        ad.setEnabled(false);
        ad.onDisabledTap(() => toast(t('hud.cont.ad.wait'), 'info'));
        const poll = bag.run({
          duration: 1,
          repeat: -1,
          onUpdate: () => {
            if (ads.status('revive').reason !== 'ok') return;
            ad.setEnabled(true);
            poll.kill();
          },
        });
      } else if (!motion.reduced) ad.startPulse({ times: 6 });
      y += 150;
    }
    const gem = new Button({
      label: t('hud.cont.gems'), sublabel: String(GEMS), sublabelIcon: 'gem', style: 'info', width: 560, height: 104, fontSize: 38,
      enabled: profile.data.gems >= GEMS, disabledMark: 'none',
    });
    gem.position.set(w / 2, y);
    gem.onTap(() => revive(gem, 'gems'));
    gem.onDisabledTap(() => toast(t(errorKey('not_enough_gems')), 'warning'));
    c.addChild(gem);
    y += 130;
  }
  const quit = new Button({ label: t('hud.cont.quit'), style: 'kraft', width: 360, height: 92, fontSize: 34 });
  quit.position.set(w / 2, y + 20);
  quit.onTap(() => finish(false));
  c.addChild(quit);
  c.y = Math.max(0, Math.round((scaffold.viewportHeight - (y + 20 + 92 / 2 + 6)) * 0.4));

  if (!motion.reduced) {
    // The heart beats: a scale change only, no glow.
    bag.run({
      duration: 1.4,
      repeat: -1,
      ease: Ease.sineInOut,
      yoyo: true,
      onUpdate: (k) => heart.scale.set(1 + 0.06 * k),
    });
  }
  void scaffold.show(true);
}
