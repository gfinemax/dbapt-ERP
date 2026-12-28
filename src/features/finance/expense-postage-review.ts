import { buildCorrectionPreview, type ExpenseCorrectionOptions } from "./expense-resolution-correction";
import type { ManagedExpenseResolution } from "./expense-resolution-types";
import { isPostageMerchant } from "./postal-expense";

export function needsPostageReview(row: ManagedExpenseResolution) {
  return row.operatingAccount === "도서인쇄비" && row.approvalStatus === "승인대기"
    && row.expenseKind === "BANK_POST_APPROVAL" && row.resolutionType === "BATCH"
    && row.representativeAccountTitle === "통신비" && isPostageMerchant(row.vendorName)
    && row.expenseItems.length > 1 && row.expenseItems.every(item =>
      isPostageMerchant(item.vendorName) && item.accountTitle === "통신비"
      && item.description === item.expenseDate + " 통신비 원본 연결");
}

export function postageReview(row: ManagedExpenseResolution, options: ExpenseCorrectionOptions) {
  const matches = options.options.filter(option => option.accountName === "도서인쇄비"
    && option.budgetName === "일반운영비>도서인쇄비" && option.detailName === "인쇄·우편비");
  if (options.blockedReason) throw new Error(options.blockedReason);
  if (!needsPostageReview(row) || matches.length !== 1 || options.banks?.length !== row.expenseItems.length
    || !row.expenseItems.every(item => options.banks?.some(bank => bank.itemId === item.id
      && bank.id === item.bankTransactionId && bank.amount === item.totalAmount && bank.transactionDate === item.expenseDate))) {
    throw new Error("출금 배분이나 예산이 변경되었습니다. 결의서를 다시 열어 확인해 주세요.");
  }
  const postage = (text: string) => text.replaceAll("통신비", "우편발송비");
  const form = new FormData();
  form.set("classification", String(options.options.indexOf(matches[0]) + 1));
  form.set("correctionReason", "우정사업본부(우체국) 우편발송비를 도서인쇄비로 분류");
  form.set("subject", postage(row.subject));
  form.set("reason", postage(row.reason));
  form.set("memo", row.memo ?? "");
  for (const item of row.expenseItems) {
    form.set("name:" + item.id, postage(item.itemTitle));
    form.set("item:" + item.id, postage(item.businessPurpose || row.reason));
  }
  const result = buildCorrectionPreview(row, true, options, form);
  if (!result.input) throw new Error(result.error);
  result.input.patch.postage = true;
  for (const item of row.expenseItems) {
    result.changes.push({ label: item.itemNo + "행 내역", before: item.description, after: postage(item.description) });
  }
  const note = row.accountAllocations?.[0]?.description;
  if (note && note === row.reason && note !== postage(note)) {
    result.changes.push({ label: "계정별 적요", before: note, after: postage(note) });
  }
  return { input: result.input, changes: result.changes };
}
