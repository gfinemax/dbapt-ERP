import { beforeEach, expect, it, vi } from "vitest";
import { defaultExpenseComplianceSettings } from "@/features/finance/expense-compliance";
import { entry, fixture, source } from "./payroll.fixture";
import { savePayrollDraft } from "./payroll-draft";

const mocks=vi.hoisted(()=>({create:vi.fn(),save:vi.fn(),record:vi.fn(),latest:vi.fn(),options:vi.fn(),details:vi.fn(),profiles:vi.fn(),pending:vi.fn()}));
vi.mock("@/app/finance/expense-resolutions/actions",()=>({createWithdrawalDraftAction:mocks.create,saveExpenseResolutionAction:mocks.save}));
vi.mock("@/features/finance/expense-authorization",()=>({requireExpenseRecord:mocks.record}));
vi.mock("@/features/finance/expense-pending-withdrawals",()=>({readPendingWithdrawals:mocks.pending}));
vi.mock("@/features/finance/expense-resolution-form-options.server",()=>({loadExpenseResolutionFormOptions:mocks.options}));
vi.mock("@/features/finance/operating-budget-repository",()=>({listOperatingExpenseDetails:mocks.details}));
vi.mock("@/features/finance/budget-profile-repository",()=>({listExpenseBudgetProfiles:mocks.profiles}));
vi.mock("./payroll-repository",()=>({readPayroll:mocks.latest}));
const context={actor:{user_id:"owner",display_name:"오학동",organization_id:"org",permissions:["ADMIN"],active:true}} as unknown as Parameters<typeof savePayrollDraft>[0];
const bank={...source,links:[{amount:entry.gross,entry:entry.id,checked:true,changed:false,mine:true}]};
const data={...fixture,bank:[bank]};
const accountTitle="사무직원 급여";
const detail={status:"CONFIRMED",id:"item",budgetId:"b",budgetItem:"인건비>급여>직원",name:"급여(직원)",code:"LABOR-STAFF-SALARY"};
beforeEach(()=>{
  vi.clearAllMocks();
  mocks.create.mockImplementation(draft=>({ok:true,draft}));
  mocks.save.mockImplementation(draft=>draft);
  mocks.latest.mockResolvedValue(data);
  mocks.options.mockResolvedValue({approvalDocuments:[],bankTransactions:[],cardTransactions:[],expenseDetails:[detail],
    directExpenseSettings:defaultExpenseComplianceSettings,accountBudgetLinks:[{budgetId:"b",accountTitle},{budgetId:"b",accountTitle:"급여"}]});
  mocks.details.mockResolvedValue([detail]);
  mocks.pending.mockResolvedValue({rows:[{id:source.id,description:source.description,sourceTransactionDate:source.date,transactedAt:source.date,withdrawalAmount:source.amount}]});
  mocks.profiles.mockResolvedValue({staff:{budgetId:"b",budgetPeriod:"2026-07",currentAnnualBudgetAmount:27600000,monthlyBudgetAmount:2300000,
    paymentWaitingAmount:0,pendingApprovalAmount:0,previousAnnualBudgetAmount:27600000,usedAmount:0}});
});

it("hands a verified single-bank draft to the existing approval workflow without submitting",async()=>{
  const result=await savePayrollDraft(context,2026,data,bank);
  expect(result.ok,result.message).toBe(true);
  expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({approvalStatus:"작성중",budgetId:"b",expenseDetailId:"item",
    representativeAccountTitle:"급여",accountAllocations:[expect.objectContaining({accountTitle:"급여",salaryRecipientName:fixture.people[0].name})],
    projectName:"2026년 일반운영",budgetMonth:"2026-07-01",bankTransactionId:"bank",totalPaymentAmount:3500000}));
  expect(mocks.save).not.toHaveBeenCalled();
});
it("keeps a net bank withdrawal intact in a reviewed gross payroll draft",async()=>{
  const split={...bank,amount:3050000,links:[{...bank.links[0],amount:3050000}],
    settlement:{kind:"salary" as const,notice:"n",checked:true,cash:3050000,expense:3500000,personal:330000,tax:120000,other:0}};
  const snapshot={...data,entries:[{...entry,notice_id:"n",tax:120000,insurance:330000}],bank:[split]};
  mocks.latest.mockResolvedValue(snapshot);
  mocks.pending.mockResolvedValue({rows:[{id:source.id,description:source.description,sourceTransactionDate:source.date,
    transactedAt:source.date,withdrawalAmount:split.amount}]});
  const result=await savePayrollDraft(context,2026,snapshot,split);
  expect(result.ok,result.message).toBe(true);
  expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({approvalStatus:"작성중",budgetId:"b",
    representativeAccountTitle:"급여",totalPaymentAmount:3050000,vat:0,memo:expect.stringContaining("세전 급여 3,500,000원")}));
});
it("refuses a source changed during review or a conflicting confirmed bank account",async()=>{
  mocks.latest.mockResolvedValue({...data,revision:3});
  expect((await savePayrollDraft(context,2026,data,bank)).ok).toBe(false);
  expect((await savePayrollDraft(context,2026,data,{...bank,account:"차입금상환"})).ok).toBe(false);
  expect(mocks.create).not.toHaveBeenCalled();
});
it("only updates an existing unsubmitted draft if it is still owned by the writer",async()=>{
  await savePayrollDraft(context,2026,data,bank);
  const original={...mocks.create.mock.calls[0][0],id:"original",budgetId:undefined,expenseDetailId:undefined,approvalLine:[],budgetItem:""};
  const existing={...bank,documents:[{id:"original",no:"원본",subject:"급여",account:"급여",direct:true,author:true,status:"작성중",budget:null,
    amount:bank.amount,voucher:null,updated:"stamp"}]};
  mocks.latest.mockResolvedValue({...data,bank:[existing]});
  mocks.record.mockResolvedValue({updatedAt:"stamp",binding:{author_user_id:"other"},resolution:original});
  expect((await savePayrollDraft(context,2026,data,existing)).ok).toBe(false);
  expect(mocks.save).not.toHaveBeenCalled();
  mocks.record.mockResolvedValue({updatedAt:"stamp",binding:{author_user_id:"owner"},resolution:original});
  const result=await savePayrollDraft(context,2026,data,existing);
  expect(result.ok,result.message).toBe(true);
  expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({id:"original",budgetId:"b",approvalStatus:"작성중"}));
});
