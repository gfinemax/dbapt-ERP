import { expect, it, vi } from "vitest";
import { saveTopic, feedback } from "./actions";

const db = vi.hoisted(()=>({actor:vi.fn(),table:vi.fn(),insert:vi.fn(),upsert:vi.fn(),last:vi.fn()}));
vi.mock("@/features/finance/expense-authorization",()=>({requireExpenseActor:db.actor,expenseDb:()=>({schema:()=>({from:db.table})})}));
vi.mock("@/features/finance/reimbursement-auth",()=>({requireReimbursementIdentity:db.actor}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
const records={select:()=>records,eq:()=>records,order:()=>records,limit:()=>records,maybeSingle:db.last,insert:db.insert,upsert:db.upsert};
const user={organization_id:"org",user_id:"actor",display_name:"편집자",active:true};

it("checks admin role before accepting posts and validates the revision",async()=>{
  db.actor.mockRejectedValueOnce(new Error("denied"));
  const form=new FormData();
  for(const [k,v] of Object.entries({category:"policy",body:"내부 기준",title:"테스트",reason:"신규",mode:"publish",organization_id:"fake"})) form.set(k,v);
  await expect(saveTopic("",form)).rejects.toThrow("denied");
  expect(db.actor).toHaveBeenCalledWith("ADMIN");
  expect(db.table).not.toHaveBeenCalled();
  db.actor.mockResolvedValue(user);
  db.table.mockReturnValue(records);
  db.last.mockResolvedValueOnce({data:{revision:1,category:"policy"}}).mockResolvedValueOnce({data:null});
  expect(await saveTopic("",form)).toContain("새로고침");
  expect(db.insert).not.toHaveBeenCalled();
  db.insert.mockResolvedValue({});
  expect(await saveTopic("",form)).toContain("게시했습니다");
  expect(db.insert).toHaveBeenCalledWith(expect.objectContaining({author_id:"actor",organization_id:"org",revision:1,published:true}));
});
it("keeps sensitive strings out of suggestions and scopes each vote",async()=>{
  db.actor.mockResolvedValue(user);
  db.table.mockReturnValue(records);
  db.upsert.mockResolvedValue({});
  expect(await feedback("010-1234-5678",null)).toBe(false);
  expect(await feedback("계좌번호",true)).toBe(false);
  expect(db.upsert).not.toHaveBeenCalled();
  expect(await feedback("04-finance",true)).toBe(true);
  expect(db.upsert).toHaveBeenCalledWith(expect.objectContaining({actor_id:"actor",organization_id:"org",kind:"vote",helpful:true}));
});
