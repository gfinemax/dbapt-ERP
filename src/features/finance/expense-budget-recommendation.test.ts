import { describe, expect, it } from "vitest";
import { recommendExpenseBudget, recommendOperatingExpenseDetail } from "./expense-budget-recommendation";

describe("expense budget recommendation", () => {
  it("uses the activated chart and preserves the underlying approved budget", () => {
    const detail = { id: "print", budgetId: "budget", budgetItem: "일반운영비>도서인쇄비", name: "도서인쇄비", code: "OP26-13",
      groupName: "운영비 > 도서인쇄비", accountTitle: "도서인쇄비", status: "CONFIRMED" as const, quickExpenseEligible: true };
    expect(recommendOperatingExpenseDetail([detail], { itemName: "소식지 인쇄" })).toMatchObject({
      detail: { id: "print" }, recommendation: { accountTitle: "도서인쇄비", budgetItem: detail.budgetItem },
    });
  });
  it("keeps business promotion expense as 업무추진비 rather than 사업추진비", () => {
    expect(recommendExpenseBudget({ subject: "업무추진비 축하화환" })).toMatchObject({
      accountTitle: "업무추진비", budgetItem: "업무추진비", detailCode: "BUSINESS-PROMOTION",
    });
  });
  it("recommends book and printing expense for custom envelope printing", () => {
    expect(recommendExpenseBudget({ itemName: "소봉투제작(5백매)", vendorBusinessCategory: "각종인쇄물디자인" })).toEqual({
      accountTitle: "운영비",
      budgetItem: "일반운영비>도서인쇄비",
      confidence: "높음",
      detailCode: "GENERAL-PRINT",
      matchedKeyword: "봉투제작",
      reason: "품목명·지출사유에서 '봉투제작'을 인식했습니다.",
    });
  });

  it("uses vendor business category as a secondary signal", () => {
    expect(recommendExpenseBudget({ vendorBusinessCategory: "각종 인쇄물 디자인" })).toMatchObject({
      budgetItem: "일반운영비>도서인쇄비",
      confidence: "보통",
    });
  });

  it("does not fall back to rent without evidence", () => {
    expect(recommendExpenseBudget({ itemName: "알 수 없는 지출" })).toBeNull();
  });

  it("separates common mart supplies into the appropriate operating budget items", () => {
    expect(recommendExpenseBudget({ itemName: "에끌라 깨끗한 물티슈 150매" })?.budgetItem).toBe("일반운영비>소모품비");
    expect(recommendExpenseBudget({ itemName: "블랙 위생백 대형" })?.budgetItem).toBe("일반운영비>소모품비");
  });

  it("separates office supplies from consumables", () => {
    expect(recommendExpenseBudget({ itemName: "클리어파일과 건전지" })).toMatchObject({ budgetItem: "일반운영비>사무용품비", detailCode: "GENERAL-SUPPLIES" });
  });

  it("recommends printing expense for postal receipts", () => {
    expect(recommendExpenseBudget({ itemName: "보통", vendorName: "서울신길동우체국" })).toMatchObject({
      accountTitle: "도서인쇄비",
      budgetItem: "일반운영비>도서인쇄비",
      detailCode: "GENERAL-PRINT",
      confidence: "보통",
      matchedKeyword: "우체국",
    });
  });

  it.each(["조합원 안내문 우편물 발송", "등기우편", "내용증명 발송", "우표 구입", "우정사업본부(우체국) 통신비", "총회자료 일반우편료"])("classifies %s as postage", itemName => {
    expect(recommendExpenseBudget({ itemName })).toMatchObject({
      accountTitle: "도서인쇄비", budgetItem: "일반운영비>도서인쇄비", detailCode: "GENERAL-PRINT",
    });
  });
  it.each(["우체국보험", "우체국 알뜰폰 통신비", "우체국 송금수수료", "소유권 등기비용", "전자우편", "우편번호"])("excludes %s", itemName => {
    expect(recommendExpenseBudget({ itemName })?.detailCode).not.toBe("GENERAL-PRINT");
  });
  it("links the designated postal merchant even on legacy telecom drafts", () => {
    for (const fields of [{ vendorName: "우정사업본부 (우체국)" }, { itemName: "우정사업본부(우체국)" },
      { subject: "2026-04-07 우정사업본부(우체국) 통신비 사후결의" }]) {
      expect(recommendExpenseBudget(fields, { requireUnambiguous: true })).toMatchObject({
        accountTitle: "도서인쇄비", detailCode: "GENERAL-PRINT", confidence: "높음",
      });
    }
    expect(recommendExpenseBudget({ vendorName: "우정사업본부(우체국)", itemName: "전화요금, 우편료" },
      { requireUnambiguous: true })).toBeNull();
  });
  it("does not auto-link a generic merchant alone or a mixed expense", () => {
    expect(recommendExpenseBudget({ itemName: "우체국" }, { requireUnambiguous: true })).toBeNull();
    expect(recommendExpenseBudget({ itemName: "우편료, 전화요금" }, { requireUnambiguous: true })).toBeNull();
  });

  it("resolves the stable detail from usage, receipt text and vendor data", () => {
    const details = [{ id: "supplies", code: "GENERAL-SUPPLIES", groupName: "일반운영비", name: "사무용품비", budgetItem: "일반운영비>사무용품비", status: "CONFIRMED" as const, quickExpenseEligible: true }];
    expect(recommendOperatingExpenseDetail(details, { evidenceText: "클리어파일 건전지", vendorName: "다이소" })?.detail.id).toBe("supplies");
  });

  it("does not guess a catch-all detail from an ambiguous 기타 label", () => {
    expect(recommendExpenseBudget({ itemName: "기타 비용" })).toBeNull();
  });

  it("prefers a specific purpose over a broader word in the same text", () => {
    expect(recommendExpenseBudget({ itemName: "신문광고 게재비" })?.detailCode).toBe("OTHER-OPERATING");
    expect(recommendExpenseBudget({ itemName: "통신비 AI 구독료" })?.detailCode).toBe("PUBLIC-AI");
  });
});
