export type FinanceFailure = "AUTH_REQUIRED" | "FORBIDDEN" | "UNAVAILABLE";

export class FinanceAccessError extends Error {
  constructor(readonly code: FinanceFailure, message: string) {
    super(message);
  }
}

export function financeFailure(error: unknown): FinanceFailure {
  return error instanceof FinanceAccessError ? error.code : "UNAVAILABLE";
}
