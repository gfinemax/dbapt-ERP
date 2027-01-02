import { beforeEach, describe, expect, it, vi } from "vitest";
import { myAttendanceSummary, myOutings, recordAttendance } from "./actions";
import { inboxReminder } from "@/features/attendance/reminder";
import type { Snapshot } from "@/features/attendance/model";

const mocks=vi.hoisted(()=>({rpc:vi.fn(),read:vi.fn(),context:vi.fn()}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("@/features/attendance/repository",()=>({attendanceContext:mocks.context,readAttendance:mocks.read}));

const day="2027-01-04";
const args={p_org:"org",p_actor:"authenticated"};
const snapshot:Snapshot={me:"mine",start:"09:00",name:"내 계정",now:day+"T09:00:00+09:00",version:7,events:[]};
const request={day,op:"in" as const,detail:{start:"00:00",reason:"untrusted"}};

describe("개인 근태 서버 저장 및 조회",()=>{
  beforeEach(()=>{
    vi.clearAllMocks();
    mocks.context.mockResolvedValue({args,db:{rpc:mocks.rpc}});
    mocks.read.mockResolvedValue(snapshot);
    mocks.rpc.mockResolvedValue({data:8});
  });
  it("refuses stale requests and account changes",async()=>{
    expect((await recordAttendance("someone",7,[request])).ok).toBe(false);
    expect((await recordAttendance("mine",6,[request])).ok).toBe(false);
    mocks.read.mockResolvedValueOnce(null);
    expect((await recordAttendance("mine",7,[request])).ok).toBe(false);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("gets the actor and timestamp from the authenticated server and database",async()=>{
    expect((await recordAttendance("mine",7,[request])).ok).toBe(true);
    expect(mocks.rpc).toHaveBeenCalledWith("attendance_append",{...args,p_version:7,p_rows:[{day,op:"in",detail:{}}]});
    mocks.rpc.mockResolvedValueOnce({error:{code:"P0001",message:"기록이 변경되었습니다."}});
    expect(await recordAttendance("mine",7,[request])).toEqual({ok:false,message:"기록이 변경되었습니다."});
  });
  it("returns only own closed totals and the requested day's outing",async()=>{
    const summary={worked:2,accepted:960,extra:0,expected:960,actual:960,used:0,missing:0};
    mocks.read.mockResolvedValue({...snapshot,events:[
      {op:"lock",day:"2027-01-01",detail:{summary}},
      {op:"field",day,seq:3,at:snapshot.now,detail:{reason:"현장"}},
      {op:"leave",day:"2027-01-05",detail:{reason:"개인 메모"}},
    ]});
    expect(await myAttendanceSummary("someone","2027-01")).toBeNull();
    expect(await myAttendanceSummary("mine","2027-01")).toEqual(summary);
    expect(await myOutings(day)).toEqual([{seq:3,label:day+" 09:00 · 현장"}]);
    expect(await myOutings("2027-01-05")).toEqual([]);
  });
  it("keeps the inbox usable on missing access and links only to the person's missed date",async()=>{
    mocks.read.mockRejectedValueOnce(new Error("offline"));
    expect(await inboxReminder()).toBeNull();
    expect(await inboxReminder()).toBeNull();
    mocks.read.mockResolvedValueOnce({...snapshot,now:"2027-01-05T09:00:00+09:00"});
    expect((await inboxReminder())?.props.href).toEqual("/attendance?day="+day);
  });
});
