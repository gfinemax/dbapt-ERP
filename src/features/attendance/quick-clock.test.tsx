import {act, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {beforeEach, afterEach, describe, expect, it, vi} from "vitest";
import {LogoutButton} from "@/components/logout-button";
import {notifyAttendanceChanged} from "./attendance-events";
import {clockSummary} from "./clock-summary";
import type {Snapshot} from "./model";
import QuickClock from "./quick-clock";

const mock=vi.hoisted(()=>({record:vi.fn(),refresh:vi.fn(),fetch:vi.fn()}));
vi.mock("next/navigation",()=>({useRouter:()=>({refresh:mock.refresh})}));
vi.mock("@/app/attendance/actions",()=>({recordAttendance:mock.record}));

const day="2027-01-04";
const before:Snapshot={now:day+"T09:50:00+09:00",me:"p",version:0,name:"직원",start:"10:00",events:[]};
const during:Snapshot={...before,now:day+"T18:30:00+09:00",version:1,
  events:[{op:"in",seq:1,day,detail:{},at:day+"T10:00:00+09:00"}]};
let state:Snapshot|null;
const logout=()=>mock.fetch.mock.calls.filter(call=>call[0]==="/api/auth/logout");
const show=()=>render(<><QuickClock accountKey="org:user"/><LogoutButton/></>);

describe("상단 출퇴근 창과 나가기",()=>{
  beforeEach(()=>{
    state=before;
    sessionStorage.clear();
    vi.clearAllMocks();
    vi.stubGlobal("fetch",mock.fetch);
    mock.fetch.mockImplementation(async url=>url==="/api/auth/logout"?new Response(null,{status:403}):
      state?Response.json({...clockSummary(state),data:url.includes("details")?state:undefined}):new Response(null,{status:204}));
    mock.record.mockResolvedValue({ok:true,message:"저장했습니다."});
  });
  afterEach(()=>vi.unstubAllGlobals());

  it("does not punch on login and refreshes the indicator after an explicit punch",async()=>{
    show();
    expect(await screen.findByText("오늘 출근 기록이 없습니다.")).toBeVisible();
    expect(mock.record).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("출퇴근 열기"));
    const panel=within(await screen.findByRole("dialog"));
    expect(await panel.findByText(/10:00–19:00/)).toBeVisible();
    mock.record.mockImplementationOnce(async()=>{state=during;return {ok:true,message:"저장했습니다."};});
    fireEvent.click(panel.getByRole("button",{name:"출근하기"}));
    expect(await screen.findByLabelText("출퇴근 · 근무 중")).toBeVisible();
    expect(mock.record).toHaveBeenCalledWith("p",0,[{op:"in",day,detail:{}}]);
    expect(panel.getByText("7시간 30분")).toBeVisible();
  });
  it("opens a missed date directly, and never exposes a missing employee's controls",async()=>{
    state={...before,now:"2027-01-05T08:30:00+09:00"};
    show();
    fireEvent.click(await screen.findByLabelText("출퇴근 · 출근하기"));
    fireEvent.click(await screen.findByText(/2027-01-04 · 출근 누락/));
    expect(screen.getByText("2027-01-04 · 직원")).toBeVisible();
    expect(screen.getByLabelText("정정 사유")).toHaveValue("출퇴근 기록을 놓쳐 실제 근무시간으로 정정합니다.");
    fireEvent.click(screen.getByText("기본 근무시간 불러오기"));
    expect(screen.getByLabelText("총 휴게(분)")).toHaveValue(60);
    fireEvent.click(screen.getByText("취소"));
    state=null;
    act(()=>notifyAttendanceChanged());
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByLabelText(/출퇴근 ·/)).toBeNull();
    expect(mock.record).not.toHaveBeenCalled();
  });
  it("keeps the session on cancel and logs out without punching on explicit skip",async()=>{
    state=during;
    show();
    await screen.findByLabelText("출퇴근 · 근무 중");
    fireEvent.click(screen.getByLabelText("로그아웃"));
    fireEvent.click(await screen.findByRole("button",{name:"취소"}));
    expect(logout()).toHaveLength(0);
    fireEvent.click(screen.getByLabelText("로그아웃"));
    fireEvent.click(await screen.findByRole("button",{name:"그대로 나가기"}));
    await waitFor(()=>expect(logout()).toHaveLength(1));
    expect(mock.record).not.toHaveBeenCalled();
  });
  it("keeps the session if checkout fails and only logs out after a successful retry",async()=>{
    state=during;
    mock.record.mockResolvedValueOnce({ok:false,message:"다시 확인하세요."});
    show();
    await screen.findByLabelText("출퇴근 · 근무 중");
    fireEvent.click(screen.getByLabelText("로그아웃"));
    fireEvent.click(await screen.findByText("퇴근 후 나가기"));
    expect(await screen.findByRole("alert")).toHaveTextContent("다시 확인하세요.");
    expect(logout()).toHaveLength(0);
    expect(mock.record).toHaveBeenCalledWith("p",1,[{day,op:"out",detail:{}}]);
    fireEvent.click(screen.getByText("퇴근 후 나가기"));
    await waitFor(()=>expect(logout()).toHaveLength(1));
  });
  it("shows neither a punch notice nor an exit confirmation on a rest day",async()=>{
    state={...before,now:"2027-01-02T11:00:00+09:00"};
    show();
    await screen.findByLabelText("출퇴근 · 휴무");
    expect(screen.queryByText("오늘 출근 기록이 없습니다.")).toBeNull();
    fireEvent.click(screen.getByLabelText("로그아웃"));
    await waitFor(()=>expect(logout()).toHaveLength(1));
    expect(mock.record).not.toHaveBeenCalled();
  });
});
