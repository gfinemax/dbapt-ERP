import {beforeEach, describe, expect, it, vi} from "vitest";
import {GET} from "./route";

const mocks=vi.hoisted(()=>({context:vi.fn(), read:vi.fn()}));
vi.mock("@/features/attendance/repository",()=>({attendanceContext:mocks.context, readAttendance:mocks.read}));
const request=(key:string,details=false)=>new Request("https://erp.example/api/attendance/clock"+(details?"?details=1":""),{headers:{"X-ERP-Account":key}});

describe("공통 출퇴근 조회",()=>{
  beforeEach(()=>{
    vi.clearAllMocks();
    mocks.context.mockResolvedValue({args:{p_org:"org",p_actor:"person"}});
  });
  it("returns no records for another login, an unlinked user or a failed session",async()=>{
    expect((await GET(request("org:other"))).status).toBe(403);
    expect(mocks.read).not.toHaveBeenCalled();
    mocks.read.mockResolvedValueOnce(null);
    expect((await GET(request("org:person"))).status).toBe(204);
    mocks.context.mockRejectedValueOnce(new Error("private error"));
    const failed=await GET(request("org:person"));
    expect(failed.status).toBe(503);
    expect(await failed.text()).toBe("");
  });
  it("keeps only the signed-in widget with no notes or annual leave allowances",async()=>{
    const day="2027-01-04";
    mocks.read.mockResolvedValue({me:"mine",start:"10:00",now:day+"T10:00:00+09:00",events:[
      {day,op:"grant",detail:{days:24}},
      {day:"2027-01-03",op:"leave",detail:{type:"반차",reason:"개인 메모"}},
      {day:"2027-01-02",op:"correct",detail:{rest:40,reason:"개인 사유"}},
    ]});
    const reply=await GET(request("org:person"));
    expect(reply.headers.get("Cache-Control")).toContain("no-store");
    expect(mocks.read).toHaveBeenCalledWith(expect.anything(),expect.any(Number),"widget");
    expect(await reply.json()).toEqual({today:day,open:false,label:"출근하기",untilTomorrow:50400000});
    const full=await (await GET(request("org:person",true))).json();
    expect(full.data.events).toEqual([
      {day:"2027-01-03",op:"leave",detail:{type:"반차"}},{day:"2027-01-02",op:"correct",detail:{rest:40}},
    ]);
  });
});
