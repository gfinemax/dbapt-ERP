import { describe, expect, it } from "vitest";
import {
  expenseResolutionListHref,
  expenseResolutionListPageSize,
  getExpenseResolutionSearchPattern,
  normalizeExpenseResolutionSort,
  parseExpenseResolutionListRequest,
} from "./expense-resolution-list";

describe("expense resolution list navigation", () => {
  it("keeps the initial hydration page intentionally small", () => {
    expect(expenseResolutionListPageSize).toBe(25);
  });

  it("normalizes invalid pages and bounds the server search query", () => {
    expect(parseExpenseResolutionListRequest({ page: "0", q: "  복사용지  " })).toEqual({
      month: "",
      page: 1,
      pageSize: expenseResolutionListPageSize,
      query: "복사용지",
      sort: "updated_desc",
    });
    expect(parseExpenseResolutionListRequest({ page: "20000", q: "가".repeat(120) })).toMatchObject({
      month: "",
      page: 10_000,
      query: "가".repeat(100),
      sort: "updated_desc",
    });
  });

  it("creates safe PostgREST search tokens without filter punctuation", () => {
    expect(getExpenseResolutionSearchPattern("지결-2026-0001, (복사용지)")).toBe("지결-2026-0001%복사용지");
    expect(getExpenseResolutionSearchPattern(",() .")).toBe("");
  });

  it("keeps the first page URL compact and encodes searches", () => {
    expect(expenseResolutionListHref(1, "")).toBe("/finance/expense-resolutions");
    expect(expenseResolutionListHref(3, "사무 용품")).toBe("/finance/expense-resolutions?page=3&q=%EC%82%AC%EB%AC%B4+%EC%9A%A9%ED%92%88");
  });

  it("keeps the actionable scope through paging, search and sort", () => {
    const request = parseExpenseResolutionListRequest({ scope: "actionable", page: "2", q: "쿠팡", month: "2026-10", sort: "expense_date_desc" });
    expect(request).toMatchObject({ scope: "actionable", page: 2, query: "쿠팡" });
    expect(expenseResolutionListHref(request.page, request.query, request.month, request.sort, request.scope))
      .toContain("page=2&q=%EC%BF%A0%ED%8C%A1&month=2026-10&sort=expense_date_desc&scope=actionable");
    expect(parseExpenseResolutionListRequest({ scope: "unknown" })).not.toHaveProperty("scope");
  });

  it("keeps the processed scope through search and paging without the author's submission filter", () => {
    const request = parseExpenseResolutionListRequest({ scope: "processed", page: "2", q: "지결-2026-0243", submitted: "1" });
    expect(request).toMatchObject({ scope: "processed", page: 2 });
    expect(request).not.toHaveProperty("submittedOnly");
    expect(expenseResolutionListHref(request.page, request.query, request.month, request.sort, request.scope))
      .toBe("/finance/expense-resolutions?page=2&q=%EC%A7%80%EA%B2%B0-2026-0243&scope=processed");
  });

  it("carries the submission history filter only in the authored scope", () => {
    const request = parseExpenseResolutionListRequest({ scope: "mine", submitted: "1", page: "2", q: "SMS", month: "2026-01", sort: "expense_date_desc" });
    expect(request).toMatchObject({ scope: "mine", submittedOnly: true, page: 2 });
    expect(expenseResolutionListHref(request.page, request.query, request.month, request.sort, request.scope, request.submittedOnly))
      .toBe("/finance/expense-resolutions?page=2&q=SMS&month=2026-01&sort=expense_date_desc&scope=mine&submitted=1");
    expect(parseExpenseResolutionListRequest({ scope: "actionable", submitted: "1" })).not.toHaveProperty("submittedOnly");
    expect(expenseResolutionListHref(1, "", "", "updated_desc", "actionable", true)).toBe("/finance/expense-resolutions?scope=actionable");
  });

  it("keeps a validated actual-expense month in parsing and navigation", () => {
    expect(parseExpenseResolutionListRequest({ month: "2026-01" })).toMatchObject({ month: "2026-01", page: 1 });
    expect(parseExpenseResolutionListRequest({ month: "2026-13" })).toMatchObject({ month: "" });
    expect(expenseResolutionListHref(1, "옛골식당", "2026-01"))
      .toBe("/finance/expense-resolutions?q=%EC%98%9B%EA%B3%A8%EC%8B%9D%EB%8B%B9&month=2026-01");
  });

  it("validates and preserves the expense-date sort order", () => {
    expect(parseExpenseResolutionListRequest({ sort: "expense_date_asc" })).toMatchObject({ sort: "expense_date_asc" });
    expect(normalizeExpenseResolutionSort("unknown")).toBe("updated_desc");
    expect(expenseResolutionListHref(1, "옛골식당", "2026-01", "expense_date_desc"))
      .toBe("/finance/expense-resolutions?q=%EC%98%9B%EA%B3%A8%EC%8B%9D%EB%8B%B9&month=2026-01&sort=expense_date_desc");
  });

  it("keeps a validated attention filter in the URL across search and paging", () => {
    const request = parseExpenseResolutionListRequest({ attention: "budget", q: "쿠팡", page: "2" });
    expect(request.attention).toBe("budget");
    expect(expenseResolutionListHref(request.page, request.query, request.month, request.sort, request.scope, request.submittedOnly, request.attention))
      .toContain("page=2&q=%EC%BF%A0%ED%8C%A1&attention=budget");
    expect(parseExpenseResolutionListRequest({ attention: "other" })).not.toHaveProperty("attention");
  });
});
