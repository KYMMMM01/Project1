import { describe, expect, it } from 'vitest';
import { FIELD_H } from '@/game/geometry';
import type { BattleLayout } from '@/view/context';
import { overlapArea, placeNote, type Weighted } from '@/view/hud/bubbleMath';
import { bottomRects, cardWindow, COLUMN_W, currencyTop, SIDE, topRects, type Rect } from '@/view/hud/layoutMath';

function layout(h: number): BattleLayout {
  const slack = Math.round((h - 168 - 452 - FIELD_H) / 2);
  return { w: 720, h, safeTop: 0, safeBottom: 0, fieldX: 0, fieldY: 168 + slack, topH: 168, bottomH: 452 };
}

const CARD_W = 640;
const ARROW = 22;
/** Half the dashed line's width. */
const LINE = 2.5;

describe("a first-encounter card's lit window", () => {
  for (const screen of [1280, 1600]) {
    const l = layout(screen);
    const top = topRects(l);
    const panelTop = bottomRects(l).top;

    it(`${screen}: keeps its whole dashed line on the screen, also round a target in a corner`, () => {
      for (const target of [
        { x: top.speed.x - 36, y: top.speed.y - 36, w: 72, h: 72 },
        { x: top.gauge.x - 30, y: l.safeTop + 2, w: top.gauge.w, h: top.gauge.h },
        { x: 0, y: l.h - 90, w: 90, h: 90 },
      ]) {
        const win = cardWindow(target, l);
        expect(win.x - LINE).toBeGreaterThanOrEqual(0);
        expect(win.y - LINE).toBeGreaterThanOrEqual(0);
        expect(win.x + win.w + LINE).toBeLessThanOrEqual(l.w);
        expect(win.y + win.h + LINE).toBeLessThanOrEqual(l.h);
      }
    });

    it(`${screen}: round the next-wave cards it does not light the end of the wave label, nor the other way round`, () => {
      const column = SIDE + COLUMN_W;
      const cards = cardWindow({ x: top.preview.x, y: top.preview.y, w: 180, h: top.preview.h }, l);
      expect(cards.x - LINE).toBeGreaterThanOrEqual(column);
      expect(cards.x).toBeLessThan(top.preview.x);
      expect(cards.x + cards.w).toBeGreaterThan(top.preview.x + 180);
      const label = cardWindow(top.wave, l);
      expect(label.x + label.w + LINE).toBeLessThanOrEqual(top.preview.x);
      expect(label.x + label.w).toBeGreaterThan(column);
    });

    it(`${screen}: its dashed line stays off a neighbour 8 px away (the speed button over the boss strip)`, () => {
      const speedBottom = top.speed.y + 36;
      const win = cardWindow({ x: top.preview.x, y: top.boss.y, w: top.boss.x + top.boss.w - top.preview.x, h: top.boss.h }, l);
      expect(win.y).toBeGreaterThanOrEqual(speedBottom + LINE - 1);
    });

    it(`${screen}: round the class chips it stops at the counters under them`, () => {
      const win = cardWindow({ x: 8, y: panelTop + 10, w: 704, h: 88 }, l);
      expect(win.y + win.h).toBeLessThanOrEqual(currencyTop(l));
    });

    it(`${screen}: lights nothing for a target with no size, or one off the screen`, () => {
      expect(cardWindow({ x: 100, y: 100, w: 0, h: 0 }, l).w).toBe(0);
      expect(cardWindow({ x: -300, y: 100, w: 80, h: 80 }, l).w).toBe(0);
    });

    it(`${screen}: the card stands beside the window and does not cover it`, () => {
      const targets: Rect[] = [
        { x: top.preview.x, y: top.preview.y, w: 180, h: top.preview.h },
        { x: 204, y: l.fieldY + 186, w: 216, h: 192 },
        { x: 90, y: l.fieldY + 90, w: 108, h: 96 },
        { x: 210, y: panelTop + 284, w: 300, h: 140 },
      ];
      for (const target of targets) {
        const win = cardWindow(target, l);
        const fit = placeNote({ target: win, w: CARD_W, h: 280, bounds: { x: 0, y: 14, w: l.w, h: l.h - 28 }, arrow: ARROW, panelTop, avoid: [] });
        expect(overlapArea({ x: fit.x, y: fit.y, w: CARD_W, h: 280 }, win)).toBe(0);
      }
    });
  }
});

describe('where a tutorial note goes: right beside what it points at', () => {
  for (const screen of [1280, 1600]) {
    const l = layout(screen);
    const panelTop = bottomRects(l).top;
    const top = topRects(l);
    const bounds: Rect = { x: 0, y: 14, w: l.w, h: l.h - 28 };
    const note = (target: Rect, h: number, avoid: Weighted[] = []) => {
      const fit = placeNote({ target, w: CARD_W, h, bounds, arrow: ARROW, panelTop, avoid });
      return { fit, body: { x: fit.x, y: fit.y, w: CARD_W, h } };
    };
    const gauge: Rect = { x: top.gauge.x, y: top.gauge.y, w: top.gauge.w, h: top.gauge.h };
    const topRow: Rect = { x: 24, y: l.fieldY + 10, w: 600, h: 96 };
    const bottomRow: Rect = { x: 24, y: l.fieldY + FIELD_H - 106, w: 200, h: 96 };

    it(`${screen}: a note about the enemy bar lies right under it, not under the board`, () => {
      for (const h of [130, 220]) {
        const { fit, body } = note(gauge, h);
        expect(fit.above).toBe(false);
        expect(body.y - (gauge.y + gauge.h)).toBe(ARROW);
        expect(overlapArea(body, gauge)).toBe(0);
      }
    });

    it(`${screen}: a note about the top row of the board touches it by its tail`, () => {
      const { body } = note(topRow, 130);
      const gap = body.y >= topRow.y + topRow.h ? body.y - (topRow.y + topRow.h) : topRow.y - (body.y + body.h);
      expect(gap).toBe(ARROW);
      expect(overlapArea(body, topRow)).toBe(0);
    });

    it(`${screen}: a note takes the side of its target that hides fewer cats`, () => {
      const target: Rect = { x: 24, y: l.fieldY + 200, w: 108, h: 96 };
      const catsBelow: Weighted[] = [{ x: 24, y: l.fieldY + 310, w: 600, h: 200, weight: 3 }];
      expect(note(target, 130, catsBelow).fit.above).toBe(true);
      const catsAbove: Weighted[] = [{ x: 24, y: l.fieldY + 40, w: 600, h: 150, weight: 3 }];
      expect(note(target, 130, catsAbove).fit.above).toBe(false);
    });

    it(`${screen}: a note never reaches down onto the summon button, nor off the screen`, () => {
      for (const h of [130, 220, 280]) {
        const { body } = note(bottomRow, h);
        expect(body.y + body.h).toBeLessThanOrEqual(panelTop + 284);
        expect(body.y).toBeGreaterThanOrEqual(bounds.y);
        expect(overlapArea(body, bottomRow)).toBe(0);
      }
    });

    it(`${screen}: a note about a bottom control lies just above the panel, tail down`, () => {
      const summon: Rect = { x: 210, y: panelTop + 284, w: 300, h: 140 };
      const { fit, body } = note(summon, 220);
      expect(fit.above).toBe(true);
      expect(body.y + body.h + ARROW).toBeLessThanOrEqual(panelTop);
    });
  }
});
