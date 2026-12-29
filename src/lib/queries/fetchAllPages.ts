type PageError = { message: string; code: string };
type Page<T> = { data: T[] | null; error: PageError | null; count: number | null };

/**
 * 一意な順序と count: "exact" を指定したクエリを毎回作り直す。
 * API 側の上限が要求件数より小さくても、実際の取得数だけ進める。
 */
export async function fetchAllPages<T>(read: (from: number, to: number) => PromiseLike<Page<T>>) {
  const rows: T[] = [];
  let total: number | undefined;
  const pageSize = 1000;
  do {
    const { data, error, count } = await read(rows.length, rows.length + pageSize - 1);
    if (error) return { data: null, error };
    const page = data ?? [];
    if (count === null || !Number.isSafeInteger(count) || (total !== undefined && count !== total) ||
        rows.length + page.length > count || (!page.length && rows.length < count)) {
      return { data: null, error: { message: "対象件数を確認できません。再取得してください。", code: "INCOMPLETE_PAGE" } };
    }
    total = count;
    rows.push(...page);
  } while (rows.length < total);
  return { data: rows, error: null };
}
