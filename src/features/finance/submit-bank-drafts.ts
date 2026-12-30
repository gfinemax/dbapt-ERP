import { prepareBankDraftSubmissionsAction } from "@/app/finance/expense-authorizations/submission-preparation-actions";
import { requestPreparedBankDraftApprovalsAction } from "@/app/finance/expense-resolutions/actions";
import { bankDraftPreparationSelection, bankDraftSubmissionChunkSize, type BankDraftPreparationRow, type BankDraftSubmissionOutcome } from "./bank-draft-submission";

export async function submitBankDrafts(
  range: { from: string; through: string },
  date: string,
  selection: BankDraftPreparationRow[],
  onBatch: (batch: BankDraftSubmissionOutcome[]) => void,
  budgetExcluded: string[] = [],
) {
  const expected = selection.filter(row => row.state === "PREPARE").map(row => bankDraftPreparationSelection(row, date));
  const prepared = expected.length === 0 ? undefined : budgetExcluded.length
    ? await prepareBankDraftSubmissionsAction(range, expected, undefined, budgetExcluded)
    : await prepareBankDraftSubmissionsAction(range, expected);
  const readyById = new Map(prepared?.rows.filter(row => row.state === "READY").map(row => [row.id, row]));
  // A range can contain unrelated drafts. Only submit IDs confirmed in the preview.
  const requests = selection.map(row => {
    if (row.state === "READY") return bankDraftPreparationSelection(row, date);
    const updated = readyById.get(row.id);
    if (!updated || prepared?.date !== date) throw new Error("결재선 준비 결과를 다시 확인해 주세요.");
    return bankDraftPreparationSelection(updated, date);
  });
  for (let offset = 0; offset < requests.length; offset += bankDraftSubmissionChunkSize) {
    const chunk = requests.slice(offset, offset + bankDraftSubmissionChunkSize);
    const batch = budgetExcluded.length
      ? await requestPreparedBankDraftApprovalsAction(range, chunk, budgetExcluded)
      : await requestPreparedBankDraftApprovalsAction(range, chunk);
    onBatch(batch);
  }
}
