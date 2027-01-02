import { expect, it, vi } from "vitest";
import { chapterLink, chapters, menus, recommendations, search } from "./catalog";
import { helpMenus } from "./navigation";
import { chapter } from "./repository";

vi.mock("@/features/finance/expense-authorization",()=>({expenseDb:vi.fn()}));

it("filters privileged links and collapses duplicate routes",()=>{
  const admin=menus(["ADMIN"]);
  expect(new Set(admin.map(r=>r.href)).size).toBe(admin.length);
  expect(admin.every(r=>r.href!=="#")).toBe(true);
  for (const title of ["결재 설정","시스템 속도","운영비 사용 매뉴얼","전체 거래내역"]) {
    expect(admin.some(r=>r.title===title)).toBe(true);
    expect(menus([]).some(r=>r.title===title)).toBe(false);
  }
  expect(helpMenus(false,false).some(m=>m.label==="도움말 관리")).toBe(false);
});

it("limits payroll reconciliation to administrators",()=>{
  expect(search(menus(["ADMIN"]),"급여 출금 대조").some(item=>item.href==="/hr-payroll?section=matching")).toBe(true);
  expect(search(menus(["ADMIN"]),"예수금").some(item=>item.href==="/hr-payroll?section=settlement")).toBe(true);
  expect(search(menus(["ADMIN"]),"세후 실수령액").some(item=>item.href==="/hr-payroll?section=payroll-entry")).toBe(true);
  expect(search(menus(["ADMIN"]),"상여금 연 4회").some(item=>item.href==="/hr-payroll?section=bonus")).toBe(true);
  expect(search(menus([]),"출퇴근").some(item=>item.href==="/attendance")).toBe(true);
  expect(search(menus([]),"출퇴근 간편 입력").some(item=>item.href==="/attendance")).toBe(true);
  expect(search(menus([]),"총 휴게 자동 계산").some(item=>item.href==="/attendance")).toBe(true);
  expect(search(menus(["ADMIN"]),"정정 사유").some(item=>item.href==="/attendance")).toBe(true);
  expect(search(menus(["ADMIN"]),"퇴근 후 나가기").some(item=>item.href==="/attendance")).toBe(true);
  expect(search(menus([]),"공휴일 달력").some(item=>item.href==="/attendance")).toBe(true);
  expect(search(menus(["ADMIN"]),"대체공휴일").some(item=>item.href==="/attendance")).toBe(true);
  expect(search(menus(["ADMIN"]),"유연근무").some(item=>item.href==="/attendance")).toBe(true);
  expect(menus(["ACCOUNTING"]).some(item=>item.href==="/hr-payroll?section=settlement")).toBe(false);
  expect(menus(["ACCOUNTING","PAY","APPROVE"]).some(item=>item.href.startsWith("/hr-payroll"))).toBe(false);
});

it.each(["인건비 예산안", "사무직원", "퇴직예치금"])("finds the operating budget by %s for budget readers", query => {
  const href = "/finance/reports?section=budget";
  for (const role of ["ADMIN", "ACCOUNTING", "APPROVE", "SENIOR", "CLOSE", "PAY"] as const) {
    expect(search(menus([role]), query).some(item => item.href === href)).toBe(true);
  }
  expect(menus(["EXPENSE_EDIT"]).some(item => item.href === href)).toBe(false);
});

it.each(["정기총회", "임시총회", "목표예산", "정산보고서"])("finds business budget management by %s with report access", query => {
  for (const role of ["ADMIN", "APPROVE", "SENIOR", "CLOSE", "PAY"] as const) {
    expect(search(menus([role]), query).some(item => item.href === "/finance/reports/business-budget")).toBe(true);
  }
  expect(menus(["EXPENSE_EDIT"]).some(item => item.href === "/finance/reports/business-budget")).toBe(false);
});

it.each(["전표초안", "증빙 미첨부", "미확정 사유"])("finds voucher checks for accounting only by %s", query => {
  expect(search(menus(["ACCOUNTING"]), query)[0]?.href).toBe("/finance/expense-vouchers");
  expect(search(menus(["EXPENSE_EDIT"]), query).some(item => item.href === "/finance/expense-vouchers")).toBe(false);
});

it.each([["커피 쿠폰","운영비 사용 매뉴얼"],["전표 수정","수입·지출 전표관리"],["통장 내역","전체 거래내역"],
  ["예산 얼마나 남았지","예산집행 현황"],["결재할 것","통합 결재함"],["기안 올리기","새 기안"],["돈 보낼 때","조합 지급대기"]])("finds %s", (q,name)=>{
    expect(search(menus(["ADMIN"]),q)[0]?.title).toBe(name);
});

it("resolves every recommended chapter section and rejects arbitrary paths",async()=>{
  const docs=await Promise.all(chapters.map(chapter));
  const anchors=docs.flatMap(d=>d.sections.map(s=>s.anchor));
  for(const [,href] of recommendations(["ADMIN","CLOSE"])) expect(anchors).toContain(href.split("#")[1]);
  expect(chapterLink(9,4)).toContain("#09-expense-policy-4");
  expect(docs[3].sections[9].title).toContain("일괄 상신");
  await expect(chapter("../unlisted")).rejects.toThrow();
});
