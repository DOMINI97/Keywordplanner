// Shared pagination math for API routes and tables. Page numbers are
// zero-based internally; the UI displays them 1-based.
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 200;

export function normalizePagination({ limit, offset, defaultLimit = DEFAULT_PAGE_SIZE } = {}) {
  const take = Math.min(Math.max(Number(limit) || defaultLimit, 1), MAX_PAGE_SIZE);
  const skip = Math.max(Number(offset) || 0, 0);
  return { limit: take, offset: skip };
}

// Returns the clamped page, total page count, and the inclusive 1-based row
// range shown on that page. Safe for empty result sets.
export function paginationRange({ page = 0, pageSize = DEFAULT_PAGE_SIZE, total = 0 } = {}) {
  const safeSize = Math.max(Number(pageSize) || DEFAULT_PAGE_SIZE, 1);
  const safeTotal = Math.max(Number(total) || 0, 0);
  const pageCount = Math.max(1, Math.ceil(safeTotal / safeSize));
  const current = Math.min(Math.max(Number(page) || 0, 0), pageCount - 1);
  return {
    page: current,
    pageCount,
    start: safeTotal === 0 ? 0 : current * safeSize + 1,
    end: Math.min(safeTotal, (current + 1) * safeSize),
    hasPrevious: current > 0,
    hasNext: current < pageCount - 1,
  };
}
