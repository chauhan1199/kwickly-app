/**
 * Puts a freshly loaded page into a list that grows with "Show more". A new entry moves the older ones to the next
 * page, so the same one can arrive twice: every entry is kept once, the fresh copy, newest first.
 */
export const mergePages = (old, fresh, idOf = (x) => x._id) => {
  const seen = new Map(old.map((x) => [String(idOf(x)), x]));
  fresh.forEach((x) => seen.set(String(idOf(x)), x));
  const time = (x) => new Date(x.createdAt).getTime() || 0;
  return [...seen.values()].sort((a, b) => time(b) - time(a));
};
