import { beforeEach, expect, it, vi } from "vitest";
import type { ReimbursementMember } from "@/features/finance/reimbursement-domain";
import { featureNews, newsFor } from "./news";
import { markRead } from "./read-news";

const mocks=vi.hoisted(()=>({ actor:vi.fn(), from:vi.fn(), upsert:vi.fn(), eq:vi.fn() }));
vi.mock("@/features/finance/reimbursement-auth",()=>({requireReimbursementIdentity:mocks.actor}));
vi.mock("@/features/finance/expense-authorization",()=>({expenseDb:()=>({schema:()=>({from:mocks.from})})}));
vi.mock("./repository",()=>({chapter:async()=>({sections:[{title:"2027-01-01",body:"- 새 안내"}]})}));

const actor:ReimbursementMember={active:true,organization_id:"org",user_id:"user",display_name:"사용자",permissions:[]};
beforeEach(()=>{
  vi.clearAllMocks();
  mocks.actor.mockResolvedValue(actor);
  mocks.upsert.mockResolvedValue({error:null});
  mocks.from.mockImplementation((name:string)=>({
    select:vi.fn().mockReturnThis(),eq:mocks.eq.mockReturnThis(),order:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),
    upsert:mocks.upsert,error:null,
    data:name==="help_update_reads"?[{update_key:"topic-one-1"}]:
      name==="help_revisions"?[{topic:"one",revision:1,title:"첫 안내",category:"faq",created_at:"2027-01-02"}]:
      [{budget_id:"budget",revision:2,created_at:"2027-01-03"}],
  }));
});

it("filters changes by visible menus and keeps independent feature IDs",()=>{
  const changes=[{date:"2027-01-01",id:"batch",items:["/members","/basic-info/approval"].map(href=>({href,title:href,action:"추가"}))}];
  const result=featureNews(changes,actor);
  expect(result).toHaveLength(1);
  expect(result[0].href).toMatch(/view=manual&feature=feature-/);
  const admin=featureNews(changes,{...actor,permissions:["ADMIN"]});
  expect(new Set(admin.map(r=>r.id)).size).toBe(2);
});

it("only reads this account's confirmations and published guidance",async()=>{
  const items=await newsFor(actor);
  expect(mocks.eq).toHaveBeenCalledWith("organization_id","org");
  expect(mocks.eq).toHaveBeenCalledWith("actor_id","user");
  expect(mocks.eq).toHaveBeenCalledWith("published",true);
  expect(mocks.from).not.toHaveBeenCalledWith("operating_guide_revisions");
  expect(items.find(row=>row.id==="topic-one-1")?.unread).toBe(false);
  expect(items.find(row=>row.id.startsWith("release-"))?.unread).toBe(true);
  const approved=await newsFor({...actor,permissions:["APPROVE"]});
  expect(approved.find(row=>row.id==="guide-budget-2")?.href).toContain("?id=budget");
});

it("rejects inactive accounts and unseen keys and scopes writes to the signed-in actor",async()=>{
  mocks.actor.mockResolvedValueOnce({...actor,active:false});
  expect(await markRead(["topic-one-1"])).toBe(false);
  expect(await markRead(["guide-budget-2"])).toBe(false);
  expect(mocks.upsert).not.toHaveBeenCalled();
  expect(await markRead(["topic-one-1","topic-one-1"])).toBe(true);
  expect(mocks.upsert).toHaveBeenCalledWith([{organization_id:"org",actor_id:"user",update_key:"topic-one-1"}],
    expect.objectContaining({ignoreDuplicates:true}));
});
