import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OutingPicker } from "./outing-picker";
import { Workspace } from "./workspace";
import type { Snapshot } from "./model";

const mocks = vi.hoisted(() => ({ record: vi.fn(), outings: vi.fn(), refresh: vi.fn(), push:vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh, push:mocks.push }) }));
vi.mock("@/components/erp-shell", () => ({ ErpShell: ({children}:{children:ReactNode}) => <div>{children}</div> }));
vi.mock("@/app/attendance/actions", () => ({ recordAttendance: mocks.record, myOutings: mocks.outings }));

const day = "2027-01-04";
const data: Snapshot = { me:"mine", version:0, now:day+"T10:00:00+09:00", name:"직원", start:"10:00", events:[] };

describe("내 근태", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.record.mockResolvedValue({ok:true, message:"저장했습니다."});
  });
  it("moves both month selectors across years, clamps days and keeps scroll",()=>{
    render(<Workspace data={data} day="2027-01-31" tab="days"/>);
    fireEvent.click(screen.getByLabelText("달력 다음 달"));
    expect(mocks.push).toHaveBeenLastCalledWith("/attendance?day=2027-02-28",{scroll:false});
    fireEvent.click(screen.getByLabelText("이전 달"));
    expect(mocks.push).toHaveBeenLastCalledWith("/attendance?day=2026-12-31",{scroll:false});
    fireEvent.change(screen.getByLabelText("달력 조회 월"),{target:{value:"2028-02"}});
    expect(mocks.push).toHaveBeenLastCalledWith("/attendance?day=2028-02-29",{scroll:false});
    expect(screen.getByLabelText("달력 오늘")).toHaveAttribute("href","/attendance");
  });
  it("previews a flexible schedule then stores the confirmed actual hours once",async()=>{
    const date="2027-01-05";
    const dataWithPlan={...data,now:"2027-01-06T10:00:00+09:00",events:[
      {seq:1,at:data.now,day:date,op:"flex" as const,detail:{type:"근무",start:"08:30",lunch:"12:00"}},
    ]};
    render(<Workspace data={dataWithPlan} day={date} tab="days"/>);
    fireEvent.click(screen.getByText("간편 입력"));
    const panel=within(screen.getByRole("dialog",{name:"근무시간 간편 입력"}));
    fireEvent.click(panel.getByText("기본 근무시간 불러오기"));
    expect(panel.getByLabelText("실제 출근")).toHaveValue("08:30");
    expect(panel.getByLabelText("실제 퇴근")).toHaveValue("17:30");
    expect(panel.getByText("실근무시간 8시간 0분")).toBeVisible();
    fireEvent.change(panel.getByLabelText("총 휴게(분)"),{target:{value:"45"}});
    expect(panel.getByText("실근무시간 8시간 15분")).toBeVisible();
    expect(mocks.record).not.toHaveBeenCalled();
    fireEvent.click(panel.getByText("저장하기"));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.record).toHaveBeenCalledTimes(1);
    expect(mocks.record).toHaveBeenCalledWith("mine",0,[{
      day:date,op:"correct",detail:{start:"08:30",end:"17:30",rest:45,reason:"출퇴근 기록을 놓쳐 실제 근무시간으로 정정합니다."},
    }]);
  });
  it("updates a zero break after a delayed punch and saves only on confirmation",async()=>{
    const date="2027-01-02";
    const late:Snapshot={...data,start:"09:00",events:[
      {seq:1,day:date,at:date+"T14:00:00+09:00",op:"in",detail:{}},
      {seq:2,day:date,at:date+"T19:30:00+09:00",op:"out",detail:{}},
    ]};
    render(<Workspace data={late} day={date} tab="days"/>);
    fireEvent.click(screen.getByText("간편 입력"));
    const panel=within(screen.getByRole("dialog"));
    expect(panel.getByLabelText("총 휴게(분)")).toHaveValue(0);
    fireEvent.change(panel.getByLabelText("실제 출근"),{target:{value:"11:31"}});
    expect(panel.getByLabelText("총 휴게(분)")).toHaveValue(60);
    expect(panel.getByText("실근무시간 6시간 59분")).toBeVisible();
    expect(panel.getByLabelText("정정 사유")).toHaveValue("출퇴근 기록을 놓쳐 실제 근무시간으로 정정합니다.");
    expect(mocks.record).not.toHaveBeenCalled();
    fireEvent.click(panel.getByText("저장하기"));
    await waitFor(()=>expect(mocks.record).toHaveBeenCalledWith("mine",0,[{
      day:date,op:"correct",detail:{start:"11:31",end:"19:30",rest:60,reason:"출퇴근 기록을 놓쳐 실제 근무시간으로 정정합니다."},
    }]));
  });
  it("keeps saved and manually entered values and lets direct edits resume automatic calculation",()=>{
    const date="2027-01-03";
    const corrected:Snapshot={...data,events:[{seq:1,day:date,at:data.now,op:"correct",
      detail:{start:"09:00",end:"18:00",rest:30,reason:"지난 정정"}}]};
    render(<Workspace data={corrected} day={date} tab="days"/>);
    fireEvent.click(screen.getByText("직접 정정",{selector:"summary"}));
    const rest=screen.getByLabelText("총 휴게(분)");
    expect(rest).toHaveValue(30);
    fireEvent.change(screen.getByLabelText("실제 퇴근"),{target:{value:"12:20"}});
    expect(rest).toHaveValue(20);
    fireEvent.change(rest,{target:{value:"0"}});
    const reason=screen.getByLabelText("정정 사유");
    fireEvent.change(reason,{target:{value:"외근 중 근무"}});
    fireEvent.change(screen.getByLabelText("실제 퇴근"),{target:{value:"15:00"}});
    expect(rest).toHaveValue(0);
    fireEvent.click(screen.getByText("휴게 자동 계산 적용 · 60분"));
    expect(rest).toHaveValue(60);
    expect(reason).toHaveValue("외근 중 근무");
    fireEvent.change(reason,{target:{value:""}});
    expect(screen.getByText("정정 저장")).toBeDisabled();
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("blocks future hours and keeps existing corrections and leave controls",()=>{
    render(<Workspace data={data} day={day} tab="days"/>);
    expect(screen.getByText("직접 정정")).toBeVisible();
    fireEvent.click(screen.getByText("간편 입력"));
    const panel=within(screen.getByRole("dialog"));
    fireEvent.click(panel.getByText("기본 근무시간 불러오기"));
    expect(panel.getByText("저장하기")).toBeDisabled();
    expect(panel.getByText(/지나지 않은 퇴근/)).toBeVisible();
    fireEvent.click(panel.getByText("취소"));
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("colors dates by weekday, preferring holiday red even on a worked Saturday", () => {
    const holiday="2028-01-01";
    render(<Workspace day={holiday} tab="days" data={{...data,events:[
      {day:holiday,op:"in",seq:1,at:holiday+"T09:00:00+09:00",detail:{}},
      {day:holiday,op:"out",seq:2,at:holiday+"T18:00:00+09:00",detail:{}},
    ]}} />);
    const first=screen.getByRole("link",{name:holiday+" 새해 · 퇴근"});
    expect(first).toHaveTextContent("새해");
    expect(first).toHaveTextContent("8시간");
    expect(first.querySelector("b")).toHaveAttribute("data-tone","red");
    expect(screen.getByText("2")).toHaveAttribute("data-tone","red");
    expect(screen.getByText("3")).toHaveAttribute("data-tone","black");
    expect(screen.getByText("8")).toHaveAttribute("data-tone","blue");
    expect(screen.getByText(/예상 공휴일/)).toBeVisible();
  });
  it("lets people browse earlier calendars without creating attendance history", () => {
    render(<Workspace data={data} day="2025-01-27" tab="days" />);
    expect(screen.getByLabelText("조회 월")).toHaveAttribute("min","2000-01");
    expect(screen.getByRole("link",{name:"2025-01-27 임시공휴일"})).toBeVisible();
    expect(screen.queryByText("직접 정정")).toBeNull();
    expect(screen.queryByText("누락")).toBeNull();
    expect(screen.queryByText("엑셀")).toBeNull();
  });
  it("changes the selected date without creating punches or changing the default", async () => {
    render(<Workspace data={data} day={day} tab="days" />);
    fireEvent.click(screen.getByText("유연근무 · 일정 변경"));
    expect(screen.getByText("종료 예정 19:00")).toBeVisible();
    fireEvent.change(screen.getByLabelText("시작"), {target:{value:"14:00"}});
    expect(screen.getByText("일정 저장")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("시작"), {target:{value:"08:30"}});
    expect(screen.getByText("종료 예정 17:30")).toBeVisible();
    fireEvent.click(screen.getByText("일정 저장"));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    expect(mocks.record).toHaveBeenCalledWith("mine",0,[{day,op:"flex",detail:{type:"근무",start:"08:30",lunch:"12:00"}}]);
  });
  it("records an actual punch separately from the work plan", async () => {
    render(<Workspace data={data} day={day} tab="days" />);
    fireEvent.click(screen.getByRole("button",{name:"출근하기"}));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    expect(mocks.record).toHaveBeenCalledWith("mine",0,[{day,op:"in",detail:{}}]);
  });
  it("only shares the selected outing after a separate confirmation", async () => {
    mocks.outings.mockResolvedValue([{seq:7,label:day+" 10:05 · 관공서 업무"}]);
    const apply=vi.fn();
    render(<OutingPicker day={day} value="우편" apply={apply} />);
    expect(mocks.outings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("내 외근 불러오기"));
    expect(await screen.findByText(/결재자에게 공개/)).toBeVisible();
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:/관공서 업무/}));
    expect(apply).toHaveBeenCalledWith("우편\n외근 · "+day+" 10:05 · 관공서 업무");
  });
});
