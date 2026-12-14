import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";
import { useExpenseResolutionList } from "./use-expense-resolution-list";

it("keeps the list stable on unrelated edits, then recomputes for filters and page changes", () => {
  const resolutions = [
    expenseResolutionFixture({ id: "first", approvalStatus: "반려" }),
    expenseResolutionFixture({ id: "second", approvalStatus: "승인대기" }),
  ];
  const input: Parameters<typeof useExpenseResolutionList>[0] = {
    resolutions, activeTab: "all", monthFilter: "", mineScope: false, submittedOnly: false,
    sortOrder: "updated_desc", filters: {}, query: "", fallbackApprover: "reviewer",
  };
  const { result, rerender } = renderHook(useExpenseResolutionList, { initialProps: input });
  const first = result.current;
  rerender({ ...input });
  expect(result.current).toBe(first);
  rerender({ ...input, filters: { approvalStatus: "반려" } });
  expect(result.current.map(row => row.id)).toEqual(["first"]);
  rerender({ ...input, activeTab: "rejected", offPageResolutionId: "first" });
  expect(result.current).toEqual([]);
  rerender({ ...input, resolutions: resolutions.slice(1) });
  expect(result.current.map(row => row.id)).toEqual(["second"]);
});
