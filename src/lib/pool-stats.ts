/** Runs the jobs at most `limit` at a time; results keep the order. */
export async function inTurns<T, R>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await run(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

type Answer = { data: unknown; error: { message: string } | null };

/**
 * One warehouse's figures (stocktake_pool_stats), tried twice. Null when the
 * database did not answer: the caller must show "not loaded", never 0 — a
 * zero difference is a real result (18.12: two timeouts read as 0 ₾).
 */
export async function poolStats<T>(call: () => PromiseLike<Answer>): Promise<T | null> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { data, error } = await call();
    const row = (data as T[] | null)?.[0];
    if (!error && row) return row;
    console.error(`[pool-stats] attempt ${attempt}: ${error?.message ?? 'no row'}`);
  }
  return null;
}
