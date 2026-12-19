import { describe, expect, it } from "vitest";
import { recommendAccountSubjectForTransaction } from "./bank-transaction-import";
import { recommendExpenseBudget, recommendOperatingExpenseDetail } from "./expense-budget-recommendation";
import { accountDisplay } from "./expense-tax";
import { operatingExpenseDetailFallback } from "./operating-budget-classification";
import { welfareDetail } from "./welfare-detail";
import { getResolutionAccountTitle } from "./expense-resolution-display";
import { reviewItemName, type ExpenseCorrectionOptions } from "./expense-resolution-correction";
import type { ManagedExpenseResolution } from "./expense-resolution-page";

const details = operatingExpenseDetailFallback.map(item => ({ ...item, id: item.code }));

describe("복리후생비 세부항목", () => {
  it("shows the saved detail even when the old allocation says meal, and preserves free-form item names", () => {
    const resolution = { budgetItem: "복리후생비", vendorName: "GS25", expenseDetailId: "drink", singleItems: [{}],
      accountAllocations: [{ accountTitle: "복리후생비(식대)" }], operationExpenseDetail: "음료" } as ManagedExpenseResolution;
    const options = { bank: {}, options: [{ accountName: "복리후생비", detailName: "간식" }] } as ExpenseCorrectionOptions;
    expect(getResolutionAccountTitle(resolution)).toBe("복리후생비(음료)");
    const next = (name: string) => reviewItemName(resolution, { id: "1", name }, options, options.options[0]);
    expect(next("복리후생비(음료) / GS25")).toBe("복리후생비(간식) / GS25");
    expect(next("수기 입력")).toBe("수기 입력");
  });
  it.each([
    ["메가엠지씨커피 동작", "음료"], ["동작대방점(메가MGC커", "음료"],
    ["스타벅스 코리아", "음료"], ["코너커피(CORNER COFF", "음료"],
    ["컴포즈커피", "음료"], ["사무실 생수", "음료"], ["홍차", "음료"],
    ["파리바게뜨", "간식"], ["뚜레쥬르", "간식"], ["직원 과일", "간식"],
    ["옛골식당", "식대"], ["직원 도시락", "식대"], ["직원 회식비", "회식"],
    ["건강검진", "건강검진"], ["조의금", "경조사"], ["근무복", "피복"],
  ])("%s → %s", (itemName, expected) => {
    const result = recommendOperatingExpenseDetail(details, { itemName });
    expect(result?.recommendation.accountTitle).toBe("복리후생비");
    expect(accountDisplay(result!.detail.budgetItem, result!.detail.name)).toBe("복리후생비(" + expected + ")");
  });

  it("uses a confirmed product over a generic legacy label or merchant", () => {
    expect(recommendExpenseBudget({ itemName: "복리후생비(식대) / GS25", subject: "GS25 · 커피믹스 구입" }))
      .toMatchObject({ detailCode: "WELFARE-DRINK" });
    expect(recommendExpenseBudget({ itemName: "쿠키", vendorName: "메가커피" })?.detailCode).toBe("WELFARE-SNACK");
    expect(recommendExpenseBudget({ vendorName: "스타벅스" }, { requireUnambiguous: true })).toBeNull();
    expect(recommendOperatingExpenseDetail(details.filter(d => d.code === "WELFARE-MEAL"), { itemName: "커피" })).toBeNull();
  });

  it.each(["복리후생비(식대) / 지에스25 뉴대방등용", "세븐일레븐 마포복사", "씨유", "CU", "GS25",
    "커피머신 수리", "커피와 과자", "스타벅스 상품권", "선불 충전 스타벅스", "커피 환불"])("does not infer welfare from %s", value => {
    expect(welfareDetail(value)).toBeNull();
    expect(recommendExpenseBudget({ itemName: value })?.detailCode ?? "").not.toMatch(/^WELFARE-/);
  });

  it("keeps meetings and promotion separate", () => {
    expect(recommendExpenseBudget({ itemName: "운영회음료" })?.detailCode).toBe("MEETING-OTHER");
    expect(recommendExpenseBudget({ itemName: "이사회 커피" })?.detailCode).toBe("MEETING-BOARD");
    expect(recommendExpenseBudget({ itemName: "회의용 커피" }, { requireUnambiguous: true })).toBeNull();
    expect(recommendExpenseBudget({ itemName: "업무추진비 커피" })?.detailCode).toBe("BUSINESS-PROMOTION");
  });

  it("recommends the parent on withdrawals only and respects uploaded classifications", () => {
    const input = { description: "메가MGC커피", branchName: "", accountSubjects: [], transactionKind: "출금" as const };
    expect(recommendAccountSubjectForTransaction(input).recommendedAccountSubjectName).toBe("복리후생비");
    expect(recommendAccountSubjectForTransaction({ ...input, transactionKind: "입금" }).recommendedAccountSubjectName).toBeNull();
    expect(recommendAccountSubjectForTransaction({ ...input, uploadedAccountTitle: "업무추진비" }).recommendedAccountSubjectName).toBe("업무추진비");
  });
});
