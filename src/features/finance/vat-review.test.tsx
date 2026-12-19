import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { VatReview } from "./vat-review";
import type { VatDocument } from "./vat-review-model";
import type { ExpenseEvidenceAttachment } from "./expense-evidence";

const mock = vi.hoisted(()=>({save:vi.fn(),refresh:vi.fn()}));
vi.mock("next/navigation",()=>({useRouter:()=>({refresh:mock.refresh})}));
vi.mock("@/app/finance/vat-review/actions",()=>({applyVatChanges:mock.save,configureVat:vi.fn()}));
vi.mock("@/app/finance/expense-resolutions/actions",()=>({
  uploadExpenseEvidenceAction:vi.fn(),getExpenseEvidenceOcrJobAction:vi.fn(),createExpenseEvidenceDownloadUrlAction:vi.fn(),
}));
const row: VatDocument = {
  id:"r",version:"v1",date:"2026-06-10",number:"지결-2026-0105",vendor:"쿠팡",method:"캐시카드(즉시출금)",
  gross:20120,vat:0,voucher:"전표초안",reviewed:false,locked:false,
  files:[{id:"f",fileName:"영수증",ocrData:{totalAmount:20120,vatAmount:1829}} as ExpenseEvidenceAttachment],
  history:[],items:[{id:"item",gross:20120,name:"용품",vat:0,category:"PENDING"}],
};

beforeEach(()=>{vi.clearAllMocks();});
it("does not save a preview until the reviewer verifies the original and chooses a tax treatment",async()=>{
  mock.save.mockResolvedValueOnce({count:1});
  render(<VatReview rows={[row,{...row,id:"other",number:"마감문서",locked:true}]} hasSubject filed={[]} />);
  expect(screen.getByLabelText("마감문서")).toBeDisabled();
  fireEvent.click(screen.getByLabelText(row.number));
  fireEvent.click(screen.getByText("선택 건 부가세 포함 계산"));
  expect(screen.getByText("18,291원")).toBeVisible();
  expect(screen.getByLabelText("용품 공제 구분")).toHaveValue("PENDING");
  fireEvent.change(screen.getByLabelText("용품 공제 구분"),{target:{value:"NON_DEDUCTIBLE"}});
  fireEvent.click(screen.getByText("1건 미리보기"));
  const save=screen.getByText("정정 저장 및 전표 반영");
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("정정 사유"),{target:{value:"증빙 확인"}});
  fireEvent.click(screen.getByLabelText(/선택한 모든 건/));
  expect(mock.save).not.toHaveBeenCalled();
  fireEvent.click(save);
  await waitFor(()=>expect(mock.refresh).toHaveBeenCalled());
  expect(mock.save).toHaveBeenCalledWith([expect.objectContaining({
    id:"r",gross:20120,version:"v1",items:[expect.objectContaining({vat:1829,category:"NON_DEDUCTIBLE"})],
  })],"증빙 확인");
});
it("blocks posting without evidence and excludes hidden documents from bulk selection",()=>{
  render(<VatReview rows={[{...row,files:[]},{...row,id:"second",number:"기타",vendor:"식당"}]} hasSubject filed={[]} />);
  fireEvent.change(screen.getByLabelText("거래처 또는 결의번호"),{target:{value:"쿠팡"}});
  fireEvent.click(screen.getByLabelText(/전체 선택/));
  fireEvent.change(screen.getByLabelText("용품 공제 구분"),{target:{value:"NO_VAT"}});
  fireEvent.click(screen.getByText("1건 미리보기"));
  expect(screen.getByRole("alert")).toHaveTextContent("누락");
  expect(screen.getByText("정정 저장 및 전표 반영")).toBeDisabled();
  expect(mock.save).not.toHaveBeenCalled();
});
