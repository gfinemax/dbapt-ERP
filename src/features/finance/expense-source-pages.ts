// PostgREST can cap a response below the requested range. Advance by the
// actual number of rows received, with a stable, unique order on each query.
export async function readExpenseSourcePages<T>(read: (start: number, end: number) => PromiseLike<{
  data: T[] | null;
  error: { message: string } | null;
  count: number | null;
}>) {
  async function page(start: number, size: number) {
    const { data, error, count } = await read(start, start + size - 1);
    if (error) throw new Error(error.message);
    return { rows: data ?? [], count };
  }
  const { rows: first, count } = await page(0, 1000);
  const rows = [...first];
  const size = rows.length;
  if (!size) return rows;
  // Cap parallelism even for a full history. Promise.all preserves source order.
  while (count === null || rows.length < count) {
    const width = count === null ? 1 : Math.min(3, Math.ceil((count - rows.length) / size));
    const pages = await Promise.all(Array.from({ length: width }, (_, index) => page(rows.length + index * size, size)));
    for (const batch of pages) {
      rows.push(...batch.rows);
      if (batch.rows.length < size) return rows;
    }
  }
  return rows;
}
