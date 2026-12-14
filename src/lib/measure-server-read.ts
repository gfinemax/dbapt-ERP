type ReadOperation = "expense-list" | "expense-budget-profiles" | "expense-inbox" | "dashboard";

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
