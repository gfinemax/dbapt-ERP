import {beforeEach,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({access:vi.fn(),related:vi.fn(),upsert:vi.fn(),single:vi.fn(),links:vi.fn()}));
vi.mock("@/features/finance/expense-authorization",()=>({
  requireExpenseRecord:mocks.access,assertExpenseRelatedRow:mocks.related,
  expenseDb: () => ({ schema: () => ({ from: () => ({ select: () => ({ eq: () => ({ in: mocks.links }) }) }) }) }),
}));
vi.mock("@/features/finance/expense-resolution-repository",()=>({upsertExpenseResolutionInSupabase:mocks.upsert}));
vi.mock("@/lib/supabase/server",()=>({getSupabaseServerClient:()=>({schema:()=>({from:()=>({select:()=>({eq:()=>({eq:()=>({single:mocks.single})})})})})})}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));vi.mock("next/server",()=>({after:vi.fn()}));
vi.mock("@/features/finance/expense-evidence-ocr.server",()=>({extractExpenseEvidenceFile:vi.fn()}));
vi.mock("@/features/finance/expense-evidence-openai.server",()=>({extractExpenseEvidenceWithOpenAI:vi.fn()}));
vi.mock("@/features/finance/expense-evidence-compression.server",()=>({compressExpenseEvidenceFile:vi.fn()}));
import {linkBankTransactionAction} from "./actions";
beforeEach(()=>{vi.clearAllMocks();mocks.access.mockResolvedValue({actor:{organization_id:"org"},resolution:{id:"resolution",approvalLine:[]},binding:null});
  mocks.links.mockResolvedValue({ data: [{ bank_transaction_id: "bank", resolution_id: null }] });
});
it("blocks an existing resolution link before updating", async () => {
  mocks.links.mockResolvedValue({ data: [{ bank_transaction_id: "bank", resolution_id: "other", resolution_no: "지결-2026-0012" }] });
  await expect(linkBankTransactionAction({ resolutionId: "resolution", bankTransactionId: "bank", actorLabel: "ignored" })).rejects.toThrow("이미 지결-2026-0012");
  expect(mocks.upsert).not.toHaveBeenCalled();
});
it("keeps the original withdrawal available to its own resolution", async () => {
  mocks.links.mockResolvedValue({ data: [{ bank_transaction_id: "bank", resolution_id: "resolution" }] });
  mocks.single.mockResolvedValue({ data: { transacted_at: "2026-12-25", transaction_kind: "출금", deposit_amount: 0, withdrawal_amount: 100 } });
  await linkBankTransactionAction({ resolutionId: "resolution", bankTransactionId: "bank", actorLabel: "ignored" });
  expect(mocks.upsert).toHaveBeenCalledOnce();
});
it.each([[null,0,100],["출금",0,100]])("links an evidenced withdrawal with kind %s",async(kind,deposit,withdrawal)=>{
 mocks.single.mockResolvedValue({data:{transacted_at:"2026-09-07T16:00:00Z",transaction_kind:kind,deposit_amount:deposit,withdrawal_amount:withdrawal},error:null});
 expect(await linkBankTransactionAction({resolutionId:"resolution",bankTransactionId:"bank",actorLabel:"ignored"})).toEqual({actualExpenseDate:"2026-09-08",withdrawalAmount:100});expect(mocks.upsert).toHaveBeenCalledTimes(1);
});
it("prefers the source transaction date from raw payload",async()=>{
 mocks.single.mockResolvedValue({data:{transacted_at:"2026-09-07T16:00:00Z",raw_payload:{transaction_date:"2026-09-07"},transaction_kind:"출금",deposit_amount:0,withdrawal_amount:100},error:null});
 expect(await linkBankTransactionAction({resolutionId:"resolution",bankTransactionId:"bank",actorLabel:"ignored"})).toEqual({actualExpenseDate:"2026-09-07",withdrawalAmount:100});
});
it.each([[null,100,100],[null,0,0],["입금",0,100]])("rejects ambiguous or conflicting amounts before updating",async(kind,deposit,withdrawal)=>{
 mocks.single.mockResolvedValue({data:{transacted_at:"2026-09-08",transaction_kind:kind,deposit_amount:deposit,withdrawal_amount:withdrawal},error:null});
 await expect(linkBankTransactionAction({resolutionId:"resolution",bankTransactionId:"bank",actorLabel:"ignored"})).rejects.toThrow("입출금 구분");expect(mocks.upsert).not.toHaveBeenCalled();
});
