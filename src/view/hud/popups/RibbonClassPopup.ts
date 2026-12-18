/**
 * The purebred ribbon's choice: which class the ribbon is tied to for the whole run. One paper row per class the run allows, each with the class's
 * glyph and name and its third synergy step as it will read at the ribbon's multiplier. A tap answers with that class; Back, the close button and
 * a tap beside the sheet answer null (the toy pick stays open and nothing was taken).
 */
import { Graphics } from 'pixi.js';
import { t } from '@/core/i18n';
import { classDef, relicSpec, type ClassId } from '@/game';
import { Color, drawIcon, drawPaper, fitLabel, Panel, paperSeed, Popup, uiLabel } from '@/ui';
import type { HudEnv } from '../env';
import { balanceWrap, CLASS_ACCENT, CLASS_ICON, PressCard } from '../kit';

const W = 680;
const ROW_W = 628;
const ROW_H = 130;
const ROW_GAP = 12;
const ROWS_Y = 196;
const TEXT_X = 226;

/** The ribbon's multiplier as the number the texts print ("1.5"). */
function ribbonTimes(): number {
  return 1 + (relicSpec('purebred_ribbon').fx.ribbonScale ?? 0);
}

export class RibbonClassPopup extends Popup<ClassId | null> {
  constructor(env: HudEnv) {
    super({ dismissResult: null, priority: 1 });
    const choices = env.battle.ribbonChoices();
    const x = ribbonTimes();
    const h = ROWS_Y + choices.length * (ROW_H + ROW_GAP) + 30;
    const panel = new Panel({ width: W, height: h, title: t('hud.ribbon.title'), onClose: () => this.close() });
    const c = panel.content;
    const seed = paperSeed();
    const info = uiLabel(t('hud.ribbon.sub', { x, n: relicSpec('purebred_ribbon').fx.ribbonKinds ?? 0 }), { size: 26, wrap: W - 100, lineHeight: 34 });
    balanceWrap(info, W - 100);
    info.position.set(W / 2, 128);
    c.addChild(info);

    choices.forEach((id, i) => {
      const card = new PressCard(ROW_W, ROW_H, () => this.close(id), { onDown: true });
      card.position.set(W / 2, ROWS_Y + ROW_H / 2 + i * (ROW_H + ROW_GAP));
      const g = new Graphics();
      drawPaper(g, -ROW_W / 2, -ROW_H / 2, { w: ROW_W, h: ROW_H, radius: 24, fill: Color.paperLight, edge: CLASS_ACCENT[id], edgeWidth: 3, edgeAlpha: 0.9, grain: false, seed: seed + i + 1 });
      const patch = new Graphics();
      drawPaper(patch, -31, -31, { w: 62, h: 62, kind: 'circle', fill: CLASS_ACCENT[id], edge: Color.kraftDark, shadow: 3, grain: false, seed: seed + 20 + i });
      patch.position.set(-ROW_W / 2 + 56, 0);
      const icon = drawIcon(CLASS_ICON[id], 42);
      icon.position.copyFrom(patch.position);
      const name = uiLabel(t(classDef(id).nameKey), { size: 32, anchorX: 0, align: 'left' });
      fitLabel(name, TEXT_X - 104 - 12, 32, 0.6);
      name.position.set(-ROW_W / 2 + 104, 0);
      const text = uiLabel(classDef(id).tierText(3, x), { size: 24, wrap: ROW_W - TEXT_X - 24, lineHeight: 28, align: 'left', anchorX: 0 });
      text.position.set(-ROW_W / 2 + TEXT_X, 0);
      card.addChild(g, patch, icon, name, text);
      c.addChild(card);
    });

    this.body.addChild(panel);
    this.setContentSize(W + 24, h + 100);
  }
}
