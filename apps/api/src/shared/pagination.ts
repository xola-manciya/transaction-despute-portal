export interface CursorPaginationQuery {
  cursor?: string;
  limit: number;
}

export interface CursorPaginationResult<T> {
  data: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface OffsetPaginationQuery {
  page: number;
  limit: number;
}

export interface OffsetPaginationResult<T> {
  data: T[];
  total: number;
  page: number;
  totalPages: number;
}

export function buildCursorResult<T extends { id: string }>(
  items: T[],
  limit: number,
): CursorPaginationResult<T> {
  const hasMore = items.length > limit;
  const data = hasMore ? items.slice(0, limit) : items;
  const lastItem = data[data.length - 1];
  return {
    data,
    nextCursor: hasMore && lastItem ? lastItem.id : null,
    hasMore,
  };
}

export function buildOffsetResult<T>(
  data: T[],
  total: number,
  page: number,
  limit: number,
): OffsetPaginationResult<T> {
  return {
    data,
    total,
    page,
    totalPages: Math.ceil(total / limit),
  };
}
