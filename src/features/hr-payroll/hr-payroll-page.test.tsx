import { fireEvent,render,screen,waitFor } from "@testing-library/react";
import { describe,expect,it,vi } from "vitest";
import { HrPayrollPage } from "./hr-payroll-page";
import { fixture,source } from "./payroll.fixture";
const save=vi.hoisted(()=>vi.fn().mockResolvedValue({ok:true,message:"저장"}));
vi.mock("@/app/hr-payroll/actions",()=>({payrollAction:save}));
vi.mock("next/navigation",()=>({useRouter:()=>({refresh:vi.fn(),push:vi.fn()})}));
vi.mock("@/components/erp-shell",()=>({ErpShell:({children}:{children:React.ReactNode})=>children}));

describe("payroll workspace",()=>{
  it("keeps an unrecorded month distinct from an open liability",()=>{
    render(<HrPayrollPage data={fixture} initialSection="summary" year={2026}/>);
    expect(screen.getByText("미지급 1건 보기")).toHaveAttribute("href",expect.stringContaining("filter=open"));
    expect(screen.getByText("27,600,000원",{selector:"strong"})).toBeInTheDocument();
    expect(screen.getByText("미지급")).toHaveAttribute("href",expect.stringContaining("id-entry"));
  });
  it("previews the rate change and deductions before saving",async()=>{
    render(<HrPayrollPage data={{...fixture,entries:[]}} initialSection="payroll-entry" year={2026}/>);
    expect(screen.getByLabelText("지급 총액 · 공제 전")).toHaveValue(2300000);
    fireEvent.change(screen.getByLabelText("귀속월"),{target:{value:"2026-07"}});
    expect(screen.getByLabelText("지급 총액 · 공제 전")).toHaveValue(3500000);
    fireEvent.change(screen.getByLabelText("소득세·지방소득세"),{target:{value:"500000"}});
    expect(screen.getByText("실지급 예정 3,000,000원")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"급여대장에 등록"}));
    await waitFor(()=>expect(save).toHaveBeenCalledWith(2026,2,expect.objectContaining({op:"entry",gross:3500000,tax:500000})));
  });
  it("only links a preview on explicit selection, leaves loans out",async()=>{
    save.mockClear();
    render(<HrPayrollPage data={{...fixture,bank:[source,{...source,id:"loan",description:"장이사급여차용금"}]}} initialSection="matching" year={2026}/>);
    expect(screen.getByText("차입금 상환 · 급여 제외")).toBeInTheDocument();
    fireEvent.click(screen.getByText("추천 배분 확인"));
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"급여대장에 출금 연결"}));
    await waitFor(()=>expect(save).toHaveBeenCalledWith(2026,2,{op:"match",id:"bank",stamp:"s",parts:[{entry:"entry",amount:3500000}]}));
  });
  it("prevents payee or operator from reviewing their own link",()=>{
    render(<HrPayrollPage data={{...fixture,bank:[{...source,links:[{entry:"entry",amount:3500000,mine:true,changed:false,checked:false}]}]}} initialSection="matching" year={2026}/>);
    expect(screen.getByText(/다른 관리자 검토 대기/)).toBeInTheDocument();
    expect(screen.queryByText("대조 내역 검토 완료")).toBeNull();
  });
});
