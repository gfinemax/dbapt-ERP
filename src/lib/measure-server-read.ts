type ReadOperation = "bank-list" | "bank-status" | "withdrawal-count" | "withdrawal-page" | "expense-detail" | "withdrawal-save" | "login-auth" | "login-membership" | "expense-list" | "expense-budget-profiles" | "expense-inbox" | "voucher-preview" | "voucher-workspace" | "dashboard" | "dashboard-members" | "dashboard-budget" | "dashboard-documents" | "dashboard-inbox";

// Never log query text, identifiers, financial values or the returned records.
export async function measureServerRead<T>(operation: ReadOperation, read: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await read();
  } finally {
    const durationMs = Math.round(performance.now() - start);
    if (durationMs >= 500) console.warn("[erp] slow read", { operation, durationMs });
  }
}
