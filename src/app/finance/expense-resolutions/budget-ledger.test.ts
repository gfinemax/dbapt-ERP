import { beforeEach, expect, it, vi } from "vitest";
import { loadResolutionLedger, loadSavedBudgetSummary, requestResolutionFunding } from "./budget-ledger";
import { businessBudgetOrganization } from "@/features/finance/incidental-funding";

const db = vi.hoisted(()=>({actor:vi.fn(),rpc:vi.fn()}));
vi.mock("@/features/finance/expense-authorization",()=>({
  requireExpenseActor:db.actor,expenseDb:()=>({schema:()=>({rpc:db.rpc})}),
}));
vi.mock("@/features/finance/resolution-usage.server",()=>({expenseStaff:async()=>["직원"]}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
const input={budget:"b",month:"2026-12-01",id:"draft",version:"2026-12-31T00:00:00Z",amount:180000,
  external:0,authority:"운영비 의결",reason:"식비"};
beforeEach(()=>{
  vi.resetAllMocks();
  db.actor.mockResolvedValue({organization_id:businessBudgetOrganization,user_id:"admin",permissions:["ADMIN"]});
});
it("uses the session organization and hides funding for non-admins",async()=>{
  db.actor.mockResolvedValue({organization_id:"another",permissions:[]});
  db.rpc.mockResolvedValue({data:{year:2026,limit:100,rows:[]}});
  expect((await loadResolutionLedger("b")).funding).toBeUndefined();
  expect(db.rpc).toHaveBeenCalledExactlyOnceWith("resolution_budget_ledger",{p_org:"another",p_budget:"b"});
});
it("fails closed on unavailable ledger data",async()=>{
  db.rpc.mockResolvedValue({error:{code:"P0001"}});
  await expect(loadResolutionLedger("b")).rejects.toThrow();
});
it("refuses unauthorized, blank, fractional, out-of-year and over-ceiling requests before writing",async()=>{
  db.actor.mockRejectedValueOnce(new Error("denied"));
  await expect(requestResolutionFunding(input)).rejects.toThrow("denied");
  expect(db.actor).toHaveBeenCalledWith("ADMIN");
  for (const change of [{authority:" "},{amount:0.5},{month:"2027-01-01"},{external:1e9},{amount:-1},{version:""}]) {
    expect(await requestResolutionFunding({...input,...change})).toHaveProperty("error");
  }
  expect(db.rpc).not.toHaveBeenCalled();
});
it("sends the version to the guarded draft RPC and surfaces stale-document errors",async()=>{
  db.rpc.mockResolvedValue({error:{code:"P0001",message:"다시 확인해 주세요."}});
  expect(await requestResolutionFunding(input)).toEqual({error:"다시 확인해 주세요."});
  expect(db.rpc).toHaveBeenCalledExactlyOnceWith("create_resolution_incidental_adjustment",
    expect.objectContaining({p_id:"draft",p_version:input.version,p_actor:"admin",p_org:businessBudgetOrganization,p_amount:180000}));
});

it("summarizes the saved budget without deducting the selected pending expense twice or sending individual records", async () => {
  db.rpc.mockResolvedValueOnce({ data: {
    year: 2026, name: "일반운영비>도서인쇄비", limit: 2400000,
    rows: [
      { kind: "RESOLUTION", id: "current", state: "PENDING", amount: 275400 },
      { kind: "RESOLUTION", id: "other", state: "PENDING", amount: 537780 },
      { kind: "RESOLUTION", id: "paid", state: "USED", amount: 114460 },
      { kind: "RESOLUTION", id: "draft", state: "DRAFT", amount: 612350 },
      { kind: "RESOLUTION", id: "candidate", state: "UNLINKED", amount: 3000 },
    ],
  }}).mockResolvedValueOnce({data: {ceiling: 1000000000, external: null, pending: 0, approved: 0}});
  const result = await loadSavedBudgetSummary("budget", "current", true);
  expect(result).toMatchObject({currentState: "PENDING", available: 1472360, pending: 813180, used: 114460,
    projected: 860010, unlinkedCount: 1, draftCount: 1, funding: {available: null}});
  expect(result).not.toHaveProperty("rows");
  expect(result).not.toHaveProperty("staff");
});

it("keeps a saved draft in the projection exactly once and applies its reservation credit", async () => {
  db.rpc.mockResolvedValueOnce({data: {year: 2026, limit: 1000, rows: [
    {kind: "RESERVATION", state: "RESERVED", linked: "approval", amount: 200},
    {kind: "RESOLUTION", id: "draft", state: "DRAFT", linked: "approval", amount: 300},
  ]}});
  expect(await loadSavedBudgetSummary("budget", "draft", false)).toMatchObject({
    currentState: "DRAFT", available: 800, additional: 100, projected: 700,
  });
  expect(db.rpc).toHaveBeenCalledTimes(1);
});
