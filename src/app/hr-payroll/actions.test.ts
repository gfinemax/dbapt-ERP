import { beforeEach, describe, expect, it, vi } from "vitest";
import { entry, fixture, person } from "@/features/hr-payroll/payroll.fixture";
import type { BonusRound } from "@/features/hr-payroll/bonus";
import { payrollAction } from "./actions";

const {rpc, read, revalidate} = vi.hoisted(()=>({rpc:vi.fn(),read:vi.fn(),revalidate:vi.fn()}));
vi.mock("next/cache",()=>({revalidatePath:revalidate}));
vi.mock("@/features/hr-payroll/payroll-repository",()=>({
  payrollContext:async()=>({db:{rpc},args:{p_actor:"admin",p_org:"org"}}),readPayroll:read,
}));

const people = [person,{...person,id:"second"},{...person,id:"third"}];
const cmd:BonusRound = {op:"bonusRound",month:"2026-10",installment:4,
  rows:people.map(p=>({person:p.id,gross:900000,tax:50000,insurance:0,other:0,note:"회차 등록"}))};

describe("상여금 일괄 등록",()=>{
  beforeEach(()=>{
    vi.resetAllMocks();
    read.mockResolvedValue({...fixture,people});
  });
  it("uses returned revisions, whitelists entry fields and writes each selected person once",async()=>{
    rpc.mockResolvedValueOnce({data:5}).mockResolvedValueOnce({data:11}).mockResolvedValueOnce({data:13});
    const rows = cmd.rows.map(row=>({...row,op:"remove",kind:"salary",prior:"forged"}));
    expect((await payrollAction(2026,2,{...cmd,rows})).ok).toBe(true);
    expect(rpc.mock.calls).toEqual(cmd.rows.map((row,i)=>["payroll_change",{
      p_actor:"admin",p_org:"org",p_revision:[2,5,11][i],p_input:{
        ...row,op:"entry",month:"2026-10",kind:"bonus",prior:"",installment:4,
      },
    }]));
    expect(revalidate).toHaveBeenCalledWith("/hr-payroll");
  });
  it("checks every row, registration, eligibility and revision before writing",async()=>{
    expect((await payrollAction(2026,2,{...cmd,rows:[cmd.rows[0],cmd.rows[0]]})).ok).toBe(false);
    expect((await payrollAction(2026,2,{...cmd,rows:[cmd.rows[0],{...cmd.rows[1],gross:1}]})).ok).toBe(false);
    expect((await payrollAction(2026,1,cmd)).refresh).toBe(true);
    read.mockResolvedValue({...fixture,people,entries:[{...entry,kind:"bonus",person:"third",installment:4}]});
    expect((await payrollAction(2026,2,cmd)).message).toContain("중복");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("stops on a concurrent edit and refreshes after a partial save",async()=>{
    rpc.mockResolvedValueOnce({data:8}).mockResolvedValueOnce({error:{code:"P0001",message:"동시 수정"}});
    expect(await payrollAction(2026,2,cmd)).toMatchObject({ok:false,refresh:true,message:expect.stringMatching(/1명 등록 확인.*동시 수정/)});
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(revalidate).toHaveBeenCalled();
  });
  it("never retries an uncertain write",async()=>{
    rpc.mockRejectedValueOnce(new Error("network"));
    expect(await payrollAction(2026,2,cmd)).toMatchObject({ok:false,refresh:true});
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
