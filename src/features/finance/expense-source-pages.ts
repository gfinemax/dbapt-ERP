// PostgREST can cap a response below the requested range. Advance by the
// actual number of rows received, with a stable, unique order on each query.
export async function readExpenseSourcePages<T>(read: (start: number, end: number) => PromiseLike<{
  data: T[] | null;
  error: { message: string } | null;
  count: number | null;
}>) {
  const rows: T[] = [];
  let total: number | null = null;
  do {
    const { data, error, count } = await read(rows.length, rows.length + 999);
    if (error) throw new Error(error.message);
    total ??= count;
    if (!data?.length) break;
    rows.push(...data);
  } while (total === null || rows.length < total);
  return rows;
}
