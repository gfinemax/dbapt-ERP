import { fireEvent,render,screen } from "@testing-library/react";
import { afterEach, describe,expect,it,vi } from "vitest";
import { BonusPage } from "./bonus-page";
import { ledger, type Entry } from "./hr-payroll-data";
import { entry,fixture,person } from "./payroll.fixture";

const bonus:Entry = {...entry,kind:"bonus",budget_code:"LABOR-BONUS",period:"2026-10-01"};
const change = (label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
const click = (text:string)=>fireEvent.click(screen.getByText(text));
afterEach(()=>{vi.restoreAllMocks();});

describe("상여금 관리",()=>{
  it("previews editable rate-based amounts and registers selected rows only after confirmation",()=>{
    const run=vi.fn();
    const confirm=vi.spyOn(window,"confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const data={...fixture,people:[person,{...person,id:"other",name:"다른직원"}]};
    render(<BonusPage year={2026} data={data} lines={[]} run={run}/>);
    expect(screen.getAllByRole("button",{pressed:false})).toHaveLength(3);
    click("4회");
    change("귀속월","2026-11");
    fireEvent.click(screen.getByLabelText(/테스트직원/));
    expect(screen.getByLabelText("세전 상여금")).toHaveValue(null);
    click("월 급여 100% 적용");
    expect(screen.getByLabelText("세전 상여금")).toHaveValue(3500000);
    change("세전 상여금","1500000");
    change("월 급여 대비 지급률(%)","50");
    expect(screen.getByLabelText("세전 상여금")).toHaveValue(1500000);
    click("지급률로 다시 계산");
    expect(screen.getByLabelText("세전 상여금")).toHaveValue(1750000);
    expect(screen.getByText("선택 1명 상여금 등록")).toBeDisabled();
    change("소득세·지방소득세","70000");
    change("본인 부담 보험료","10000");
    click("선택 1명 상여금 등록");
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("1,670,000원"));
    expect(run).not.toHaveBeenCalled();
    click("선택 1명 상여금 등록");
    expect(run).toHaveBeenCalledWith({op:"bonusRound",month:"2026-11",installment:4,
      rows:[expect.objectContaining({person:"staff",gross:1750000,tax:70000,insurance:10000})]});
  });
  it("keeps a partially saved round open without offering the same person again",()=>{
    const data={...fixture,entries:[bonus],people:[person,{...person,id:"new",name:"신규직원"},
      {...person,id:"early",name:"입사예정자",joined:"2026-11"}]};
    render(<BonusPage year={2026} data={data} lines={ledger(data)} run={vi.fn()}/>);
    expect(screen.getByLabelText("귀속월")).toHaveValue("2026-10");
    expect(screen.getByText("테스트직원 · 2026-10 등록")).toBeInTheDocument();
    expect(screen.getByText(/입사 전/)).toBeInTheDocument();
    click("미등록자 전체 선택");
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(screen.getByLabelText(/신규직원/)).toBeChecked();
    change("귀속월","2026-11");
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(screen.getByLabelText(/신규직원/)).not.toBeChecked();
  });
  it("uses the actual period and respects a tax override",()=>{
    render(<BonusPage year={2026} data={{...fixture,people:[{...person,insuredFrom:"2026-07"}]}} lines={[]} run={vi.fn()}/>);
    change("귀속월","2026-09");
    click("미등록자 전체 선택");
    change("세전 상여금","1600000");
    click("지급대상기간으로 세금 예상하기");
    change("지급대상기간(개월)","2");
    change("기간 내 과세급여 합계(상여 제외)","7000000");
    change("기납부 소득세(지방세 제외)","254440");
    expect(screen.getByLabelText("소득세·지방소득세")).toHaveValue(239330);
    change("소득세·지방소득세","240000");
    change("세전 상여금","1700000");
    expect(screen.getByLabelText("소득세·지방소득세")).toHaveValue(240000);
  });
});
