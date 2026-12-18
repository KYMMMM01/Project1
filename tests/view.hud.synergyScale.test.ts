import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setLang, t } from '../src/core/i18n';
import { classDef, CLASS_IDS } from '../src/game';
import '../src/view/hud/strings';
import '../src/view/director/strings';

/** The ribbon's x1.5 as the class sheet words it, and the new toys' lines against the style rules (docs: banned words). */
describe('the synergy texts at a scale', () => {
  beforeAll(() => {
    vi.stubGlobal('document', { documentElement: { lang: '' } });
  });
  afterAll(() => {
    setLang('ko');
    vi.unstubAllGlobals();
  });

  it('words the ribbon class at x1.5 and leaves the printed steps alone', () => {
    setLang('ko');
    expect(classDef('warrior').tierText(3)).toBe(classDef('warrior').tierText(3, 1));
    expect(classDef('warrior').tierText(3, 1.5)).toContain('98%');
    expect(classDef('warrior').tierText(3, 1.5)).toContain('45%');
    expect(classDef('ranger').tierText(1, 1.5)).toContain('12%');
    expect(classDef('mage').tierText(3, 1.5)).toContain('1.6');
    expect(classDef('trickster').tierText(2, 1.5)).toContain('15%');
  });

  it('keeps the golden catnip step (x2.25) in whole percents', () => {
    setLang('ko');
    expect(classDef('warrior').tierText(2, 2.25)).toContain('68%');
  });

  it('has Korean and English lines for the new screens, free of the banned words', () => {
    const keys = ['hud.toy.bed', 'hud.toy.ribbon', 'hud.ribbon.title', 'hud.ribbon.sub', 'hud.class.boost', 'hud.class.ribbonKinds', 'hud.class.off', 'director.retire'];
    const banned = { ko: /대상|광역|연쇄|반경|동그라미|고리|쿨타임|SP/, en: /radius|\bpx\b|\brings?\b|cooldown|\bSP\b|\btargets?\b|\bact\b/i } as const;
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      for (const k of keys) {
        const text = t(k, { n: 12, name: 'x', x: 1.5 });
        expect(text, `${lang} ${k}`).not.toBe(k);
        expect(text, `${lang} ${k}: ${text}`).not.toMatch(banned[lang]);
      }
      for (const id of CLASS_IDS) expect(classDef(id).tierText(3, 1.5)).not.toMatch(banned[lang]);
    }
  });
});
