import { fireEvent,render,screen,waitFor,within } from "@testing-library/react";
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
  it("uses the live gross, keeps manual deductions and saves only after confirmation",async()=>{
    const data={...fixture,people:[{...fixture.people[0],insuredFrom:"2026-07-01"}],entries:[]};
    const confirm=vi.spyOn(window,"confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    save.mockClear();
    render(<HrPayrollPage data={data} initialSection="payroll-entry" year={2027}/>);
    const gross=screen.getByLabelText("지급 총액 · 공제 전");
    const form=within(gross.closest("form")!);
    expect(form.getByText("예상 세후 실수령액 3,006,760원")).toBeInTheDocument();
    fireEvent.change(gross,{target:{value:"35000"}});
    expect(form.getByText("예상 세후 실수령액 확인 필요")).toBeInTheDocument();
    expect(form.queryByText(/실지급 예정/)).toBeNull();
    fireEvent.change(gross,{target:{value:"4300000"}});
    expect(form.getByLabelText("본인 부담 보험료")).toHaveValue(434060);
    fireEvent.change(form.getByLabelText("소득세·지방소득세"),{target:{value:"240000"}});
    fireEvent.change(gross,{target:{value:"3500000"}});
    expect(form.getByText("입력 반영 세후 2,906,700원")).toBeInTheDocument();
    fireEvent.click(form.getByText("세금·보험료 자동 계산으로 복원"));
    expect(form.getByLabelText("소득세·지방소득세")).toHaveValue(139940);
    fireEvent.click(form.getByLabelText("고용보험 적용"));
    expect(form.getByLabelText("본인 부담 보험료")).toHaveValue(318300);
    fireEvent.click(form.getByText("급여대장에 등록"));
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(form.getByText("급여대장에 등록"));
    await waitFor(()=>expect(save).toHaveBeenCalledWith(2027,2,expect.objectContaining({
      op:"entry",gross:3500000,tax:139940,insurance:318300
    })));
    confirm.mockRestore();
  });
  it("uses only selected rows and their own deductions in the monthly form",async()=>{
    const staff={...fixture.people[0],insuredFrom:"2026-07-01"};
    const data={...fixture,people:[staff,{...staff,id:"other",name:"다른사람"}],entries:[],
      rates:[...fixture.rates,{...fixture.rates[1],person:"other"}]};
    const confirm=vi.spyOn(window,"confirm").mockReturnValue(true);
    save.mockClear();
    render(<HrPayrollPage data={data} initialSection="payroll-entry" year={2027}/>);
    fireEvent.click(screen.getByText(/월 급여 일괄 등록/));
    fireEvent.click(screen.getByLabelText(/테스트직원 · 3,500,000원/));
    fireEvent.click(screen.getByText("선택한 급여 등록"));
    await waitFor(()=>expect(save).toHaveBeenCalledWith(2027,2,{op:"month",month:"2027-01",rows:[
      {person:"staff",gross:3500000,tax:139940,insurance:353300,other:0}
    ]}));
    confirm.mockRestore();
  });
  it("prevents payee or operator from reviewing their own link",()=>{
    render(<HrPayrollPage data={{...fixture,bank:[{...source,links:[{entry:"entry",amount:3500000,mine:true,changed:false,checked:false}]}]}} initialSection="matching" year={2026}/>);
    expect(screen.getByText(/다른 관리자 검토 대기/)).toBeInTheDocument();
    expect(screen.queryByText("대조 내역 검토 완료")).toBeNull();
  });
});
