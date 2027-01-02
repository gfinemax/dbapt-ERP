import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OutingPicker } from "./outing-picker";
import { Workspace } from "./workspace";
import type { Snapshot } from "./model";

const mocks = vi.hoisted(() => ({ record: vi.fn(), outings: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/components/erp-shell", () => ({ ErpShell: ({children}:{children:ReactNode}) => <div>{children}</div> }));
vi.mock("@/app/attendance/actions", () => ({ recordAttendance: mocks.record, myOutings: mocks.outings }));

const day = "2027-01-04";
const data: Snapshot = { me:"mine", version:0, now:day+"T10:00:00+09:00", name:"직원", start:"10:00", events:[] };

describe("내 근태", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.record.mockResolvedValue({ok:true, message:"저장했습니다."});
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
