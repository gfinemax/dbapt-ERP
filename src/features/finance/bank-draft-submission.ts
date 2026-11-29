export const bankDraftSubmissionChunkSize = 5;

export type BankDraftPreparationSelection = {
  id: string;
  version: number;
  updatedAt: string;
  referenceDate: string;
};

export type BankDraftSubmissionOutcome =
  | { id: string; submitted: true }
  | { id: string; submitted: false; message: string };
