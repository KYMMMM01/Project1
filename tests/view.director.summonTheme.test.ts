import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ParticleSystem } from '@/fx';
import { setFxSettings } from '@/fx/settings';
import { themeOf } from '@/view/director/palette';
import { playTheme, themeLead } from '@/view/director/summonTheme';

/** The bought summon effects: they show on every rank, the small ones too, and grow with it. */
describe('the cosmetic summon themes', () => {
  const burst = vi.fn();
  const ps = { burst } as unknown as ParticleSystem;
  const play = (id: string, tier: number, lite = false): number[] => {
    burst.mockClear();
    playTheme(ps, themeOf(id), 100, 200, tier, lite);
    return burst.mock.calls.map(([def, , , mods]) => (def.count ?? 1) * (mods.count ?? 1));
  };
  const sum = (n: number[]): number => n.reduce((a, b) => a + b, 0);

  beforeEach(() => burst.mockClear());

  it('adds nothing with the default effect', () => {
    for (let tier = 0; tier <= 4; tier++) expect(play('fx_default', tier)).toEqual([]);
  });

  it('shows every bought effect on the lowest rank, and less of it while tapping fast', () => {
    for (const id of ['fx_gem1', 'fx_gem2', 'fx_gem3']) {
      const full = sum(play(id, 0));
      const lite = sum(play(id, 0, true));
      expect(lite).toBeGreaterThan(0);
      expect(lite).toBeLessThan(full);
    }
  });

  it('shows the petals and the star on the lowest rank and while tapping fast', () => {
    for (const id of ['fx_gem1', 'fx_gem2']) {
      expect(sum(play(id, 0))).toBeGreaterThan(20);
      expect(sum(play(id, 0, true))).toBeGreaterThan(10);
      expect(sum(play(id, 0, true))).toBeLessThan(sum(play(id, 0)));
      expect(sum(play(id, 4))).toBeGreaterThan(sum(play(id, 0)));
    }
  });

  it('always opens the whole flower: eight petals round the cat, none on it', () => {
    burst.mockClear();
    playTheme(ps, themeOf('fx_gem1'), 100, 200, 0, true);
    const ring = burst.mock.calls.filter(([def]) => def.prio === 2);
    expect(ring).toHaveLength(8);
    for (const [, x, y] of ring) expect(Math.hypot(x - 100, y - 200)).toBeCloseTo(44);
  });

  it('drops loose pieces on the low tier, never the flower', () => {
    const full = play('fx_gem1', 2);
    setFxSettings({ tier: 'low' });
    const low = play('fx_gem1', 2);
    setFxSettings({ tier: 'mid' });
    expect(sum(low)).toBeLessThan(sum(full) * 0.65);
    expect(low.filter((n) => n === 1)).toHaveLength(8);
  });

  it('boils the foam first, then swells one bubble, and sends four small ones up, no two alike', () => {
    playTheme(ps, themeOf('fx_gem3'), 100, 200, 0);
    const defs = burst.mock.calls.map(([def]) => def);
    const soap = defs.filter((d) => d.tex === 'soap');
    const [big, ...small] = soap;
    expect(small).toHaveLength(4);
    expect(new Set(small.map((d) => `${d.speed} ${d.sway.amp} ${d.sway.freq} ${d.sizeEnd}`)).size).toBe(4);
    expect(themeLead(themeOf('fx_gem3'))).toBeLessThan(big.delay);
    for (const d of small) expect(d.delay).toBeGreaterThanOrEqual(big.delay + big.life);
    // Uneven, as foam is: many sizes, and the heap is on the cell before the cat lands.
    const foam = defs.filter((d) => d.tex === 'foam');
    expect(new Set(foam.map((d) => d.sizeEnd)).size).toBeGreaterThan(12);
    expect(foam.filter((d) => d.delay < themeLead(themeOf('fx_gem3'))).length).toBeGreaterThan(20);
  });

  it('has the foam over the cat gone before the bubble is full', () => {
    playTheme(ps, themeOf('fx_gem3'), 0, 0, 0);
    for (const [def, x, y] of burst.mock.calls) {
      if (def.tex === 'foam' && Math.abs(x) < 40 && y < 45) expect(def.delay + def.life).toBeLessThan(themeLead(themeOf('fx_gem3')) + 0.2);
    }
  });

  it('starts the foam partway in when the cat lands sooner than the lead', () => {
    playTheme(ps, themeOf('fx_gem3'), 0, 0, 0, false, 1, 0.13);
    for (const [, , , mods] of burst.mock.calls) expect(mods.delay).toBeCloseTo(-0.13);
  });

  it('sends the star off early enough to reach the cell as the cat lands', () => {
    const lead = themeLead(themeOf('fx_gem2'));
    expect(lead).toBeGreaterThan(0);
    playTheme(ps, themeOf('fx_gem2'), 100, 200, 0);
    const [def, x, y] = burst.mock.calls.find(([d]) => d.tex === 'star' && d.prio === 2)!;
    const vx = Math.cos(def.dir) * def.speed;
    const vy = Math.sin(def.dir) * def.speed;
    expect(x + vx * lead).toBeCloseTo(100);
    expect(y + vy * lead).toBeCloseTo(200);
    expect(themeLead(themeOf('fx_default'))).toBe(0);
  });
});
