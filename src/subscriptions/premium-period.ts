import { SubscriptionStatus } from '../common/enums/subscription-status.enum.js';
import type { Subscription } from './entities/subscription.entity.js';

/** Demo subscriptions have no counterpart in Stripe. */
export const isStripeId = (id?: string | null): id is string =>
  Boolean(id) && !id!.startsWith('sub_demo_');

/**
 * Stripe charges a renewal about an hour after the paid month ends. Premium goes on until
 * then. If the charge fails, the webhook sets PAST_DUE, which ends Premium at once.
 */
export const RENEWAL_GRACE_MS = 24 * 60 * 60 * 1000;

type Period = Pick<Subscription, 'status' | 'currentPeriodEnd'> &
  Partial<Pick<Subscription, 'cancelAtPeriodEnd' | 'stripeSubscriptionId'>>;

/** True while the student has Premium. */
export function hasPremium(
  subscription: Period | null | undefined,
  now = Date.now(),
): subscription is Period {
  if (subscription?.status !== SubscriptionStatus.ACTIVE) return false;
  const { currentPeriodEnd, cancelAtPeriodEnd, stripeSubscriptionId } = subscription;
  if (!currentPeriodEnd) return true;
  const renews = !cancelAtPeriodEnd && isStripeId(stripeSubscriptionId);
  return currentPeriodEnd.getTime() + (renews ? RENEWAL_GRACE_MS : 0) > now;
}
