import { Container } from 'pixi.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What the ribbon's class sheet asks of the kit, faked just far enough to drive it: nothing here draws. */
const kit = vi.hoisted(() => ({
  taps: [] as Array<() => void>,
  texts: [] as string[],
  closes: [] as unknown[],
  panelClose: null as null | (() => void),
}));

vi.mock('@/core/i18n', () => ({ t: (k: string, v?: Record<string, unknown>) => (v ? `${k}${JSON.stringify(v)}` : k) }));
vi.mock('@/game', () => ({
  relicSpec: () => ({ fx: { ribbonScale: 0.5 } }),
  classDef: (id: string) => ({ nameKey: `class.${id}`, tierText: (n: number, scale: number) => `${id}.${n}.x${scale}` }),
}));
vi.mock('../src/view/hud/kit', async () => {
  const { Container } = await import('pixi.js');
  class PressCard extends Container {
    constructor(_w: number, _h: number, onTap: () => void) {
      super();
      kit.taps.push(onTap);
    }
  }
  return { PressCard, balanceWrap: () => undefined, CLASS_ACCENT: new Proxy({}, { get: () => 0 }), CLASS_ICON: new Proxy({}, { get: (_t, k) => `icon_${String(k)}` }) };
});
vi.mock('@/ui', async () => {
  const { Container } = await import('pixi.js');
  class Popup extends Container {
    readonly body = new Container();
    constructor(readonly opts: { dismissResult: unknown }) {
      super();
      this.addChild(this.body);
    }
    get dismissResult(): unknown {
      return this.opts.dismissResult;
    }
    protected setContentSize(): void {}
    close(result?: unknown): void {
      kit.closes.push(result);
    }
  }
  class Panel extends Container {
    readonly content = new Container();
    constructor(o: { onClose?: () => void }) {
      super();
      kit.panelClose = o.onClose ?? null;
      this.addChild(this.content);
    }
  }
  const label = (text: string): Container => {
    kit.texts.push(text);
    return Object.assign(new Container(), { text });
  };
  return {
    Popup,
    Panel,
    uiLabel: label,
    Color: new Proxy({}, { get: () => 0 }),
    drawIcon: () => new Container(),
    drawPaper: () => undefined,
    fitLabel: () => undefined,
    paperSeed: () => 1,
  };
});
import { RibbonClassPopup } from '../src/view/hud/popups/RibbonClassPopup';

const env = (choices: string[]): never => ({ battle: { ribbonChoices: () => choices } }) as never;

describe('the purebred ribbon class sheet', () => {
  beforeEach(() => {
    kit.taps.length = 0;
    kit.texts.length = 0;
    kit.closes.length = 0;
    kit.panelClose = null;
  });

  it('has one row for every class the run allows, each worded at the ribbon\'s multiplier', () => {
    new RibbonClassPopup(env(['warrior', 'mage', 'trickster']));
    expect(kit.taps).toHaveLength(3);
    expect(kit.texts).toContain('warrior.3.x1.5');
    expect(kit.texts).toContain('trickster.3.x1.5');
    expect(kit.texts.some((x) => x.startsWith('hud.ribbon.sub'))).toBe(true);
    expect(kit.texts.join(' ')).not.toContain('ranger');
  });

  it('answers with the class that was tapped', () => {
    new RibbonClassPopup(env(['warrior', 'ranger', 'mage', 'trickster']));
    kit.taps[2]?.();
    expect(kit.closes).toEqual(['mage']);
  });

  it('answers null on Back, backdrop and the close button, so the toy pick stays open', () => {
    const p = new RibbonClassPopup(env(['warrior', 'ranger']));
    expect(p.dismissResult).toBeNull();
    kit.panelClose?.();
    expect(kit.closes).toEqual([undefined]);
  });
});
