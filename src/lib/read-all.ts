type Page<T> = { data: T[] | null; error?: { message: string } | null };

/**
 * Supabase hands out at most 1000 rows per request whatever `.limit()` says;
 * this reads on until the end. The query must have a stable order. A failed
 * page throws: a short list must not pass for the whole one.
 */
export async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<Page<T>>,
  max = 100_000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}
