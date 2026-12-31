/** The line shown when a purchase ends without the goods, the same wherever the buy button stands (the shop, the pass tab, the home screen's pack card). */
import { t } from '@/core/i18n';
import type { IapOutcome } from '@/platform';
import { toast } from '@/ui';
import { refusalCue } from '@/ui/press';
import './strings';

export function purchaseToast(outcome: Exclude<IapOutcome, 'purchased'>): void {
  // A refusal has its sound; what the player chose or can only wait for does not.
  if (outcome === 'failed' || outcome === 'timeout') refusalCue();
  const kind = { cancelled: 'info', pending: 'info', failed: 'error', timeout: 'error', unavailable: 'warning' } as const;
  toast(t(`shop.buy.${outcome}`), kind[outcome]);
}
