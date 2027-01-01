import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks=vi.hoisted(()=>({identity:vi.fn(),rpc:vi.fn(),from:vi.fn()}));
vi.mock("@/features/finance/reimbursement-auth",()=>({requireReimbursementIdentity:mocks.identity}));
vi.mock("@/features/finance/reimbursement-repository",()=>({reimbursementDb:()=>({schema:()=>({rpc:mocks.rpc,from:mocks.from})})}));
import { businessBudgetOrganization } from "@/features/finance/incidental-funding";
import { generateFinancialReportSnapshots, loadFinancialReportWorkspace, loadLaborBudget } from "./financial-report-repository";

const live={generated_at:"2026-11-04T00:00:00Z",source:"ERP",monthly:{period_start:"2026-10-01",period_end:"2026-10-31",opening_balance:0,deposit_total:100000,withdrawal_total:20000,closing_balance:80000,unclassified_count:1,categories:[],transactions:[]},quarterly:{period_start:"2026-10-01",period_end:"2026-12-31",deposit_total:100000,withdrawal_total:20000,closing_balance:80000,assessment_total:100000,receipt_total:50000,external_recognition_total:10000,satisfied_total:60000,active_member_count:1}};
beforeEach(()=>{
  mocks.identity.mockReset().mockResolvedValue({user_id:"actor",organization_id:"org",active:true,permissions:["ADMIN"]});
  mocks.rpc.mockReset().mockImplementation(async(name:string)=>name==="financial_report_live"?{data:live,error:null}:{data:[],error:null});
});
describe("financial report repository",()=>{
  it("limits the saved proposal to the active organization and report or accounting readers", async () => {
    mocks.from.mockReset();
    await expect(loadLaborBudget()).rejects.toThrow("권한");
    const member = { active: true, organization_id: businessBudgetOrganization, permissions: ["EXPENSE_EDIT"] };
    mocks.identity.mockResolvedValue(member);
    await expect(loadLaborBudget()).rejects.toThrow("권한");
    mocks.identity.mockResolvedValue({ ...member, permissions: ["ADMIN"], active: false });
    await expect(loadLaborBudget()).rejects.toThrow("권한");
    expect(mocks.from).not.toHaveBeenCalled();
    const eq = vi.fn(() => ({ maybeSingle: async () => ({ data: null, error: null }) }));
    mocks.from.mockReturnValue({ select: () => ({ eq }) });
    mocks.identity.mockResolvedValue({ ...member, permissions: ["ACCOUNTING"] });
    await expect(loadLaborBudget()).rejects.toThrow("변경안");
    expect(mocks.from).toHaveBeenCalledWith("operating_decision_2026");
    expect(eq).toHaveBeenCalledWith("organization_id", businessBudgetOrganization);
    expect(mocks.rpc).not.toHaveBeenCalled();
    await expect(loadFinancialReportWorkspace()).rejects.toThrow("권한");
  });
  it("loads live ERP figures and immutable history for the authenticated organization",async()=>{
    await expect(loadFinancialReportWorkspace()).resolves.toEqual({live,history:[]});
    expect(mocks.rpc).toHaveBeenCalledWith("financial_report_live",{p_org:"org",p_actor:"actor"});
    expect(mocks.rpc).toHaveBeenCalledWith("financial_report_history",{p_org:"org",p_actor:"actor"});
  });
  it("generates snapshots only through the server verified actor",async()=>{
    mocks.rpc.mockResolvedValue({data:{reports:[]},error:null});
    await generateFinancialReportSnapshots("정기 자동 생성");
    expect(mocks.rpc).toHaveBeenCalledWith("generate_financial_reports",{p_org:"org",p_actor:"actor",p_reason:"정기 자동 생성",p_report_types:["MONTHLY_CASH","QUARTERLY_PERFORMANCE"]});
  });
  it("rejects payment-inactive viewers before any report query",async()=>{
    mocks.identity.mockResolvedValue({user_id:"actor",organization_id:"org",active:false,permissions:["ADMIN"]});
    await expect(loadFinancialReportWorkspace()).rejects.toThrow("권한");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
