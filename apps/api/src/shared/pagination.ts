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

