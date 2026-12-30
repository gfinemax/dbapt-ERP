import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { byParticipant, importUsage, projectLedger, usageError, type Ledger, type LedgerLine } from "./resolution-budget";
import { createFormState, createEditFormState } from "./expense-resolution-form";
import { expenseResolutionFixture } from "./expense-resolution-test-fixture";
import Panel from "./resolution-budget-panel";

const api = vi.hoisted(()=>({loadResolutionLedger:vi.fn(),requestResolutionFunding:vi.fn()}));
vi.mock("@/app/finance/expense-resolutions/budget-ledger",()=>api);
const ledger: Ledger = {year:2026,name:"복리후생비",limit:7800000,monthly:650000,staff:["직원1","직원2"],
  funding:{ceiling:1000000000,approved:0,pending:0}, rows:[]};
function row(state: LedgerLine["state"], amount:number, id:string, linked?:string):LedgerLine {
  return {state, amount, id, linked, title:"식사", vendor:"옛골식당", kind:"RESOLUTION", month:"2026-12-01",number:id,version:"v1"};
}
beforeEach(()=>{vi.clearAllMocks();});

it("excludes the edited draft, counts selected candidates once and does not overstate the real shortfall",()=>{
  const data = {...ledger,rows:[row("USED",2768500,"u"),row("PENDING",481300,"p"),row("DRAFT",1520500,"d"),
    row("UNLINKED",886000,"candidate"),row("DRAFT",150000,"editing")]};
  const result = projectLedger(data,150000,"editing","",["candidate","candidate"]);
  expect(result).toMatchObject({available:4550200,projected:1993700,additional:2406500,status:"정상"});
  expect(projectLedger(data,150000,"editing").projected).toBe(2879700);
  expect(projectLedger(data,4000000,"editing")).toMatchObject({status:"부족",after:550200});
});
it("consumes reservation credits only once even across drafts and credits a pending edit",()=>{
  const data = {...ledger,limit:1000,rows:[row("RESERVED",500,"r","a"),row("DRAFT",300,"b","a"),row("PENDING",100,"p")]};
  expect(projectLedger(data,400,"editing","a")).toMatchObject({projected:200,additional:200,after:400,status:"주의"});
  expect(projectLedger(data,200,"p").after).toBe(300);
});
it("validates spreadsheet lines, preserves participants through edits and distributes every won",()=>{
  const items=importUsage([[],[new Date("2026-12-01"),"중식","10,001","직원1, 직원2"]],ledger.staff);
  expect(usageError(items,10000)).toMatch(/합계/);
  expect(usageError(items,10001,ledger.staff)).toBeUndefined();
  expect(byParticipant([{...row("USED",10001,"a"),usage:items}]).map(p=>p.amount)).toEqual([5001,5000]);
  expect(createEditFormState(expenseResolutionFixture({usageDetails:items})).usageDetails).toEqual(items);
  for (const name of ["직원1,직원1","미등록",""]) expect(()=>importUsage([[],["2026-12-01","중식",100,name]],ledger.staff)).toThrow();
});
function mount(data:Ledger,amount:number) {
  api.loadResolutionLedger.mockResolvedValue(data);
  const form = {...createFormState("test"),vendorName:"옛골식당",budgetPeriod:"2026-12",budgetItem:"복리후생비"};
  return render(<Panel budget="welfare" amount={amount} form={form} id="draft" change={vi.fn()} busy={false}/>);
}
it("navigates ledger without losing selected candidate estimates",async()=>{
  mount({...ledger,rows:[row("UNLINKED",300,"candidate")]},100);
  fireEvent.click(await screen.findByText(/집행 내역 보기/));
  fireEvent.click(screen.getByLabelText("예상에 포함"));
  fireEvent.click(screen.getByText("참여자별"));
  expect(screen.getByText(/참여자 기록이 없습니다/)).toBeInTheDocument();
  fireEvent.click(screen.getByText("작성 화면으로 돌아가기"));
  expect(screen.getByText("7,799,600원")).toBeInTheDocument();
});
it("creates a supplement only after confirming external usage and only for the difference",async()=>{
  api.requestResolutionFunding.mockResolvedValue({number:"ADJ-01"});
  mount({...ledger,limit:400000,rows:[row("DRAFT",580000,"draft")]},580000);
  fireEvent.click(await screen.findByText(/사업비 부대비용 사용 신청/));
  const submit=screen.getByText("신청서 임시 저장");
  expect(submit).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/기존 배정·사용액/),{target:{value:"0"}});
  fireEvent.change(screen.getByLabelText("사용 근거"),{target:{value:"의결서"}});
  fireEvent.change(screen.getByLabelText("신청 사유"),{target:{value:"식비"}});
  fireEvent.click(submit);
  await waitFor(()=>expect(api.requestResolutionFunding).toHaveBeenCalledWith(expect.objectContaining({id:"draft",amount:180000,version:"v1",external:0})));
  expect(await screen.findByText(/ADJ-01/)).toBeInTheDocument();
  expect(submit).toBeDisabled();
});
