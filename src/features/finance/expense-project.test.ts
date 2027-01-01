import { expect, it } from "vitest";
import { expenseProject, projectFundingSource, projectNameOptions } from "./expense-project";

const expense = { actualExpenseDate: "2026-12-18", plannedPaymentDate: "2027-01-10", createdAt: "2028-01-01", expenseType: "운영비" };

it.each([
  ["사무국 운영관리", "2026년 일반운영"],
  ["사무국 비품 구입", "2026년 일반운영"],
  ["2026년 조합 일반운영", "2026년 일반운영"],
  ["2026년 정기총회 준비", "2026년 정기총회"],
  ["2026 임시총회", "2026년 임시총회"],
  ["이사회 운영", "2026년 이사회"],
  ["조합원 현행화 작업", "조합원 현행화"],
  ["제3차 사업부지 매입 추진", "사업부지 매입"],
  ["홈페이지·ERP 구축", "ERP 구축"],
])("maps %s to the same label as the editor and leaves source data intact", (projectName, name) => {
  const row = { ...expense, projectName };
  expect(expenseProject(row)).toBe(name);
  expect(projectNameOptions("2026")).toContain(name);
  expect(expenseProject({ ...row, projectName: name })).toBe(name);
  expect(row.projectName).toBe(projectName);
});

it("uses payment and creation dates only when the actual date is unavailable", () => {
  expect(expenseProject(expense)).toBe("2026년 일반운영");
  expect(expenseProject({ ...expense, actualExpenseDate: "", projectName: "2026년 일반운영" })).toBe("2027년 일반운영");
  expect(expenseProject({ ...expense, actualExpenseDate: "", plannedPaymentDate: "" })).toBe("2028년 일반운영");
  expect(expenseProject({ expenseType: "운영비" })).toBe("");
});

it("distinguishes events from routine costs without guessing an ambiguous or custom project", () => {
  expect(expenseProject({ ...expense, subject: "임시총회책자비용" })).toBe("2026년 임시총회");
  expect(expenseProject({ ...expense, reason: "정기 총회 자료" })).toBe("2026년 정기총회");
  expect(expenseProject({ ...expense, reason: "이사회 식대" })).toBe("2026년 이사회");
  for (const subject of ["총회책자 추가발송", "이사회 및 정기총회", "비정기총회", "회의비"]) {
    expect(expenseProject({ ...expense, subject })).toBe("");
  }
  expect(expenseProject({ ...expense, expenseType: "사업비" })).toBe("");
  expect(expenseProject({ ...expense, projectName: "2027년 임시총회 별도사업", subject: "이사회" })).toBe("2027년 임시총회 별도사업");
});

it("determines the source from the normalized project, not the debit account or waiver", () => {
  const postal = { ...expense, expenseType: "운영비", budgetItem: "일반운영비>도서인쇄비", approvalSkipReason: "정기·반복 지출" };
  for (const projectName of ["사무국 운영관리", "사무국 비품 구입", "2026년 일반운영", ""]) {
    expect(projectFundingSource({ ...postal, projectName })).toBe("운영비");
  }
  for (const projectName of ["2026 임시총회", "정기총회 준비", "이사회", "조합원 현행화", "ERP 구축", "사업부지 매입", "주민 설명회"]) {
    expect(projectFundingSource({ ...postal, projectName })).toBe("사업비");
  }
  expect(projectFundingSource({ ...postal, subject: "임시총회책자비용" })).toBe("사업비");
  expect(projectFundingSource({ ...postal, subject: "총회 경비" })).toBeUndefined();
  expect(projectFundingSource({ ...postal, projectName: "ERP 구축", budgetMonth: "2027-01-01" })).toBeUndefined();
  expect(projectFundingSource({ ...postal, projectName: "ERP 구축", actualExpenseDate: "2027-01-01" })).toBeUndefined();
});
