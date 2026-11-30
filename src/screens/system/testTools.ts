/** The test block of the settings sheet: which buttons it holds. Only the development platform shows any, and only with the debug switch on. */
import { debugEnabled } from '@/core/debug';
import { PLATFORM_ID } from '@/platform';
import type { Bundle, CurrencyId } from '@/meta';

export interface TestTool {
  currency: CurrencyId;
  amount: number;
}

/** What a tester needs to try the shop, the chests and the sweep without playing for it. */
export const TEST_TOOLS: readonly TestTool[] = [
  { currency: 'gold', amount: 10_000 },
  { currency: 'gems', amount: 1_000 },
  { currency: 'tickets', amount: 5 },
];

/**
 * A build for the development platform, opened with ?debug=1 (the dev server always counts as that): the web build's address is public, and
 * whoever opens it plain plays without them.
 */
export function testTools(platformId: string = PLATFORM_ID, debug: boolean = debugEnabled()): readonly TestTool[] {
  return platformId === 'dev' && debug ? TEST_TOOLS : [];
}

/** The bundle a tool hands out, for the currency flight. */
export function testBundle(currency: CurrencyId, amount: number): Bundle {
  switch (currency) {
    case 'gold':
      return { gold: amount };
    case 'gems':
      return { gems: amount };
    case 'tickets':
      return { tickets: amount };
  }
}
