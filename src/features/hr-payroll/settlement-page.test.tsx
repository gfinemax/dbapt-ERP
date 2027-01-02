import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { fixture, person } from "./payroll.fixture";
import { SettlementPage } from "./settlement-page";

const staff={...person,insuredFrom:"2026-07-01",joined:"2026-07-01"};
const exec={...person,id:"exec",name:"사무장",insuredFrom:"2027-01-01",feePeriod:{start:"2025-07",end:"2026-12",gross:3500000}};
const chair={...person,id:"chair",name:"조합장",insuredFrom:"2027-01-01"};
const data={...fixture,people:[staff,exec,chair],entries:[]};
const set=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
describe("settlement page",()=>{
  it("shows past periods separately and supports a read-only preview before database activation",()=>{
    render(<SettlementPage year={2026} data={data} lines={[]} run={vi.fn()}/>);
    expect(screen.getByText(/사무장 · 지급수수료/)).toBeInTheDocument();
    expect(screen.getByText(/실지급 3,384,500원/)).toBeInTheDocument();
    expect(screen.getByText("별도 확인")).toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"＋ 사무장"})).toBeNull();
    expect(screen.getByText(/현재 미리보기/)).toBeInTheDocument();
    expect(screen.getByText("급여·보험료 함께 등록")).toBeDisabled();
    fireEvent.change(screen.getByRole("combobox"),{target:{value:"2026-06"}});
    expect(screen.getByText("입사 전")).toBeInTheDocument();
    expect(screen.queryByText("고지서 등록")).toBeNull();
  });
  it("needs explicit review after every edit and sends the actual split only",()=>{
    const run=vi.fn();
    render(<SettlementPage year={2027} data={{...data,notices:[]}} lines={[]} run={run}/>);
    expect(screen.getByRole("button",{name:"＋ 사무장"})).toBeEnabled();
    expect(screen.getByRole("button",{name:"＋ 조합장"})).toBeEnabled();
    expect(screen.queryByText(/지급수수료/)).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"＋ "+staff.name}));
    expect(screen.getByLabelText("세전 급여")).toHaveValue(3500000);
    expect(screen.getByLabelText("소득세·지방소득세")).toHaveValue(139940);
    expect(screen.getByLabelText("본인 국민연금")).toHaveValue(175000);
    expect(screen.getByText(/예상 실수령액 3,006,760원/)).toBeInTheDocument();
    set("고지서 관리번호","test");
    set("고지서 납부액","310000");
    set("본인 국민연금","150000");
    set("세전 급여","4300000");
    expect(screen.getByLabelText("본인 국민연금")).toHaveValue(150000);
    expect(screen.getByLabelText("본인 건강보험")).toHaveValue(154580);
    set("세전 급여","3500000");
    for (const label of ["소득세·지방소득세","본인 건강보험","본인 장기요양","본인 고용보험"]) set(label,"0");
    set("조합 국민연금","150000");
    const save=screen.getByText("급여·보험료 함께 등록");
    fireEvent.click(screen.getByLabelText(/실제 공제액/));
    expect(save).toBeDisabled();
    set("조합 산재보험","10000");
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/실제 공제액/));
    fireEvent.click(save);
    expect(run).toHaveBeenCalledWith({op:"notice",month:"2027-01",reference:"test",billed:310000,rows:[
      {person:staff.id,gross:3500000,tax:0,other:0,employee:[150000,0,0,0],employer:[150000,0,0,0,10000]}
    ]});
  });
  it("keeps imported amounts including zero even when the gross amount is edited",async()=>{
    const {headings}=await import("./settlement");
    render(<SettlementPage year={2027} data={data} lines={[]} run={vi.fn()}/>);
    const csv=[headings,[staff.name,3500000,125000,0,0,100000,10000,0,0,100000,10000,0,2000]].map(v=>v.join(",")).join("\n");
    fireEvent.change(screen.getByLabelText("양식 불러오기"),{target:{files:[new File([csv],"급여.csv")]}});
    expect(await screen.findByLabelText("소득세·지방소득세")).toHaveValue(125000);
    set("세전 급여","4300000");
    expect(screen.getByLabelText("본인 국민연금")).toHaveValue(null);
    expect(screen.getByLabelText("본인 건강보험")).toHaveValue(100000);
    expect(screen.getByLabelText("소득세·지방소득세")).toHaveValue(125000);
  });
});
