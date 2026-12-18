// Display only. No client-side status grants access; the existing server gates remain authoritative.
export const COMING_SOON = 'Coming Soon';
export const PUBLIC_TRIAL_POLICY = 'Free trials are not open on the public MYOPS website yet. When enabled for an eligible application and account, the approved trial is RM0 for 168 hours (7 days) from activation, with up to 30 counted operations per application. No card or automatic renewal. Registration does not activate a trial.';
export const PUBLIC_SUBSCRIPTION_NOTICE = 'Published monthly plans are for information only. New subscriptions, renewals and payments are not open for checkout.';

export function publicAvailability(session, product) {
  if (product?.comingSoon || !session?.enabled || session.status !== 'ready' ||
      !session.products || !Object.hasOwn(session.products, product?.slug)) return 'coming_soon';
  const state = session.products[product.slug];
  if (state === 'active' && session.signedIn === true) return 'active';
  if (state === 'none') return 'available';
  return 'coming_soon';
}

export function publicAvailabilityLabel(session, product) {
  switch (publicAvailability(session, product)) {
    case 'active': return 'Available in your account';
    case 'available': return 'Available — checkout not open';
    default: return COMING_SOON;
  }
}
