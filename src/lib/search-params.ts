export const firstParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? "") : (value ?? "");

export const clampPage = (requested: number, totalPages: number): number =>
  Math.min(
    Number.isFinite(requested) && requested >= 1 ? requested : 1,
    Number.isFinite(totalPages) && totalPages >= 1 ? totalPages : 1,
  );

export const parseListPage = (
  searchParams: Record<string, string | string[] | undefined>,
  total: number,
  pageSize = 10,
): { page: number; totalPages: number } => {
  const parsed = Number.parseInt(firstParam(searchParams.page), 10);
  const requested = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
  const size = Number.isFinite(pageSize) && pageSize > 0 ? pageSize : 10;
  const totalPages = Math.max(1, Math.ceil(total / size));
  return { page: clampPage(requested, totalPages), totalPages };
};
