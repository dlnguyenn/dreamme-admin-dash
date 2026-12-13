/**
 * Share one database read between callers that want the same rows from
 * different start dates. The warm job's panels each read "every charge since X"
 * with their own X, so the same rows crossed the wire several times a run.
 *
 * A read is reused for `ttlMs` by any caller whose start is the same or later:
 * it gets the tail it asked for. An earlier start is read on its own, and a
 * narrow request is never widened. Each caller gets its own array.
 */
export interface CoveringCache<T> {
  (sinceIso: string): Promise<T[]>;
}

interface Entry<T> {
  since: number;
  at: number;
  value: Promise<T[]>;
}

/** `read` must return every row with `at` >= since, oldest first. */
export function coveringCache<T extends { at: string }>(
  read: (sinceIso: string) => Promise<T[]>,
  ttlMs = 5 * 60_000,
): CoveringCache<T> {
  let entries: Entry<T>[] = [];

  const readAndKeep = (sinceIso: string): Promise<T[]> => {
    const entry: Entry<T> = { since: Date.parse(sinceIso), at: Date.now(), value: read(sinceIso) };
    entries.push(entry);
    entry.value.catch(() => {
      entries = entries.filter((e) => e !== entry);
    });
    return entry.value.then((rows) => rows.slice());
  };

  return async (sinceIso) => {
    const since = Date.parse(sinceIso);
    const now = Date.now();
    entries = entries.filter((e) => now - e.at < ttlMs);
    const hit = entries.find((e) => e.since <= since);
    if (!hit) return readAndKeep(sinceIso);
    try {
      return (await hit.value).filter((r) => Date.parse(r.at) >= since);
    } catch (e) {
      // Someone else's wider read failed; that says nothing about this one.
      if (hit.since === since) throw e;
      return readAndKeep(sinceIso);
    }
  };
}
