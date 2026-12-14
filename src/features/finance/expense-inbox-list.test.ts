import { describe, expect, it } from "vitest";
import { inboxPage } from "./expense-inbox-list";

const rows = Array.from({ length: 65 }, (_, i) => ({
  id: String(i), resolutionNo: "지결-" + i, author: "작성자",
  approvalStatus: i < 60 ? "승인대기" : i === 60 ? "반려" : "승인완료",
  paymentStatus: i === 64 ? "지급완료" : "지급전",
  representativeVendorName: i > 50 ? "ABC" : "",
  actualExpenseDate: i === 63 ? undefined : "2026-01-" + String(i % 28 + 1).padStart(2, "0"),
  totalPaymentAmount: 100,
}));
const pending = rows.slice(0, 43);

describe("expense inbox paging", () => {
  it("aggregates the full month before paging and sorts months before creation dates", () => {
    const index = pending.map((row, i) => ({ ...row, actualExpenseDate: i < 10 ? "2026-02-10" : "2026-01-20" }));
    const first = inboxPage(index, pending, { view: "monthly", sort: "createdAt.desc" });
    expect(first.ids[0]).toBe("10");
    expect(first.groups["2026-01"]).toEqual({ count: 33, amount: 3300 });
    const february = inboxPage(index, pending, { period: "2026-02" });
    expect(february.total).toBe(10);
    expect(february.amount).toBe(1000);
    expect(february.summary.myPendingCount).toBe(43);
  });

  it("opens a direct link on the page containing the document", () => {
    const result = inboxPage(rows, pending, { id: "27" });
    expect(result.page).toBe(2);
    expect(result.ids).toContain("27");
  });

  it("keeps totals global and a linked document outside the selectable page", () => {
    const result = inboxPage(rows, pending, { page: "2", id: "0" });
    expect(result.ids).toEqual(pending.slice(15, 28).map(row => row.id));
    expect(result.detailId).toBe("0");
    expect(result.summary).toEqual({ myPendingCount: 43, waitingAmount: 4300, completedCount: 4, rejectedCount: 1 });
  });

  it("keeps document navigation aligned when approval removes a pending row at a page boundary", () => {
    const first = inboxPage(rows, pending, {});
    expect(first.sort).toEqual({ key: "actualExpenseDate", direction: "asc" });
    expect(first.ids.slice(0, 4)).toEqual(["0", "28", "1", "29"]);
    expect(first.nextId).toBe("15");
    expect(first.nextPending).toEqual({ id: "15", page: 1 });
    expect(inboxPage(rows, pending, { page: "2" }).previousId).toBe("42");
    expect(inboxPage(rows, pending, { filter: "전체" }).nextPending).toEqual({ id: "11", page: 2 });
  });

  it("filters before slicing and keeps missing dates last", () => {
    const result = inboxPage(rows, pending, { filter: "전체", q: " abc ", sort: "actualExpenseDate.desc", page: "8" });
    expect(result.total).toBe(14);
    expect(result.page).toBe(1);
    expect(result.ids.at(-1)).toBe("63");
    expect(result.ids[0]).toBe("55");
  });

  it("rejects unknown linked ids and excludes paid documents from waiting", () => {
    const result = inboxPage(rows, pending, { filter: "지급대기", id: "foreign" });
    expect(result.detailId).toBeUndefined();
    expect(result.ids).toEqual(["61", "62", "63"]);
  });
});
