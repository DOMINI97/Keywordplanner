import { describe, expect, it } from "vitest";
import { normalizePagination, paginationRange, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";

describe("normalizePagination", () => {
  it("applies defaults and clamps limits to the supported range", () => {
    expect(normalizePagination({})).toEqual({ limit: DEFAULT_PAGE_SIZE, offset: 0 });
    expect(normalizePagination({ limit: 0, offset: -5 })).toEqual({ limit: DEFAULT_PAGE_SIZE, offset: 0 });
    expect(normalizePagination({ limit: 5, offset: 10 })).toEqual({ limit: 5, offset: 10 });
    expect(normalizePagination({ limit: 1000, offset: 3 })).toEqual({ limit: MAX_PAGE_SIZE, offset: 3 });
    expect(normalizePagination({ limit: "abc", offset: "xyz" })).toEqual({ limit: DEFAULT_PAGE_SIZE, offset: 0 });
  });

  it("honors a route-specific default", () => {
    expect(normalizePagination({ defaultLimit: 100 })).toEqual({ limit: 100, offset: 0 });
  });
});

describe("paginationRange", () => {
  it("computes inclusive ranges and page flags", () => {
    expect(paginationRange({ page: 0, pageSize: 25, total: 60 })).toMatchObject({
      page: 0,
      pageCount: 3,
      start: 1,
      end: 25,
      hasPrevious: false,
      hasNext: true,
    });
    expect(paginationRange({ page: 1, pageSize: 25, total: 60 })).toMatchObject({
      page: 1,
      pageCount: 3,
      start: 26,
      end: 50,
      hasPrevious: true,
      hasNext: true,
    });
    expect(paginationRange({ page: 2, pageSize: 25, total: 60 })).toMatchObject({
      page: 2,
      pageCount: 3,
      start: 51,
      end: 60,
      hasPrevious: true,
      hasNext: false,
    });
  });

  it("clamps out-of-range page numbers", () => {
    expect(paginationRange({ page: 99, pageSize: 25, total: 60 }).page).toBe(2);
    expect(paginationRange({ page: -4, pageSize: 25, total: 60 }).page).toBe(0);
  });

  it("handles empty result sets without negative ranges", () => {
    expect(paginationRange({ page: 0, pageSize: 25, total: 0 })).toMatchObject({
      page: 0,
      pageCount: 1,
      start: 0,
      end: 0,
      hasPrevious: false,
      hasNext: false,
    });
  });
});
