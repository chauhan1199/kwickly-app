// The service a guest picked before signing in, so booking continues where they left off.
let pending = null;

export const setPendingBooking = (params) => { pending = params; };

/** Returns the saved service once and forgets it. */
export const takePendingBooking = () => {
  const params = pending;
  pending = null;
  return params;
};
