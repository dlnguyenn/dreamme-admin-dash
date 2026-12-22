/**
 * App Store offers we give to UGC creators. RevenueCat reports a redemption as
 * a $0 TRIAL, but the person was invited and never pays, so the Overview does
 * not count it as a trial start. The rc_trial_starts_daily view (migration
 * 0179) lists the same names; change both together.
 */
export const CREATOR_TRIAL_OFFERS = ["Creators 1 month free", "UGC Creators"] as const;

/**
 * PostgREST filter for real trial starts in rc_events: not sandbox, not a
 * creator offer. Both columns are often NULL and NULL counts as a real trial,
 * which a plain neq / not.in would silently drop.
 */
export const REAL_TRIAL_FILTER =
  `and=(or(environment.is.null,environment.neq.SANDBOX),` +
  `or(offer_code.is.null,offer_code.not.in.(${CREATOR_TRIAL_OFFERS.map((o) => encodeURIComponent(`"${o}"`)).join(",")})))`;
